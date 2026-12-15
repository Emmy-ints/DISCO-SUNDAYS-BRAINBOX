-- Multi-factor authentication: a per-organization, per-role enforcement
-- policy (defaulting to owner/org_admin, matching the business's stated
-- default but editable later — see docs/MFA.md), TOTP-backed via Supabase
-- Auth's own factor/AAL mechanism, plus our own recovery-code layer (not
-- a Supabase-native concept) and a security-event log.
--
-- Design: enrollment is never required to sign in or to create the first
-- organization — only specific *protected mutations* (renaming/deleting an
-- org, managing memberships, toggling divisions, changing this very policy)
-- are gated on the caller's session having actually completed MFA (AAL2)
-- when their role requires it. This is enforced here, in RLS, not just in
-- the app — see docs/TESTING.md for how it's verified.

-- ---------------------------------------------------------------------------
-- Policy configuration + reminder state
-- ---------------------------------------------------------------------------

alter table public.organizations
  add column mfa_required_roles public.membership_role[]
  not null default array['owner', 'org_admin']::public.membership_role[];

alter table public.profiles
  add column mfa_reminder_snoozed_until timestamptz;

-- ---------------------------------------------------------------------------
-- Recovery codes. Never stored in plaintext — only ever returned once, at
-- generation time, straight to the caller; everything after that is a
-- salted bcrypt hash (pgcrypto), and no RLS select policy exists at all, so
-- access is only ever through the SECURITY DEFINER functions below.
-- ---------------------------------------------------------------------------

create table public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create index on public.mfa_recovery_codes (user_id);

alter table public.mfa_recovery_codes enable row level security;
-- Deliberately no policies: not even the owning user can select rows
-- directly. All access is through generate/redeem/clear/count below.

-- ---------------------------------------------------------------------------
-- Security event log (user-scoped, unlike audit_log which is org-scoped).
-- Append-only, same pattern as audit_log: no insert/update/delete policy,
-- rows only ever created by log_mfa_event() and the recovery functions.
-- ---------------------------------------------------------------------------

create table public.user_security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index on public.user_security_events (user_id, created_at desc);

alter table public.user_security_events enable row level security;

create policy user_security_events_select on public.user_security_events
  for select using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- AAL-aware authorization helper
-- ---------------------------------------------------------------------------

create or replace function public.session_aal()
returns text
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1');
$$;

-- Drop-in replacement for has_org_role() in write-policy contexts: same
-- role check, plus — only when the caller's own role is one of this org's
-- mfa_required_roles — a requirement that the current session already
-- completed the MFA challenge (aal2). Never blocks reads, enrollment, or
-- organization creation; only the mutations whose policies call this.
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
          and m.role = any(p_roles)
          and m.role = any(o.mfa_required_roles)
      )
      or public.session_aal() = 'aal2'
    );
$$;

revoke all on function public.session_aal() from public;
grant execute on function public.session_aal() to anon, authenticated;
revoke all on function public.has_org_role_with_mfa(uuid, public.membership_role[]) from public;
grant execute on function public.has_org_role_with_mfa(uuid, public.membership_role[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Re-point the protected-mutation policies at the MFA-aware check. Reads
-- (organizations_select, memberships_select, divisions_select,
-- profiles_*, audit_log_select) are untouched — MFA gates mutations, not
-- visibility.
-- ---------------------------------------------------------------------------

drop policy organizations_update on public.organizations;
create policy organizations_update on public.organizations
  for update using (public.has_org_role_with_mfa(id, array['owner', 'org_admin']::public.membership_role[]))
  with check (public.has_org_role_with_mfa(id, array['owner', 'org_admin']::public.membership_role[]));

drop policy organizations_delete on public.organizations;
create policy organizations_delete on public.organizations
  for delete using (public.has_org_role_with_mfa(id, array['owner']::public.membership_role[]));

drop policy memberships_insert on public.memberships;
create policy memberships_insert on public.memberships
  for insert with check (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
    and (role <> 'owner' or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[]))
  );

drop policy memberships_update on public.memberships;
create policy memberships_update on public.memberships
  for update using (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
  )
  with check (
    role <> 'owner' or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[])
  );

drop policy memberships_delete on public.memberships;
create policy memberships_delete on public.memberships
  for delete using (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );

drop policy divisions_update on public.divisions;
create policy divisions_update on public.divisions
  for update using (public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[]))
  with check (public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[]));

-- ---------------------------------------------------------------------------
-- Recovery-code lifecycle (authenticated users only — these act on the
-- caller's own auth.uid(), there is no "act on someone else" path here).
-- ---------------------------------------------------------------------------

create or replace function public.generate_mfa_recovery_codes()
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_codes text[] := '{}';
  v_raw text;
  v_code text;
  i int;
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;

  delete from public.mfa_recovery_codes where user_id = auth.uid() and used_at is null;

  for i in 1..10 loop
    v_raw := upper(encode(extensions.gen_random_bytes(5), 'hex'));
    v_code := substr(v_raw, 1, 5) || '-' || substr(v_raw, 6, 5);
    insert into public.mfa_recovery_codes (user_id, code_hash)
    values (auth.uid(), extensions.crypt(v_code, extensions.gen_salt('bf')));
    v_codes := array_append(v_codes, v_code);
  end loop;

  insert into public.user_security_events (user_id, event)
  values (auth.uid(), 'mfa.recovery_codes_generated');

  return v_codes;
end;
$$;

create or replace function public.redeem_mfa_recovery_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;

  select id into v_id
  from public.mfa_recovery_codes
  where user_id = auth.uid()
    and used_at is null
    and code_hash = extensions.crypt(p_code, code_hash)
  limit 1;

  if v_id is null then
    return false;
  end if;

  update public.mfa_recovery_codes
  set used_at = now()
  where id = v_id and used_at is null;

  if found then
    insert into public.user_security_events (user_id, event)
    values (auth.uid(), 'mfa.recovery_used');
    return true;
  end if;

  return false;
end;
$$;

create or replace function public.clear_mfa_recovery_codes()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;
  delete from public.mfa_recovery_codes where user_id = auth.uid();
end;
$$;

create or replace function public.get_mfa_recovery_code_counts()
returns table (total int, remaining int)
language sql
security definer
stable
set search_path = public
as $$
  select count(*)::int as total, count(*) filter (where used_at is null)::int as remaining
  from public.mfa_recovery_codes
  where user_id = auth.uid();
$$;

create or replace function public.log_mfa_event(p_event text, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;
  if p_event not in ('mfa.enrolled', 'mfa.unenrolled', 'mfa.verify_failed') then
    raise exception 'unknown security event: %', p_event;
  end if;
  insert into public.user_security_events (user_id, event, metadata)
  values (auth.uid(), p_event, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

revoke all on function public.generate_mfa_recovery_codes() from public;
revoke all on function public.redeem_mfa_recovery_code(text) from public;
revoke all on function public.clear_mfa_recovery_codes() from public;
revoke all on function public.get_mfa_recovery_code_counts() from public;
revoke all on function public.log_mfa_event(text, jsonb) from public;

grant execute on function public.generate_mfa_recovery_codes() to authenticated;
grant execute on function public.redeem_mfa_recovery_code(text) to authenticated;
grant execute on function public.clear_mfa_recovery_codes() to authenticated;
grant execute on function public.get_mfa_recovery_code_counts() to authenticated;
grant execute on function public.log_mfa_event(text, jsonb) to authenticated;
