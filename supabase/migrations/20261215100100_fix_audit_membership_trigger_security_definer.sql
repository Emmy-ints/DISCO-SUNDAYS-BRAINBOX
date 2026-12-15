-- Real bug, found while RLS-testing MFA's aal2-success path for
-- memberships_insert — the first time a real (non-denied) membership
-- insert was ever actually attempted end-to-end. audit_membership_change()
-- had no SECURITY DEFINER, despite its own comment claiming otherwise, so
-- it ran as the invoking role. Its insert into the append-only audit_log
-- table was then blocked by audit_log's own RLS (which has no insert
-- policy for anyone — by design, see the foundation migration), making
-- every real membership insert/update/delete fail outright. Phase 1 only
-- RLS-tested the *denial* case for memberships_insert, never a real
-- successful one, so this was never caught until now.
--
-- This also restores the cascade-delete guard from
-- fix_audit_trigger_on_cascade_delete.sql, which an earlier, since-replaced
-- version of this same fix accidentally dropped by being written from the
-- original foundation.sql body instead of the already-patched one. Both
-- fixes have to apply together: SECURITY DEFINER so the audit insert isn't
-- blocked by the caller's RLS, and the existence guard so that insert
-- doesn't itself fail when the parent organization is disappearing in the
-- same statement (cascade delete).
create or replace function public.audit_membership_change()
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
      'membership.' || lower(tg_op),
      'membership',
      coalesce(new.id, old.id),
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;
  return coalesce(new, old);
end;
$$;
