-- Decision #7 (docs/DECISIONS_NEEDED.md): Mix/Master QC sign-off.
-- The owner confirmed (2026-12-17) who has authority to mark a
-- Mixing/Mastering session "delivered/complete": owner/org_admin/
-- division_manager — the same role set as the Release Calendar's and
-- Task's own approval gates (RELEASE_APPROVE_ROLES/TASK_APPROVE_ROLES).
-- Revision limits remain explicitly undecided ("not decided yet") and
-- are deliberately NOT modeled here — no revision count, no cap,
-- nothing to enforce.
--
-- `bookings`/`booking_segments` are a read-only Square sync mirror (see
-- 20261221090000_square_sync.sql's header comment) — no `authenticated`
-- role may write them, so QC sign-off can't live on those rows directly.
-- This is a small, separate status table keyed 1:1 to the booking it
-- tracks, the same "DISCO-owned status over a read-only Square mirror"
-- shape as nothing else in this schema yet, but the narrowest table that
-- can hold "who delivered this session and when" without touching the
-- sync mirror at all.

create table public.mix_master_qc (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  -- Denormalized from the parent booking via trigger, same reason as
  -- booking_segments.organization_id: RLS can check it directly.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  delivered_at timestamptz,
  delivered_by uuid references auth.users (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.mix_master_qc (organization_id);

create or replace function public.set_mix_master_qc_org()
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

  new.updated_at = now();

  return new;
end;
$$;

create trigger mix_master_qc_set_org
  before insert on public.mix_master_qc
  for each row execute function public.set_mix_master_qc_org();

create or replace function public.touch_mix_master_qc_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  -- organization_id is set once at insert from the parent booking and
  -- never changes — re-derive it here too so a malicious/buggy update
  -- can't move a row to a different org by sending a different value.
  new.organization_id = old.organization_id;
  return new;
end;
$$;

create trigger mix_master_qc_touch_updated_at
  before update on public.mix_master_qc
  for each row execute function public.touch_mix_master_qc_updated_at();

-- Same SECURITY DEFINER + organization-existence-guard audit pattern as
-- audit_booking_change/audit_payment_change.
create or replace function public.audit_mix_master_qc_change()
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
      'mix_master_qc.' || lower(tg_op),
      'mix_master_qc',
      coalesce(new.booking_id, old.booking_id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger mix_master_qc_audit
  after insert or update or delete on public.mix_master_qc
  for each row execute function public.audit_mix_master_qc_change();

alter table public.mix_master_qc enable row level security;

-- Readable by the same internal-work role set as booking_segments, so
-- anyone who can see a Mix/Master session at all can see its delivery
-- status.
create policy mix_master_qc_select on public.mix_master_qc
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

-- Write (insert/update/delete) restricted to the QC-authority role set
-- the owner confirmed: owner/org_admin/division_manager.
create policy mix_master_qc_insert on public.mix_master_qc
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    )
  );

create policy mix_master_qc_update on public.mix_master_qc
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    )
  );

create policy mix_master_qc_delete on public.mix_master_qc
  for delete using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    )
  );
