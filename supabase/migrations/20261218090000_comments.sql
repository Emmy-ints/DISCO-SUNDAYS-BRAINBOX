-- Phase 2 slice 3 (part 1): comments — the first piece of
-- docs/BUILD_PLAN.md's remaining "shared work foundation" work ("Comments/
-- activity feed, in-app notifications, calendar" row in
-- docs/FEATURE_REGISTER.md). The activity feed itself needs no schema
-- change: it's a UI surface over the existing audit_log table (see
-- docs/DECISIONS_NEEDED.md). In-app notifications and the calendar are
-- deliberately NOT in this migration — they get their own slices.
--
-- Scope kept deliberately minimal, matching the CRM contacts and
-- projects/tasks slices:
-- - One comments table shared by contacts, projects and tasks (one of
--   three FK columns is set, enforced by a check constraint), rather than
--   a separate comments_on_contacts/comments_on_projects/... table per
--   entity. This is a schema-shape choice, not a business-policy default,
--   but it's recorded in docs/DECISIONS_NEEDED.md anyway for visibility.
-- - Read/write role split matches the commented-on entity's own split
--   (every role except `client` can read/write) — reusing decision #21/#22
--   rather than inventing a new one.
-- - A comment can only be edited or deleted by its own author, with
--   `owner`/`org_admin` able to delete (not edit) any comment for
--   moderation — a default, not confirmed business policy. See
--   docs/DECISIONS_NEEDED.md.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  -- Denormalized from whichever of contact_id/project_id/task_id is set,
  -- via the trigger below (never trusted from the client) — same pattern
  -- as contact_methods.organization_id and tasks.organization_id.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  author_id uuid not null references auth.users (id),
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comments_exactly_one_entity check (
    (case when contact_id is not null then 1 else 0 end)
    + (case when project_id is not null then 1 else 0 end)
    + (case when task_id is not null then 1 else 0 end)
    = 1
  )
);

create index on public.comments (organization_id);
create index on public.comments (contact_id);
create index on public.comments (project_id);
create index on public.comments (task_id);

-- ---------------------------------------------------------------------------
-- organization_id always comes from whichever parent entity is set
-- ---------------------------------------------------------------------------

create or replace function public.set_comment_org()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.contact_id is not null then
    select c.organization_id into new.organization_id
    from public.contacts c
    where c.id = new.contact_id;
  elsif new.project_id is not null then
    select p.organization_id into new.organization_id
    from public.projects p
    where p.id = new.project_id;
  elsif new.task_id is not null then
    select t.organization_id into new.organization_id
    from public.tasks t
    where t.id = new.task_id;
  end if;

  if new.organization_id is null then
    raise exception 'comment references a non-existent parent entity';
  end if;

  return new;
end;
$$;

create trigger comments_set_org
  before insert on public.comments
  for each row execute function public.set_comment_org();

-- ---------------------------------------------------------------------------
-- Audit trigger — same SECURITY DEFINER + organization-existence-guard
-- pattern as audit_task_change()/audit_project_change(). SECURITY DEFINER
-- is required, not optional: audit_log has no insert policy for anyone.
-- ---------------------------------------------------------------------------

create or replace function public.audit_comment_change()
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
      'comment.' || lower(tg_op),
      'comment',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger comments_audit
  after insert or update or delete on public.comments
  for each row execute function public.audit_comment_change();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.comments enable row level security;

-- Same role split as the commented-on entities (contacts/projects/tasks):
-- every role except `client` can read and create comments.
create policy comments_select on public.comments
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy comments_insert on public.comments
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
    and author_id = (select auth.uid())
  );

-- Only the comment's own author may edit it — not even owner/org_admin,
-- since editing changes what someone else is recorded as having said.
-- (Deletion, below, is different: removing a comment entirely is a
-- moderation action, not a rewrite of someone's words.)
-- auth.uid() is wrapped in `(select ...)` in these policies (unlike the
-- role-check-only comments_select) so Postgres evaluates it once per
-- query instead of once per row — see the Supabase performance advisor's
-- auth_rls_initplan lint.
create policy comments_update on public.comments
  for update using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

-- Author can delete their own comment; owner/org_admin can delete any
-- comment in their organization (moderation override) — a default, not
-- confirmed business policy. See docs/DECISIONS_NEEDED.md.
create policy comments_delete on public.comments
  for delete using (
    author_id = (select auth.uid())
    or public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );
