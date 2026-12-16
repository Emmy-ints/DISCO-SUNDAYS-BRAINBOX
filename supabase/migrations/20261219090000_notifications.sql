-- Phase 2 slice 3 (part 2): in-app notifications — the second piece of
-- docs/BUILD_PLAN.md's remaining "shared work foundation" work. Comments
-- and the activity feed already shipped (20261218090000_comments.sql);
-- a calendar view is deliberately NOT in this migration — it gets its
-- own slice, and needs no schema change (it reads tasks.due_date).
--
-- Scope kept deliberately minimal:
-- - One notifications table, recipient-scoped (recipient_id = auth.uid()
--   is the whole security model — no organization-role check is needed
--   for select/update/delete since a notification is never visible to
--   anyone but the person it's for), with organization_id kept anyway
--   for UI filtering by active org and for a straightforward index.
-- - Rows are created only by triggers (SECURITY DEFINER, same pattern as
--   audit_log's insert-only-from-trusted-functions design) — no insert
--   policy exists for `authenticated` or `anon`.
-- - Two trigger-driven notification types, chosen as the two clearest,
--   least-ambiguous "someone did something that needs you" events this
--   schema can already express without guessing further business policy:
--   (1) a task is assigned to you (on insert or on reassignment), and
--   (2) someone comments on something you created (contact/project/task).
--   Who gets notified about what, and whether more event types exist, is
--   a default, not confirmed business policy — see docs/DECISIONS_NEEDED.md.
-- - Unlike audit_log, a recipient CAN delete their own notifications
--   (it's an inbox, not a compliance record) and mark them read.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  actor_id uuid references auth.users (id),
  -- Free text, not an enum, matching audit_log's own entity_type/action
  -- columns — new notification types shouldn't require a migration.
  type text not null,
  entity_type text not null,
  entity_id uuid not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index on public.notifications (recipient_id, read_at);
create index on public.notifications (organization_id);

-- ---------------------------------------------------------------------------
-- Trigger: notify a task's assignee, on insert or reassignment
-- ---------------------------------------------------------------------------

create or replace function public.notify_task_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_should_notify boolean;
begin
  -- OLD is unassigned on INSERT, so it must never be referenced on that
  -- path — branch on tg_op explicitly rather than relying on OR
  -- short-circuiting, which Postgres documents as not guaranteed.
  if tg_op = 'INSERT' then
    v_should_notify := new.assignee_id is not null;
  else
    v_should_notify := new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id;
  end if;

  if v_should_notify and new.assignee_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) then
    insert into public.notifications (organization_id, recipient_id, actor_id, type, entity_type, entity_id, body)
    values (
      new.organization_id,
      new.assignee_id,
      auth.uid(),
      'task_assigned',
      'task',
      new.id,
      'You were assigned to "' || new.title || '"'
    );
  end if;
  return new;
end;
$$;

create trigger tasks_notify_assignment
  after insert or update on public.tasks
  for each row execute function public.notify_task_assignment();

-- ---------------------------------------------------------------------------
-- Trigger: notify the commented-on entity's creator about a new comment
-- ---------------------------------------------------------------------------

create or replace function public.notify_comment_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recipient uuid;
  v_entity_type text;
  v_entity_id uuid;
  v_label text;
begin
  if new.contact_id is not null then
    select created_by, display_name into v_recipient, v_label from public.contacts where id = new.contact_id;
    v_entity_type := 'contact';
    v_entity_id := new.contact_id;
  elsif new.project_id is not null then
    select created_by, name into v_recipient, v_label from public.projects where id = new.project_id;
    v_entity_type := 'project';
    v_entity_id := new.project_id;
  elsif new.task_id is not null then
    select created_by, title into v_recipient, v_label from public.tasks where id = new.task_id;
    v_entity_type := 'task';
    v_entity_id := new.task_id;
  end if;

  if v_recipient is not null and v_recipient <> new.author_id then
    insert into public.notifications (organization_id, recipient_id, actor_id, type, entity_type, entity_id, body)
    values (
      new.organization_id,
      v_recipient,
      new.author_id,
      'new_comment',
      v_entity_type,
      v_entity_id,
      'New comment on "' || coalesce(v_label, v_entity_type) || '"'
    );
  end if;

  return new;
end;
$$;

create trigger comments_notify_created
  after insert on public.comments
  for each row execute function public.notify_comment_created();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.notifications enable row level security;

create policy notifications_select on public.notifications
  for select using (recipient_id = (select auth.uid()));

-- Recipients can only ever update their own row (e.g. to set read_at) —
-- RLS can't restrict which columns change, so the UI/actions are what
-- keep this to "mark read", not a general-purpose edit.
create policy notifications_update on public.notifications
  for update using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

create policy notifications_delete on public.notifications
  for delete using (recipient_id = (select auth.uid()));

-- No insert policy for `authenticated`/`anon`: rows are created only by
-- the SECURITY DEFINER triggers above, the same append-only-from-trusted-
-- functions shape as audit_log.
