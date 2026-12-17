-- Decision #2 (docs/DECISIONS_NEEDED.md), closing a flagged gap: the
-- team management page (task #43) added an app-layer check hiding
-- suspend/role-change/remove actions when the target row is an owner
-- and the actor isn't (defense in depth, not a database-level fix) —
-- flagged there for the owner to decide whether memberships_update/
-- _delete should gain the same protection at the RLS layer. Hardening
-- it here: an org_admin could otherwise suspend, change the roles of,
-- or remove an existing owner's own membership row (only *granting* the
-- owner role was ever guarded, not acting on an existing one). Mirrors
-- the exact "not (role && array['owner']) or has_org_role_with_mfa(...,
-- ['owner'])" shape already used in memberships_insert/_update's own
-- `with check` for granting owner — now also applied to the *existing*
-- row being acted on.

drop policy memberships_update on public.memberships;
create policy memberships_update on public.memberships
  for update using (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
    and (
      not (role && array['owner']::public.membership_role[])
      or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[])
    )
  )
  with check (
    not (role && array['owner']::public.membership_role[])
    or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[])
  );

drop policy memberships_delete on public.memberships;
create policy memberships_delete on public.memberships
  for delete using (
    public.has_org_role_with_mfa(organization_id, array['owner', 'org_admin']::public.membership_role[])
    and (
      not (role && array['owner']::public.membership_role[])
      or public.has_org_role_with_mfa(organization_id, array['owner']::public.membership_role[])
    )
  );
