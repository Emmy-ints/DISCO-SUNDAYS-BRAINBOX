-- Phase 2 slice 2: projects + tasks — the second piece of
-- docs/BUILD_PLAN.md's "shared work foundation" (build guide Section 16's
-- list of platform areas names "(5) projects" and "(6) tasks/workflows"
-- separately, but gives no field-level spec for either, unlike the CRM
-- row). Comments/activity feed, in-app notifications, and calendar are
-- deliberately NOT in this slice — see docs/DECISIONS_NEEDED.md.
--
-- Scope kept deliberately minimal, matching the CRM contacts slice:
-- - A task always belongs to a project (no standalone tasks yet) —
--   a default, not confirmed policy.
-- - No per-project membership/collaborator list yet — visibility is
--   org-wide for any role that can read projects at all, the same model
--   contacts already uses (see docs/PERMISSION_MATRIX.md "Open for later
--   phases"). A division-scoped or per-project ACL model is explicitly
--   deferred, not guessed here.
-- - task_status/project_status values below are a reasonable starting
--   set, not confirmed business workflow terminology.
--
-- Who can read/write projects/tasks is a default, not confirmed business
-- policy — same caveat as CRM contacts — see docs/DECISIONS_NEEDED.md and
-- docs/PERMISSION_MATRIX.md.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create type public.project_status as enum ('active', 'on_hold', 'completed', 'archived');
create type public.task_status as enum ('todo', 'in_progress', 'done', 'cancelled');

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  description text,
  status public.project_status not null default 'active',
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Denormalized from projects.organization_id via the trigger below
  -- (never trusted from the client) — same pattern as
  -- contact_methods.organization_id in 20261216090000_crm_contacts.sql.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null,
  description text,
  status public.task_status not null default 'todo',
  -- Not FK-restricted to the project's organization's members at the DB
  -- layer — see the migration header comment. Any auth.users row is
  -- accepted; the UI should only offer the project's org members.
  assignee_id uuid references auth.users (id),
  due_date date,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.projects (organization_id);
create index on public.tasks (project_id);
create index on public.tasks (organization_id);
create index on public.tasks (assignee_id);

-- ---------------------------------------------------------------------------
-- organization_id on tasks always comes from its parent project
-- ---------------------------------------------------------------------------

create or replace function public.set_task_org()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  select p.organization_id into new.organization_id
  from public.projects p
  where p.id = new.project_id;

  if new.organization_id is null then
    raise exception 'project % does not exist', new.project_id;
  end if;

  return new;
end;
$$;

create trigger tasks_set_org
  before insert on public.tasks
  for each row execute function public.set_task_org();

-- ---------------------------------------------------------------------------
-- Audit triggers — same SECURITY DEFINER + organization-existence-guard
-- pattern as audit_contact_change() in 20261216090000_crm_contacts.sql
-- (itself matching the fixed audit_membership_change()). SECURITY DEFINER
-- is required, not optional: audit_log has no insert policy for anyone.
-- ---------------------------------------------------------------------------

create or replace function public.audit_project_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.organizations o
    where o.id = coalesce(new.organization_id, old.organization_id)
  ) then
    insert into public.audit_log (organization_id, actor_user_id, action, entity_type, entity_id, before, after)
    values (
      coalesce(new.organization_id, old.organization_id),
      auth.uid(),
      'project.' || lower(tg_op),
      'project',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger projects_audit
  after insert or update or delete on public.projects
  for each row execute function public.audit_project_change();

create or replace function public.audit_task_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.organizations o
    where o.id = coalesce(new.organization_id, old.organization_id)
  ) then
    insert into public.audit_log (organization_id, actor_user_id, action, entity_type, entity_id, before, after)
    values (
      coalesce(new.organization_id, old.organization_id),
      auth.uid(),
      'task.' || lower(tg_op),
      'task',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger tasks_audit
  after insert or update or delete on public.tasks
  for each row execute function public.audit_task_change();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.projects enable row level security;
alter table public.tasks enable row level security;

-- Same role split as CRM contacts (docs/DECISIONS_NEEDED.md #21 and the
-- new row this migration adds for projects/tasks): every role except
-- `client` can read and manage; only `owner`/`org_admin` can delete.
create policy projects_select on public.projects
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy projects_insert on public.projects
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy projects_update on public.projects
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy projects_delete on public.projects
  for delete using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );

-- tasks follow the same role split as their parent project for
-- select/insert/update; delete is owner/org_admin-only, matching
-- projects_delete's more cautious default (not the broader
-- select/insert/update roles) — see docs/TESTING.md's note on this exact
-- asymmetry having been missed once already for contact_methods_delete.
create policy tasks_select on public.tasks
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy tasks_insert on public.tasks
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy tasks_update on public.tasks
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy tasks_delete on public.tasks
  for delete using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );
