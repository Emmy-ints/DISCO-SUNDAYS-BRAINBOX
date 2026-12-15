-- Lock down who can call the foundation's security-definer functions
-- directly via PostgREST RPC. Trigger-only functions should never be
-- callable as RPC at all; the auth-scoped helpers should be callable by
-- both anon and authenticated (they only ever report facts about the
-- *caller's own* membership, so a null auth.uid() for anon just resolves
-- to false — granting this avoids a PostgREST 500 in place of an empty
-- RLS-filtered result set) but never by the general public role.

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.audit_membership_change() from public, anon, authenticated;

revoke execute on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;

revoke execute on function public.is_org_member(uuid) from public;
grant execute on function public.is_org_member(uuid) to anon, authenticated;

revoke execute on function public.has_org_role(uuid, public.membership_role[]) from public;
grant execute on function public.has_org_role(uuid, public.membership_role[]) to anon, authenticated;
