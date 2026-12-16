-- Phase 2 slice 4 (decision #2): contractor gets the same internal-work
-- access as staff by default (artist gets none by default, same as
-- client, until the business says otherwise) — see
-- docs/DECISIONS_NEEDED.md #2. Re-point every policy that hardcodes the
-- "every role except client" role array at a version that also includes
-- contractor. has_org_role()/has_org_role_with_mfa() themselves needed no
-- change (20261220090100_multi_role_memberships.sql) since they already
-- do array overlap against whatever list a caller passes in — this
-- migration only updates the lists themselves.

drop policy contacts_select on public.contacts;
create policy contacts_select on public.contacts
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy contacts_insert on public.contacts;
create policy contacts_insert on public.contacts
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy contacts_update on public.contacts;
create policy contacts_update on public.contacts
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy contact_methods_select on public.contact_methods;
create policy contact_methods_select on public.contact_methods
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy contact_methods_insert on public.contact_methods;
create policy contact_methods_insert on public.contact_methods
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy contact_methods_update on public.contact_methods;
create policy contact_methods_update on public.contact_methods
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy projects_select on public.projects;
create policy projects_select on public.projects
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy projects_insert on public.projects;
create policy projects_insert on public.projects
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy projects_update on public.projects;
create policy projects_update on public.projects
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy tasks_select on public.tasks;
create policy tasks_select on public.tasks
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy tasks_update on public.tasks;
create policy tasks_update on public.tasks
  for update using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy comments_select on public.comments;
create policy comments_select on public.comments
  for select using (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
  );

drop policy comments_insert on public.comments;
create policy comments_insert on public.comments
  for insert with check (
    public.has_org_role(
      organization_id,
      array['owner', 'org_admin', 'division_manager', 'staff', 'finance', 'contractor']::public.membership_role[]
    )
    and author_id = (select auth.uid())
  );
