-- Master Calendar / deadlines slice, part 2 (owner-directed, 2026-12-17):
-- the actual reminder/notification *delivery* engine, not a mock. The
-- owner's own instruction: "Do not build a notification interface that
-- only displays mock notifications. Implement and test the actual
-- reminder and notification delivery mechanisms."
--
-- No cron/scheduled-job infrastructure existed anywhere in this app
-- before this migration (confirmed by audit: no vercel.json, no
-- pg_cron installed — see docs/BUILD_PLAN.md). `pg_cron` was already
-- available on this Supabase project (list_extensions showed
-- default_version present, installed_version null) but not installed.
-- Chosen over Vercel Cron specifically to introduce zero new
-- infrastructure and zero new cost, per the owner's explicit licensing/
-- cost restriction — this project is on Vercel's Hobby plan (decision
-- #16), which constrains Vercel Cron frequency; pg_cron inside the
-- existing Supabase project has no such restriction and nothing new to
-- pay for.
--
-- Design:
-- - `scheduled_reminders`: one row per (entity, reminder type,
--   recipient), computed ahead of time by triggers whenever a task's or
--   release item's deadline/status/assignee changes, and delivered by a
--   `pg_cron` job that runs every 5 minutes. Delivery writes into the
--   *existing* `notifications` table (zero schema change there) so the
--   in-app notification UI that already exists needs no changes either.
-- - Recompute-on-write, not recompute-in-the-cron-job: every insert/
--   update of a task or release item deletes that entity's own
--   not-yet-delivered reminder rows and reinserts the correct set for
--   its *current* state. A task/item that becomes resolved (done/
--   cancelled/published) or loses its deadline/assignee/owner simply
--   gets no rows re-inserted — "stops unnecessary reminders" by
--   construction, not by a separate cleanup pass.
-- - `unique (entity_type, entity_id, reminder_type, recipient_id)` plus
--   only ever inserting with `on conflict do nothing` is what prevents
--   duplicate notifications: a reminder already delivered for a given
--   entity/type/recipient combination is never recreated by a later
--   recompute of the same combination (see docs/TESTING.md for the one
--   honestly-documented edge case this implies).
-- - Retry/monitoring: a delivery failure (e.g. the entity was deleted
--   between scheduling and firing) increments `attempt_count`, records
--   `last_error`, and is retried on the next cron tick; after 5 failed
--   attempts the row is `cancelled_at`-marked (given up, not deleted) so
--   it remains visible for monitoring instead of retrying forever.
-- - One default escalation path (not a configurable rules engine, per
--   this migration's own header note in 20261222100000): a task that is
--   still unresolved 3 days past its due date gets one additional
--   'escalated' reminder fanned out to every owner/org_admin in the
--   org, not just the assignee.
-- - Email delivery is explicitly NOT built here — no email-sending
--   integration exists anywhere in this codebase besides Supabase
--   Auth's own built-in auth emails (confirmed by audit). Flagged in
--   docs/DECISIONS_NEEDED.md, not invented by adding a paid provider
--   without approval. In-app notifications (already built, Phase 2
--   slice 3) are the full "existing integration" available today.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.scheduled_reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- Free text, matching notifications.type/entity_type's own precedent
  -- — 'task' | 'release_programme_item' today, extensible later with no
  -- migration.
  entity_type text not null,
  entity_id uuid not null,
  -- 'due_in_7d' | 'due_in_3d' | 'due_in_1d' | 'due_in_1h' | 'overdue' | 'escalated'
  reminder_type text not null,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  fire_at timestamptz not null,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  attempt_count int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  unique (entity_type, entity_id, reminder_type, recipient_id)
);

create index on public.scheduled_reminders (fire_at) where delivered_at is null and cancelled_at is null;
create index on public.scheduled_reminders (entity_type, entity_id);
create index on public.scheduled_reminders (organization_id);

alter table public.scheduled_reminders enable row level security;

-- A recipient can see their own pending/delivered reminders; managers
-- can see every reminder in their org for monitoring ("identify problems
-- before they affect releases, projects or business operations" needs a
-- wider view than just your own). No insert/update/delete policy for
-- `authenticated`/`anon` — rows are created and updated solely by the
-- SECURITY DEFINER functions below, same append-only-from-trusted-
-- functions shape as audit_log/notifications.
create policy scheduled_reminders_select on public.scheduled_reminders
  for select using (
    recipient_id = (select auth.uid())
    or public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager']::public.membership_role[]
    )
  );

-- ---------------------------------------------------------------------------
-- Recompute functions — called by triggers below, never by the client.
-- ---------------------------------------------------------------------------

