-- Release & Programme Calendar — new, additive Phase 3+ module.
-- Owner-directed (2026-12-16/17): one coordinated system for planning,
-- approving, promoting and tracking music releases, video premieres,
-- social content, radio programming, live events and company
-- announcements, integrated with the existing main calendar
-- (dashboard/calendar, which reads tasks.due_date) rather than a second,
-- disconnected calendar.
--
-- Additive only: no existing table, column, function, trigger or policy
-- is altered. New table + new trigger functions + new RLS policies only.
-- See docs/DECISIONS_NEEDED.md for the new row covering every default
-- chosen below (role sets, same-day-only conflict granularity, no
-- client-facing visibility, deferred recurring-template engine, deferred
-- time-based reminders).
--
-- Scope deliberately excludes (see docs/DECISIONS_NEEDED.md):
-- - The admin-configurable 2027 recurring scheduling-template engine —
--   owner chose "defer to a follow-up slice."
-- - Time-based "upcoming in 48h" reminders — every existing notification
--   trigger in this schema is event-driven (insert/update); there is no
--   cron/scheduled-job infrastructure anywhere in this app to build on.
-- - A structured assets/milestones/promotional-timeline sub-table — a
--   release that needs one links related_project_id to an ordinary
--   Project and tracks milestones as ordinary Tasks on it, reusing
--   20261217090000_projects_tasks.sql instead of duplicating it.
-- - Calendar sharing with invited non-member collaborators — no such
--   concept exists anywhere in this app.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.release_item_type as enum (
  'music_release',
  'video_premiere',
  'social_content',
  'radio_programming',
  'live_event',
  'company_announcement'
);

-- "Published / Completed" from the spec collapses to the single terminal
-- value 'published' — a default, not confirmed terminology, see
-- docs/DECISIONS_NEEDED.md.
create type public.release_item_status as enum (
  'draft',
  'planned',
  'awaiting_approval',
  'scheduled',
  'ready',
  'published',
  'postponed',
  'cancelled'
);

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.release_programme_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  division_id uuid references public.divisions (id) on delete set null,
  item_type public.release_item_type not null,
  title text not null,
  description text,
  status public.release_item_status not null default 'draft',
  -- Free text, matching notifications.type's precedent: only 'internal'
  -- is used or selectable anywhere in this pass (no client-facing surface
  -- exists anywhere in this app yet), but a future value needs no
  -- migration. See docs/DECISIONS_NEEDED.md.
  visibility text not null default 'internal',
  -- An absolute instant; time_zone below is display-only (which local
  -- calendar day/time this renders as), never ambiguous.
  planned_at timestamptz,
  time_zone text not null default 'America/New_York',
  owner_user_id uuid references auth.users (id) on delete set null,
  related_project_id uuid references public.projects (id) on delete set null,
  related_contact_id uuid references public.contacts (id) on delete set null,
  target_platforms text[] not null default '{}'::text[],
  notes text,
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.release_programme_items (organization_id);
create index on public.release_programme_items (division_id);
create index on public.release_programme_items (status);
create index on public.release_programme_items (planned_at);

-- ---------------------------------------------------------------------------
-- Defense-in-depth: related_project_id / related_contact_id, if set, must
-- belong to the same organization_id as this row — same discipline as
-- every other cross-table reference in this schema.
-- ---------------------------------------------------------------------------

create or replace function public.validate_release_item_links()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.related_project_id is not null then
    if not exists (
      select 1 from public.projects p
      where p.id = new.related_project_id and p.organization_id = new.organization_id
    ) then
      raise exception 'related_project_id % does not belong to organization %', new.related_project_id, new.organization_id;
    end if;
  end if;

  if new.related_contact_id is not null then
    if not exists (
      select 1 from public.contacts c
      where c.id = new.related_contact_id and c.organization_id = new.organization_id
    ) then
      raise exception 'related_contact_id % does not belong to organization %', new.related_contact_id, new.organization_id;
    end if;
  end if;

  return new;
end;
$$;

create trigger release_items_validate_links
  before insert or update on public.release_programme_items
  for each row execute function public.validate_release_item_links();

