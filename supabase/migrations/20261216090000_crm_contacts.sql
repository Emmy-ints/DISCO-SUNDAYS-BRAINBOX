-- Phase 2 slice 1: CRM contacts — the first piece of
-- docs/BUILD_PLAN.md's "shared work foundation" (build guide Section 16,
-- row "CRM and sales": "Contacts, contact methods, ..."). Leads,
-- opportunities, deals, interactions and communication history are
-- deliberately NOT in this slice — see docs/DECISIONS_NEEDED.md for why
-- they're left for a later slice rather than guessed now.
--
-- Who can read/write contacts is a default, not confirmed business policy
-- (same caveat as the Phase 1 permission matrix) — see
-- docs/DECISIONS_NEEDED.md and docs/PERMISSION_MATRIX.md.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create type public.contact_method_type as enum ('email', 'phone', 'other');

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  display_name text not null,
  company text,
  -- Free text, not an enum: the business hasn't defined a source taxonomy
  -- yet (build guide Section 16 names "source" but not its values), and
  -- inventing one here would be guessing policy.
  source text,
  notes text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.contact_methods (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  -- Denormalized from contacts.organization_id via the trigger below (never
  -- trusted from the client) so RLS can check it directly, the same way
  -- every other org-scoped table in this schema does, without a join.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  method_type public.contact_method_type not null,
  value text not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create index on public.contacts (organization_id);
create index on public.contact_methods (contact_id);
create index on public.contact_methods (organization_id);

-- ---------------------------------------------------------------------------
-- organization_id on contact_methods always comes from its parent contact
-- ---------------------------------------------------------------------------

create or replace function public.set_contact_method_org()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  select c.organization_id into new.organization_id
  from public.contacts c
  where c.id = new.contact_id;

  if new.organization_id is null then
    raise exception 'contact % does not exist', new.contact_id;
  end if;

  return new;
end;
$$;

create trigger contact_methods_set_org
  before insert on public.contact_methods
  for each row execute function public.set_contact_method_org();

-- ---------------------------------------------------------------------------
-- Audit trigger — same pattern as the *fixed* audit_membership_change in
-- 20261215100100_fix_audit_membership_trigger_security_definer.sql:
-- SECURITY DEFINER is required, not optional, because audit_log has no
-- insert policy for anyone (by design) — without it, every real
-- contacts insert/update/delete would fail outright the same way every
-- real membership change did before that fix. Also carries the
-- organization-existence guard from
-- 20261215090200_fix_audit_trigger_on_cascade_delete.sql (deleting an
-- organization cascades to its contacts, which would otherwise try to log
-- against an organization disappearing in the same statement).
-- ---------------------------------------------------------------------------

create or replace function public.audit_contact_change()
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
      'contact.' || lower(tg_op),
      'contact',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger contacts_audit
  after insert or update or delete on public.contacts
  for each row execute function public.audit_contact_change();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.contacts enable row level security;
alter table public.contact_methods enable row level security;

-- Default: every role except `client` can read and manage contacts — CRM
-- data (names, emails, phone numbers of prospects/customers) is internal
-- business data, not something to expose through the `client` role today,
-- which has no scoped client-portal model yet (see
-- docs/PERMISSION_MATRIX.md). `owner`/`org_admin` additionally get delete,
-- a more cautious default than letting any staff member permanently
-- remove a contact. This whole split is a default, not confirmed policy —
-- see docs/DECISIONS_NEEDED.md.
create policy contacts_select on public.contacts
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy contacts_insert on public.contacts
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy contacts_update on public.contacts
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

create policy contacts_delete on public.contacts
  for delete using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );

-- contact_methods follow the same role split as their parent contact for
-- select/insert/update. Delete is the exception, matching contacts_delete's
-- more cautious owner/org_admin-only default rather than the broader
-- select/insert/update roles — a staff member who can edit a contact's
-- methods still can't permanently remove one.
create policy contact_methods_select on public.contact_methods
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy contact_methods_insert on public.contact_methods
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance']::public.membership_role[]
    )
  );

create policy contact_methods_update on public.contact_methods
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

create policy contact_methods_delete on public.contact_methods
  for delete using (
    public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );
