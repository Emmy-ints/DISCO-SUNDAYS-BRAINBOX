-- Master Calendar / deadlines / accountability slice (owner-directed,
-- 2026-12-17) — extends the existing Projects/Tasks module (Phase 2
-- slice 2) additively, per the owner's own instruction not to build a
-- duplicate task-management system where suitable functionality already
-- exists. Adds priority, project start/target-completion dates, task
-- progress, a milestone flag, an approval requirement, a blocked-reason
-- field, and a task-dependency graph.
--
-- Additive discipline, same as every prior slice: every existing
-- projects/tasks RLS policy keeps its exact current role set
-- (unchanged by this migration); new columns are nullable or defaulted
-- so existing rows and the existing UI keep working exactly as before
-- until the UI is extended to use them (task #57).
--
-- Deliberately NOT built here, flagged in docs/DECISIONS_NEEDED.md:
-- - Hard enforcement that a task can't be completed before its
--   dependencies are done. Dependencies are tracked and surface as a
--   "blocked" indicator in the UI (computed, not stored — see task #57),
--   not a write-blocking constraint: forcing a completion order wasn't
--   asked for and would be new business policy, not an extension of
--   anything already decided.
-- - A configurable, per-org escalation-rules engine. A single default
--   escalation path is used instead in the reminder engine (task #56),
--   not a rules builder.

create type public.priority_level as enum ('low', 'medium', 'high', 'urgent');

alter table public.projects
  add column start_date date,
  add column target_completion_date date,
  add column priority public.priority_level not null default 'medium';

alter table public.tasks
  add column priority public.priority_level not null default 'medium',
  add column progress smallint not null default 0,
  add column is_milestone boolean not null default false,
  add column approval_required boolean not null default false,
  add column approved_by uuid references auth.users (id),
  add column approved_at timestamptz,
  -- Null = not blocked. Free text (what's blocking it), not an enum —
  -- same reasoning as notifications.type: the "why" is open-ended, and a
  -- non-null value alone is what drives the "Blocked" indicator.
  add column blocked_reason text;

alter table public.tasks
  add constraint tasks_progress_range check (progress >= 0 and progress <= 100);

create index on public.tasks (priority);
create index on public.tasks (due_date) where status not in ('done', 'cancelled');

-- ---------------------------------------------------------------------------
-- Task dependencies — informational only (see header comment). A task's
-- "blocked" state, surfaced in the UI, is derived as: blocked_reason is
-- not null OR any dependency isn't done/cancelled yet — never stored,
-- so it can't drift out of sync with the tasks it depends on.
-- ---------------------------------------------------------------------------

create table public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks (id) on delete cascade,
  -- Denormalized from task_id's own organization_id via the trigger
  -- below, same pattern as tasks.organization_id itself in
  -- 20261217090000_projects_tasks.sql.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  constraint task_dependencies_not_self check (task_id <> depends_on_task_id),
  unique (task_id, depends_on_task_id)
);

create index on public.task_dependencies (task_id);
create index on public.task_dependencies (depends_on_task_id);
create index on public.task_dependencies (organization_id);

create or replace function public.set_task_dependency_org()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_task_org uuid;
begin
  select organization_id into v_task_org from public.tasks where id = new.task_id;
  if v_task_org is null then
    raise exception 'task % does not exist', new.task_id;
  end if;

  -- Cross-org dependency guard, same discipline as
  -- validate_release_item_links() in 20261222090000_release_programme_calendar.sql
  -- — an EXISTS check scoped to v_task_org, not a plain select-into
  -- comparison. A plain select-into on depends_on_task_id would be
  -- subject to tasks_select RLS same as this function itself (it is
  -- not SECURITY DEFINER), so a cross-org task would come back as a
  -- false null and get misreported as "does not exist" instead of
  -- "does not belong to organization" — this EXISTS form gives one
  -- accurate message for both the missing-row and wrong-org cases,
  -- exactly like validate_release_item_links() does.
  if not exists (
    select 1 from public.tasks t
    where t.id = new.depends_on_task_id and t.organization_id = v_task_org
  ) then
    raise exception 'depends_on_task_id % does not belong to organization %', new.depends_on_task_id, v_task_org;
  end if;

  new.organization_id := v_task_org;
  return new;
end;
$$;

create trigger task_dependencies_set_org
  before insert on public.task_dependencies
  for each row execute function public.set_task_dependency_org();

alter table public.task_dependencies enable row level security;

-- Same role set as tasks_select/_insert (every internal-work role,
-- including contractor per decision #2) — see
-- 20261220090200_contractor_internal_work_access.sql.
create policy task_dependencies_select on public.task_dependencies
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

create policy task_dependencies_insert on public.task_dependencies
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

create policy task_dependencies_delete on public.task_dependencies
  for delete using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

-- No update policy: a dependency link is either there or not — same
-- shape as contact_methods having no "move to a different contact" op.

-- ---------------------------------------------------------------------------
-- Task approval gate — mirrors enforce_release_item_approval() in
-- 20261222090000_release_programme_calendar.sql exactly in shape: a
-- task with approval_required = true can't be marked 'done' by a role
-- outside the approver set. approval_required defaults false, so every
-- existing task and every role that could already mark a task 'done'
-- under tasks_update RLS continues to work completely unchanged.
-- ---------------------------------------------------------------------------

create or replace function public.enforce_task_approval()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.approval_required
     and new.status = 'done'
     and old.status is distinct from 'done'
     and old.approved_at is null
  then
    if not public.has_org_role(
      new.organization_id,
      array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    ) then
      raise exception 'only owner, org_admin or division_manager may approve this task as done';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  end if;
  return new;
end;
$$;

create trigger tasks_enforce_approval
  before update on public.tasks
  for each row execute function public.enforce_task_approval();

-- ---------------------------------------------------------------------------
-- A project can't be marked 'completed' while it still has unresolved
-- tasks — the owner's own words: "a project should not be considered
-- complete simply because its final date has passed; its required
-- deliverables must be completed or formally marked as outstanding."
-- "Formally marked as outstanding" = cancelled; done/cancelled are the
-- only resolved states. This never auto-completes anything by date — it
-- only blocks a *manual* transition to 'completed' while unresolved
-- tasks remain. A project with zero tasks is unaffected (nothing to
-- resolve).
-- ---------------------------------------------------------------------------

create or replace function public.enforce_project_completion_requires_tasks_resolved()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    if exists (
      select 1 from public.tasks t
      where t.project_id = new.id and t.status not in ('done', 'cancelled')
    ) then
      raise exception 'project has unresolved tasks (not done or cancelled) and cannot be marked completed';
    end if;
  end if;
  return new;
end;
$$;

create trigger projects_enforce_completion
  before update on public.projects
  for each row execute function public.enforce_project_completion_requires_tasks_resolved();
