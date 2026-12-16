-- Phase 2 slice 4 (decision #2): a person can now hold more than one
-- role within the same organization membership (e.g. staff + artist).
-- This turns memberships.role from a single enum value into a non-empty
-- array, and has_org_role()/has_org_role_with_mfa() from equality into
-- array overlap (&&) — every RLS policy and app permission check that
-- calls those two helpers needs no further change, since their
-- signature (p_org_id uuid, p_roles membership_role[]) is unchanged.
--
-- contractor defaults to the same internal-work access as staff, and
-- artist defaults to the same (no internal-work) access as client, until
-- the business says otherwise — see docs/DECISIONS_NEEDED.md #2 and
-- src/lib/permissions/roles.ts.

-- Drop the two policies that reference role directly (not through the
-- helper functions) so the column type can change underneath them.
drop policy memberships_insert on public.memberships;
drop policy memberships_update on public.memberships;

alter table public.memberships
  alter column role type public.membership_role[] using array[role];

alter table public.memberships
  add constraint memberships_role_non_empty check (array_length(role, 1) > 0);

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
      and m.role && p_roles
  );
$$;

create or replace function public.has_org_role_with_mfa(p_org_id uuid, p_roles public.membership_role[])
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select
    public.has_org_role(p_org_id, p_roles)
    and (
      not exists (
        select 1
        from public.memberships m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = p_org_id
          and m.user_id = auth.uid()
          and m.status = 'active'
          and m.role && p_roles
          and m.role && o.mfa_required_roles
      )
      or public.session_aal() = 'aal2'
    );
$$;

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
  values (v_org.id, auth.uid(), array['owner']::public.membership_role[], 'active');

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

-- memberships_insert/memberships_update: "only an existing owner may
-- grant the owner role" now means "only an existing owner may set a role
-- array that includes owner" — these two policies were last redefined in
-- 20261215100000_mfa.sql (has_org_role_with_mfa), so that's what's live
-- and what needs replacing here, not the original has_org_role versions.
create policy memberships_insert on public.memberships
  for insert with check (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
    and (
      not (role && array['owner']::public.membership_role[])
      or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[])
    )
  );

create policy memberships_update on public.memberships
  for update using (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
  )
  with check (
    not (role && array['owner']::public.membership_role[])
    or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[])
  );
