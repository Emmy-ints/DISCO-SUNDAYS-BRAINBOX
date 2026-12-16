-- Phase 2 slice 4 (decision #2): add contractor and artist to the
-- membership_role enum. Split into its own migration because Postgres
-- cannot use a newly added enum value in the same transaction that adds
-- it — the follow-up migration (multi_role_memberships) depends on this
-- one having already committed.
alter type public.membership_role add value 'contractor';
alter type public.membership_role add value 'artist';
