-- Square sync (decision #26 in docs/DECISIONS_NEEDED.md): the first sync
-- slice is customers + bookings + payments, delivered via Square webhooks.
-- Square remains the system of record for bookings/payments (decision #13)
-- — these tables are a *read model* for CRM tracking/reporting, not a
-- replacement for Square. All writes to these tables happen from the
-- webhook receiver (task #35, not yet built) using the service-role
-- client, which bypasses RLS entirely — so, deliberately, none of the
-- tables below have an insert/update policy for the `authenticated` role.
-- A human app user can only ever read this data, never create or edit it
-- by hand; that keeps it trustworthy as a mirror of what Square actually
-- recorded.
--
-- Deliberately NOT built in this migration (not yet decided or scoped):
--   - A services/catalog table mapping Square catalog items to DISCO
--     services — decision #26 only confirmed customers+bookings+payments,
--     not a service taxonomy. `booking_segments.service_variation_name` is
--     passthrough text from Square's own catalog, not a foreign key into
--     anything DISCO-owned.
--   - Reconciling `bookings.division_id` automatically from location ---
--     left null until the webhook handler sets it (today it would always
--     resolve to recording_audio_production, the only Square-integrated
--     division, but that mapping is an application decision, not a
--     schema-level assumption).
--   - A backfill job for pre-existing Square history (webhooks only
--     cover events from here forward).
--   - Shopify/social media sync (same decision #26, separate, later).
--
-- Booking/payment `status` columns are plain text, not enums: they mirror
-- whatever Square sends verbatim. Square's own status vocabulary is not
-- something this schema should gate inserts on — an enum here would start
-- silently rejecting real sync data the day Square adds a new status
-- value, which is a worse failure mode than an unrecognized string the
-- app can still store and display.

-- ---------------------------------------------------------------------------
-- contacts: link to the matching Square customer, when one exists
-- ---------------------------------------------------------------------------

alter table public.contacts
  add column square_customer_id text;

-- Partial unique index, not a plain unique column: most contacts will
-- never have a Square customer (only recording_audio_production is
-- Square-integrated today), and a plain unique constraint would treat
-- every one of those nulls as needing to be distinct from every other
-- null, which is actually how Postgres already treats nulls in unique
-- indexes — this index exists to be explicit about the real constraint
-- (no two contacts in the same org can claim the same Square customer).
create unique index contacts_square_customer_id_key
  on public.contacts (organization_id, square_customer_id)
  where square_customer_id is not null;

-- ---------------------------------------------------------------------------
-- square_locations: reference data for the business's own Square locations
-- ---------------------------------------------------------------------------

create table public.square_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  square_location_id text not null,
  name text not null,
  -- Square's own ACTIVE/INACTIVE (or whatever it sends), passthrough.
  status text not null,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, square_location_id)
);

-- ---------------------------------------------------------------------------
-- bookings: DISCO's read model of a Square Booking (an appointment)
-- ---------------------------------------------------------------------------

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- Null until the webhook handler resolves it; see header comment.
  division_id uuid references public.divisions (id) on delete set null,
  square_booking_id text not null,
  square_location_id text,
  -- Nullable: a booking webhook can arrive before the matching customer
  -- sync has landed (Square does not guarantee webhook delivery order).
  -- A reconciliation pass to backfill this later is not yet built.
  contact_id uuid references public.contacts (id) on delete set null,
  status text not null,
  starts_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, square_booking_id)
);

-- One row per Square appointment segment (a single booking can cover more
-- than one service/staff member) — same parent/child shape as
-- contacts/contact_methods.
create table public.booking_segments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  -- Denormalized from the parent booking via trigger, same reason as
  -- contact_methods.organization_id: RLS can check it directly.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  square_service_variation_id text,
  service_variation_name text,
  square_team_member_id text,
  duration_minutes integer,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- payments: DISCO's read model of a Square Payment
-- ---------------------------------------------------------------------------

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  square_payment_id text not null,
  square_order_id text,
  -- Soft reference only (no FK): a payment can reference a booking that
  -- hasn't synced yet, for the same out-of-order-webhook reason as
  -- bookings.contact_id above. Join against bookings.square_booking_id
  -- in application code, not the database.
  square_booking_id text,
  contact_id uuid references public.contacts (id) on delete set null,
  square_location_id text,
  status text not null,
  -- Money as integer minor units + currency code, never a float, same
  -- reasoning Square's own API uses.
  amount_cents bigint not null,
  currency text not null,
  raw jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, square_payment_id)
);