-- ---------------------------------------------------------------------------
-- Approval gate, enforced at the database layer (not just hidden in the
-- UI): only owner/org_admin/division_manager may move an item out of
-- 'awaiting_approval' into 'scheduled'/'ready'/'published'.
-- ---------------------------------------------------------------------------

create or replace function public.enforce_release_item_approval()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status = 'awaiting_approval'
     and new.status in ('scheduled', 'ready', 'published')
     and new.status is distinct from old.status
  then
    if not public.has_org_role(
      new.organization_id,
      array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    ) then
      raise exception 'only owner, org_admin or division_manager may approve a release/programme item';
    end if;

    new.approved_by := auth.uid();
    new.approved_at := now();
  end if;

  return new;
end;
$$;

create trigger release_items_enforce_approval
  before update on public.release_programme_items
  for each row execute function public.enforce_release_item_approval();

-- ---------------------------------------------------------------------------
-- Audit trigger — identical shape to audit_task_change()/audit_booking_change()
-- (SECURITY DEFINER + organization-existence guard). Satisfies "maintain a
-- history of important status and scheduling changes" with zero new tables.
-- ---------------------------------------------------------------------------

create or replace function public.audit_release_item_change()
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
      'release_item.' || lower(tg_op),
      'release_programme_item',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger release_items_audit
  after insert or update or delete on public.release_programme_items
  for each row execute function public.audit_release_item_change();

-- ---------------------------------------------------------------------------
-- Notifications — reusing the existing free-text notifications.type
-- mechanism (20261219090000_notifications.sql), zero schema change needed.
-- Unlike the two existing notification triggers (which notify exactly one
-- recipient), an approval request fans out to every qualifying org member
-- — a new one-to-many insert pattern, still via the same table/shape.
-- ---------------------------------------------------------------------------

create or replace function public.notify_release_item_approval_requested()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'awaiting_approval'
     and (tg_op = 'INSERT' or old.status is distinct from 'awaiting_approval')
  then
    insert into public.notifications (organization_id, recipient_id, actor_id, type, entity_type, entity_id, body)
    select
      new.organization_id,
      m.user_id,
      auth.uid(),
      'release_item_approval_requested',
      'release_programme_item',
      new.id,
      '"' || new.title || '" is awaiting your approval'
    from public.memberships m
    where m.organization_id = new.organization_id
      and m.status = 'active'
      and m.role && array['owner', 'org_admin', 'division_manager']::public.membership_role[]
      and m.user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  end if;

  return new;
end;
$$;

create trigger release_items_notify_approval_requested
  after insert or update on public.release_programme_items
  for each row execute function public.notify_release_item_approval_requested();

create or replace function public.notify_release_item_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_verb text;
begin
  if new.status is distinct from old.status and new.status in ('postponed', 'cancelled') then
    v_verb := case when new.status = 'postponed' then 'postponed' else 'cancelled' end;

    if new.owner_user_id is not null then
      insert into public.notifications (organization_id, recipient_id, actor_id, type, entity_type, entity_id, body)
      values (
        new.organization_id, new.owner_user_id, auth.uid(),
        'release_item_' || v_verb, 'release_programme_item', new.id,
        '"' || new.title || '" was ' || v_verb
      );
    end if;

    if new.created_by is not null and new.created_by is distinct from new.owner_user_id then
      insert into public.notifications (organization_id, recipient_id, actor_id, type, entity_type, entity_id, body)
      values (
        new.organization_id, new.created_by, auth.uid(),
        'release_item_' || v_verb, 'release_programme_item', new.id,
        '"' || new.title || '" was ' || v_verb
      );
    end if;
  end if;

  return new;
end;
$$;

create trigger release_items_notify_status_change
  after update on public.release_programme_items
  for each row execute function public.notify_release_item_status_change();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.release_programme_items enable row level security;

-- Same role split as projects/tasks/contacts (the established
-- "internal work" convention): everyone except client/artist can read,
-- create and edit; only owner/org_admin can delete. The narrower
-- "approve" action is further gated by enforce_release_item_approval()
-- above at the trigger level, not by RLS alone.
create policy release_items_select on public.release_programme_items
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

create policy release_items_insert on public.release_programme_items
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

create policy release_items_update on public.release_programme_items
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

create policy release_items_delete on public.release_programme_items
  for delete using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );
