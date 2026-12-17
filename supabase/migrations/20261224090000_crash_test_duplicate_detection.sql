-- Phase 3 continuation (2026-12-17): Crash Test duplicate-booking detection.
--
-- Decision #4 in docs/DECISIONS_NEEDED.md already confirms the business
-- rule: Crash Test is meant to be booked once per artist, ever. A read-only
-- history view already exists on the contact page (src/lib/square/crash-
-- test.ts's isCrashTestServiceName(), matched case-insensitive against
-- booking_segments.service_variation_name). What's never existed is any
-- mechanism that surfaces a *second* Crash Test booking for the same
-- contact to staff — until now the rule was confirmed but entirely
-- unenforced and unmonitored.
--
-- This migration adds detection + notification only, not blocking:
-- Square is the system of record for bookings (decision #13) and this app
-- cannot reject or cancel a Square booking — bookings only flow in one way,
-- via the webhook receiver's service-role client, which bypasses RLS
-- entirely (see 20261221090000_square_sync.sql's header comment). There is
-- no architectural way to stop the booking from existing in this schema.
-- What IS possible, and is built here, is: the moment a second Crash-Test-
-- classified booking syncs in for a contact who already has one, notify
-- the organization's owner/org_admin/division_manager via the existing
-- notifications table (20261219090000_notifications.sql) so a human can
-- follow up with the artist/front desk — reusing existing infrastructure,
-- zero new tables, zero new paid infrastructure.
--
-- Matching logic is mirrored, not imported (SQL can't call a TS function):
-- kept in lockstep with src/lib/square/crash-test.ts's
-- `/crash test/i.test(name)` — a case-insensitive substring match against
-- service_variation_name. If that file's regex ever changes, this trigger
-- must be updated to match (there is no single source of truth across the
-- TS/SQL boundary here; same limitation as every other passthrough-text
-- match in this schema per the Square sync migration's own header comment).
--
-- Dedup design: booking_segments rows are deleted and recreated on every
-- resync of a booking (src/lib/square/sync.ts replaces a booking's
-- segments wholesale on each webhook delivery), so this trigger would
-- otherwise re-fire and spam a fresh notification every time the SAME
-- real-world booking resyncs. To prevent that, the notification's
-- entity_type/entity_id identify the *booking* (not the contact), and the
-- trigger skips entirely if a 'crash_test.duplicate_detected' notification
-- already exists for that exact booking_id in this organization — so each
-- distinguishable duplicate booking is flagged exactly once, however many
-- times it resyncs.

create or replace function public.notify_duplicate_crash_test_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_contact_id uuid;
  v_organization_id uuid;
  v_prior_count integer;
  v_recipient record;
begin
  -- Mirrors src/lib/square/crash-test.ts's isCrashTestServiceName() —
  -- keep these in lockstep (see header comment).
  if new.service_variation_name is null or new.service_variation_name !~* 'crash test' then
    return new;
  end if;

  select b.contact_id, b.organization_id into v_contact_id, v_organization_id
  from public.bookings b
  where b.id = new.booking_id;

  -- No contact resolved yet for this booking (out-of-order webhook, see
  -- square_sync.sql's own header comment) — nothing to compare against.
  if v_contact_id is null then
    return new;
  end if;

  -- Already flagged this exact booking (a resync re-inserting the same
  -- segment rows) — do not notify again.
  if exists (
    select 1 from public.notifications n
    where n.organization_id = v_organization_id
      and n.type = 'crash_test.duplicate_detected'
      and n.entity_type = 'booking'
      and n.entity_id = new.booking_id
  ) then
    return new;
  end if;

  select count(distinct b2.id) into v_prior_count
  from public.bookings b2
  join public.booking_segments bs2 on bs2.booking_id = b2.id
  where b2.contact_id = v_contact_id
    and b2.id <> new.booking_id
    and bs2.service_variation_name ~* 'crash test';

  if v_prior_count > 0 then
    for v_recipient in
      select m.user_id
      from public.memberships m
      where m.organization_id = v_organization_id
        and m.status = 'active'
        and m.role && array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    loop
      insert into public.notifications (organization_id, recipient_id, type, entity_type, entity_id, body)
      values (
        v_organization_id,
        v_recipient.user_id,
        'crash_test.duplicate_detected',
        'booking',
        new.booking_id,
        'A second Crash Test booking was synced for this contact — Crash Test is meant to be booked once per artist, ever.'
      );
    end loop;
  end if;

  return new;
end;
$$;

create trigger booking_segments_notify_duplicate_crash_test
  after insert on public.booking_segments
  for each row execute function public.notify_duplicate_crash_test_booking();
