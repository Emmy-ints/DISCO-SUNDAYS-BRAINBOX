-- Bugfix, found by RLS verification testing (see docs/TESTING.md): deleting
-- an organization cascades to its memberships, and the membership audit
-- trigger then tried to insert an audit_log row referencing the
-- organization that is disappearing in the very same statement, which
-- violates audit_log's own FK to organizations and made organization
-- deletion fail outright. A membership row removed only because its parent
-- organization is being deleted no longer needs its own audit entry — the
-- organization deletion is the meaningful event. A direct membership
-- delete/update, where the organization is untouched, still logs normally.

create or replace function public.audit_membership_change()
returns trigger
language plpgsql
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