-- ---------------------------------------------------------------------------
-- square_webhook_events: raw delivery log, for idempotency and debugging
-- ---------------------------------------------------------------------------

create table public.square_webhook_events (
  id uuid primary key default gen_random_uuid(),
  -- Square's own event id: the dedup key the webhook handler checks
  -- before processing a delivery (Square can and does redeliver).
  square_event_id text not null unique,
  -- Nullable: today there is exactly one org and one Square merchant, so
  -- the handler will always resolve this at insert time in practice, but
  -- the raw event must still be stored even if that resolution ever
  -- fails, rather than being dropped.
  organization_id uuid references public.organizations (id) on delete cascade,
  merchant_id text not null,
  event_type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index on public.square_locations (organization_id);
create index on public.bookings (organization_id);
create index on public.bookings (contact_id);
create index on public.bookings (square_location_id);
create index on public.booking_segments (booking_id);
create index on public.booking_segments (organization_id);
create index on public.payments (organization_id);
create index on public.payments (contact_id);
create index on public.payments (square_booking_id);
create index on public.square_webhook_events (organization_id, received_at desc);
create index on public.square_webhook_events (event_type);

-- ---------------------------------------------------------------------------
-- organization_id on booking_segments always comes from its parent booking
-- (same pattern as contact_methods / set_contact_method_org)
-- ---------------------------------------------------------------------------

create or replace function public.set_booking_segment_org()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  select b.organization_id into new.organization_id
  from public.bookings b
  where b.id = new.booking_id;

  if new.organization_id is null then
    raise exception 'booking % does not exist', new.booking_id;
  end if;

  return new;
end;
$$;

create trigger booking_segments_set_org
  before insert on public.booking_segments
  for each row execute function public.set_booking_segment_org();

-- ---------------------------------------------------------------------------
-- Audit triggers — same SECURITY DEFINER + organization-existence-guard
-- pattern as audit_contact_change, for the same reason: audit_log has no
-- insert policy for anyone, and an organization cascade-delete must not
-- fail trying to log against an organization disappearing mid-statement.
-- Only the parent tables (bookings, payments) are audited, not their
-- children (booking_segments) or the raw webhook log — same convention as
-- contact_methods not getting its own audit trigger.
-- ---------------------------------------------------------------------------

create or replace function public.audit_booking_change()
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
      'booking.' || lower(tg_op),
      'booking',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger bookings_audit
  after insert or update or delete on public.bookings
  for each row execute function public.audit_booking_change();

create or replace function public.audit_payment_change()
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
      'payment.' || lower(tg_op),
      'payment',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger payments_audit
  after insert or update or delete on public.payments
  for each row execute function public.audit_payment_change();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.square_locations enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_segments enable row level security;
alter table public.payments enable row level security;
alter table public.square_webhook_events enable row level security;

-- square_locations: reference data, readable by the same internal-work
-- role set as contacts/projects/tasks (everyone except client/artist).
-- No insert/update/delete policy for `authenticated` — only the
-- service-role sync handler writes this table.
create policy square_locations_select on public.square_locations
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

-- bookings / booking_segments: scheduling data, not money — same
-- internal-work role set as contacts/projects/tasks. This is a default,
-- not confirmed business policy (same caveat as every other role split
-- in this schema) — see docs/DECISIONS_NEEDED.md #26. No insert/update/
-- delete policy for `authenticated`: see header comment.
create policy bookings_select on public.bookings
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

create policy booking_segments_select on public.booking_segments
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

-- payments: real dollar amounts, treated as more sensitive than
-- scheduling — restricted to owner/org_admin/finance only (narrower than
-- bookings' role set), the same tighter-for-sensitive-operations pattern
-- as contacts_delete/projects_delete elsewhere in this schema. A default,
-- not confirmed business policy. No insert/update/delete policy for
-- `authenticated`: see header comment.
create policy payments_select on public.payments
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'finance']::public.membership_role[]
    )
  );

-- square_webhook_events: raw delivery log (payloads may carry more detail
-- than the modeled columns above) — owner/org_admin only, debugging-use
-- table, not a routine read surface. No insert/update/delete policy for
-- `authenticated`: only the service-role sync handler writes this table.
-- A row whose organization_id resolution failed (null) is invisible here
-- by design — see its column comment — and must be inspected via the
-- Supabase dashboard or service-role access, not the app.
create policy square_webhook_events_select on public.square_webhook_events
  for select using (
    organization_id is not null
    and public.has_org_role(organization_id, array['owner', 'org_admin']::public.membership_role[])
  );
