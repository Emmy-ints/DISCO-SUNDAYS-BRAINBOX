-- DISCO OS foundation schema: organizations, profiles, memberships, divisions,
-- audit log, and the RLS policies that enforce multi-tenant isolation.
-- See docs/PERMISSION_MATRIX.md and docs/DECISIONS_NEEDED.md for the policy
-- this schema encodes and what is intentionally left open for later phases.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.membership_role as enum (
  'owner',
  'org_admin',
  'division_manager',
  'staff',
  'finance',
  'client'
);

create type public.membership_status as enum (
  'invited',
  'active',
  'suspended'
);

create type public.division_key as enum (
  'recording_audio_production',
  'artist_development_label_services',
  'publishing_sync_licensing',
  'radio_media',
  'live_events_production',
  'digital_media_content_technology'
);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.membership_role not null,
  status public.membership_status not null default 'invited',
  invited_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table public.divisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key public.division_key not null,
  name text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, key)
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_user_id uuid references auth.users (id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index on public.memberships (user_id);
create index on public.memberships (organization_id);
create index on public.divisions (organization_id);
create index on public.audit_log (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so they can read memberships without
-- recursing through the RLS policies that themselves call these functions)
-- ---------------------------------------------------------------------------

create or replace function public.is_org_member(p_org_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

create or replace function public.has_org_role(p_org_id uuid, p_roles public.membership_role[])
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = any(p_roles)
  );
$$;

-- ---------------------------------------------------------------------------
-- New-user profile provisioning
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Organization creation (atomic: org + owner membership + seeded divisions)
-- Direct inserts into organizations are blocked by RLS; creation must go
-- through this function so a creator can never end up without an owner
-- membership, and so Publishing & Sync Licensing is always seeded disabled.
-- ---------------------------------------------------------------------------

create or replace function public.create_organization(p_name text, p_slug text)
returns public.organizations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org public.organizations;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to create an organization';
  end if;

  insert into public.organizations (name, slug)
  values (p_name, p_slug)
  returning * into v_org;

  insert into public.memberships (organization_id, user_id, role, status)
  values (v_org.id, auth.uid(), 'owner', 'active');

  insert into public.divisions (organization_id, key, name, enabled)
  values
    (v_org.id, 'recording_audio_production', 'Recording & Audio Production', true),
    (v_org.id, 'artist_development_label_services', 'Artist Development & Label Services', true),
    (v_org.id, 'publishing_sync_licensing', 'Publishing & Sync Licensing', false),
    (v_org.id, 'radio_media', 'Disco Sundays Radio & Media', true),
    (v_org.id, 'live_events_production', 'Live Events & Entertainment Production', true),
    (v_org.id, 'digital_media_content_technology', 'Digital Media, Content & Technology', true);

  insert into public.audit_log (organization_id, actor_user_id, action, entity_type, entity_id, after)
  values (v_org.id, auth.uid(), 'organization.created', 'organization', v_org.id, to_jsonb(v_org));

  return v_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- Membership audit trigger — every role/status change is recorded, not just
-- creations. Runs as the function owner (not security definer) so it is not
-- gated by the caller's own RLS visibility of audit_log.
-- ---------------------------------------------------------------------------

create or replace function public.audit_membership_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  insert into public.audit_log (organization_id, actor_user_id, action, entity_type, entity_id, before, after)
  values (
    coalesce(new.organization_id, old.organization_id),
    auth.uid(),
    'membership.' || lower(tg_op),
    'membership',
    coalesce(new.id, old.id),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger memberships_audit
  after insert or update or delete on public.memberships
  for each row execute function public.audit_membership_change();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.divisions enable row level security;
alter table public.audit_log enable row level security;

-- organizations: members can read their orgs; no direct insert (use the RPC
-- above); owner/org_admin can rename, only owner can delete.
create policy organizations_select on public.organizations
  for select using (public.is_org_member(id));

create policy organizations_update on public.organizations
  for update using (public.has_org_role(id, array['owner', 'org_admin']::public.membership_role[]))
  with check (public.has_org_role(id, array['owner', 'org_admin']::public.membership_role[]));

create policy organizations_delete on public.organizations
  for delete using (public.has_org_role(id, array['owner']::public.membership_role[]));

-- profiles: a user always sees/edits their own profile, and can see the
-- profiles of people who share at least one active organization with them.
create policy profiles_select on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1
      from public.memberships m1
      join public.memberships m2 on m2.organization_id = m1.organization_id
      where m1.user_id = auth.uid()
        and m1.status = 'active'
        and m2.user_id = public.profiles.id
        and m2.status = 'active'
    )
  );

create policy profiles_update_own on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid());

-- memberships: a user can always see their own membership rows, plus every
-- membership in an org they belong to. Only owner/org_admin may add or
-- change memberships, and only an existing owner may grant the owner role
-- (an org_admin cannot promote anyone, including themselves, to owner).
create policy memberships_select on public.memberships
  for select using (
    user_id = auth.uid() or public.is_org_member(organization_id)
  );

create policy memberships_insert on public.memberships
  for insert with check (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
    and (role <> 'owner' or public.has_org_role(organization_id, array['owner']::public.membership_role[]))
  );

create policy memberships_update on public.memberships
  for update using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  )
  with check (
    role <> 'owner' or public.has_org_role(organization_id, array['owner']::public.membership_role[])
  );

create policy memberships_delete on public.memberships
  for delete using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );

-- divisions: any org member can see which divisions are enabled; only
-- owner/org_admin can toggle or rename them.
create policy divisions_select on public.divisions
  for select using (public.is_org_member(organization_id));

create policy divisions_update on public.divisions
  for update using (public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[]));

-- audit_log: append-only from trusted functions/triggers; readable only by
-- owner/org_admin. No update or delete policy exists for any role, so the
-- log cannot be altered through the API even by an org owner.
create policy audit_log_select on public.audit_log
  for select using (public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[]));