create or replace function public.compute_task_reminders(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task record;
  v_fire_at timestamptz;
  v_days_before int;
begin
  delete from public.scheduled_reminders
  where entity_type = 'task' and entity_id = p_task_id and delivered_at is null;

  select id, organization_id, due_date, status, assignee_id
  into v_task
  from public.tasks
  where id = p_task_id;

  if v_task.id is null then
    return;
  end if;

  if v_task.status in ('done', 'cancelled') or v_task.due_date is null or v_task.assignee_id is null then
    return;
  end if;

  -- 7/3/1 days before, at a fixed 09:00 UTC — skip any offset already in
  -- the past relative to now (no point scheduling a reminder that can
  -- never fire).
  foreach v_days_before in array array[7, 3, 1]
  loop
    v_fire_at := (v_task.due_date - v_days_before)::timestamptz + time '09:00';
    if v_fire_at > now() then
      insert into public.scheduled_reminders (organization_id, entity_type, entity_id, reminder_type, recipient_id, fire_at)
      values (
        v_task.organization_id, 'task', v_task.id, 'due_in_' || v_days_before || 'd',
        v_task.assignee_id, v_fire_at
      )
      on conflict (entity_type, entity_id, reminder_type, recipient_id) do nothing;
    end if;
  end loop;

  -- Overdue: fires once, the day after due_date, even if the task was
  -- already overdue the moment this ran (greatest(...) with now() + 1
  -- minute ensures it always fires promptly rather than silently never
  -- scheduling because the "natural" time already passed).
  v_fire_at := greatest((v_task.due_date + 1)::timestamptz + time '09:00', now() + interval '1 minute');
  insert into public.scheduled_reminders (organization_id, entity_type, entity_id, reminder_type, recipient_id, fire_at)
  values (v_task.organization_id, 'task', v_task.id, 'overdue', v_task.assignee_id, v_fire_at)
  on conflict (entity_type, entity_id, reminder_type, recipient_id) do nothing;

  -- Escalation (single default path, not a rules engine): 3 days past
  -- due, if still unresolved, every owner/org_admin in the org gets
  -- notified too, not just the assignee.
  v_fire_at := greatest((v_task.due_date + 3)::timestamptz + time '09:00', now() + interval '1 minute');
  insert into public.scheduled_reminders (organization_id, entity_type, entity_id, reminder_type, recipient_id, fire_at)
  select v_task.organization_id, 'task', v_task.id, 'escalated', m.user_id, v_fire_at
  from public.memberships m
  where m.organization_id = v_task.organization_id
    and m.status = 'active'
    and m.role && array['owner', 'org_admin']::public.membership_role[]
  on conflict (entity_type, entity_id, reminder_type, recipient_id) do nothing;
end;
$$;

create or replace function public.compute_release_item_reminders(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_fire_at timestamptz;
  v_offset interval;
  v_label text;
begin
  delete from public.scheduled_reminders
  where entity_type = 'release_programme_item' and entity_id = p_item_id and delivered_at is null;

  select id, organization_id, planned_at, status, owner_user_id
  into v_item
  from public.release_programme_items
  where id = p_item_id;

  if v_item.id is null then
    return;
  end if;

  if v_item.status in ('published', 'cancelled') or v_item.planned_at is null or v_item.owner_user_id is null then
    return;
  end if;

  foreach v_offset in array array['7 days'::interval, '3 days'::interval, '1 day'::interval, '1 hour'::interval]
  loop
    v_fire_at := v_item.planned_at - v_offset;
    v_label := case v_offset
      when '7 days'::interval then 'due_in_7d'
      when '3 days'::interval then 'due_in_3d'
      when '1 day'::interval then 'due_in_1d'
      else 'due_in_1h'
    end;
    if v_fire_at > now() then
      insert into public.scheduled_reminders (organization_id, entity_type, entity_id, reminder_type, recipient_id, fire_at)
      values (v_item.organization_id, 'release_programme_item', v_item.id, v_label, v_item.owner_user_id, v_fire_at)
      on conflict (entity_type, entity_id, reminder_type, recipient_id) do nothing;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers: recompute on write, clean up on delete.
-- ---------------------------------------------------------------------------

create or replace function public.tasks_recompute_reminders_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.compute_task_reminders(new.id);
  return new;
end;
$$;

create trigger tasks_recompute_reminders
  after insert or update of due_date, assignee_id, status on public.tasks
  for each row execute function public.tasks_recompute_reminders_trigger();

create or replace function public.tasks_cleanup_reminders_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.scheduled_reminders where entity_type = 'task' and entity_id = old.id;
  return old;
end;
$$;

create trigger tasks_cleanup_reminders
  after delete on public.tasks
  for each row execute function public.tasks_cleanup_reminders_trigger();

create or replace function public.release_items_recompute_reminders_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.compute_release_item_reminders(new.id);
  return new;
end;
$$;

create trigger release_items_recompute_reminders
  after insert or update of planned_at, status, owner_user_id on public.release_programme_items
  for each row execute function public.release_items_recompute_reminders_trigger();

create or replace function public.release_items_cleanup_reminders_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.scheduled_reminders where entity_type = 'release_programme_item' and entity_id = old.id;
  return old;
end;
$$;

create trigger release_items_cleanup_reminders
  after delete on public.release_programme_items
  for each row execute function public.release_items_cleanup_reminders_trigger();

-- ---------------------------------------------------------------------------
-- Delivery: reads due reminders, writes into the existing notifications
-- table, tracks attempts/errors. Per-row exception handling (an implicit
-- savepoint per loop iteration) so one bad row can't block the rest of
-- the batch.
-- ---------------------------------------------------------------------------

create or replace function public.deliver_due_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_title text;
  v_body text;
begin
  for r in
    select * from public.scheduled_reminders
    where fire_at <= now() and delivered_at is null and cancelled_at is null
    order by fire_at
    limit 500
  loop
    begin
      v_title := null;
      if r.entity_type = 'task' then
        select title into v_title from public.tasks where id = r.entity_id;
      elsif r.entity_type = 'release_programme_item' then
        select title into v_title from public.release_programme_items where id = r.entity_id;
      end if;

      if v_title is null then
        raise exception 'entity % % no longer exists', r.entity_type, r.entity_id;
      end if;

      v_body := case r.reminder_type
        when 'overdue' then '"' || v_title || '" is overdue'
        when 'escalated' then '"' || v_title || '" is overdue and unresolved — escalated'
        else '"' || v_title || '" is due soon (' || replace(r.reminder_type, 'due_in_', '') || ' remaining)'
      end;

      insert into public.notifications (organization_id, recipient_id, actor_id, type, entity_type, entity_id, body)
      values (r.organization_id, r.recipient_id, null, 'reminder_' || r.reminder_type, r.entity_type, r.entity_id, v_body);

      update public.scheduled_reminders
      set delivered_at = now(), attempt_count = attempt_count + 1
      where id = r.id;
    exception when others then
      update public.scheduled_reminders
      set
        attempt_count = attempt_count + 1,
        last_error = sqlerrm,
        cancelled_at = case when attempt_count + 1 >= 5 then now() else cancelled_at end
      where id = r.id;
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- pg_cron: deliver due reminders every 5 minutes. Idempotent — safe to
-- re-run this migration (e.g. on a branch rebase).
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'deliver-scheduled-reminders') then
    perform cron.unschedule('deliver-scheduled-reminders');
  end if;
  perform cron.schedule('deliver-scheduled-reminders', '*/5 * * * *', 'select public.deliver_due_reminders();');
end;
$$;

-- ---------------------------------------------------------------------------
-- Unlike every other SECURITY DEFINER function in this schema (audit_*,
-- notify_*), these three are NOT trigger-shaped — they take plain
-- arguments or none and return void, so PostgREST exposes them as
-- directly callable RPCs to anon/authenticated by Postgres's own
-- default grant (confirmed by get_advisors; every trigger function
-- above shows the same "anon/authenticated can execute" finding too,
-- but is inert there since a trigger function errors outside trigger
-- context — these three are not). Direct client invocation would let
-- any caller recompute reminders for an arbitrary task/item id across
-- any organization (SECURITY DEFINER bypasses RLS) or force immediate
-- delivery of every currently-due reminder ahead of the cron schedule.
-- Revoking EXECUTE closes that off; triggers and pg_cron are unaffected
-- — trigger invocation and the cron job's own role don't go through
-- this grant at all.
-- Must revoke from PUBLIC, not just anon/authenticated: Postgres grants
-- EXECUTE to PUBLIC by default on function creation, and every role is
-- implicitly a member of PUBLIC for grant purposes, so revoking only
-- from the two named roles leaves the PUBLIC grant in effect and does
-- nothing (confirmed live: a revoke from anon/authenticated alone still
-- let an authenticated session call deliver_due_reminders() directly;
-- revoking from PUBLIC actually blocks it with 42501).
revoke execute on function public.compute_task_reminders(uuid) from public;
revoke execute on function public.compute_release_item_reminders(uuid) from public;
revoke execute on function public.deliver_due_reminders() from public;

-- ---------------------------------------------------------------------------
-- Backfill: compute reminders for every task/release item that already
-- existed before this migration.
-- ---------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in select id from public.tasks loop
    perform public.compute_task_reminders(r.id);
  end loop;
  for r in select id from public.release_programme_items loop
    perform public.compute_release_item_reminders(r.id);
  end loop;
end;
$$;
