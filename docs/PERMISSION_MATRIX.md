# Permission matrix

This is the build guide's baseline role set (Section 6), as implemented by
the Phase 1 foundation migration, plus `contractor` and `artist` added per
decision #2 in `docs/DECISIONS_NEEDED.md`. It is a **starting default, not
confirmed business policy** — the business may rename, split, or add roles
per division as real workflows are specified. Any change here must be
mirrored in `supabase/migrations/` and re-verified per `docs/TESTING.md`.

| Role                | Implemented today                                                                 |
| -------------------- | ----------------------------------------------------------------------------------- |
| `owner`                | Full access to their organization(s): can rename/delete the org, manage all memberships including granting `owner`, toggle divisions. |
| `org_admin`             | Can manage memberships and divisions, **except** cannot grant or already-hold the `owner` role (prevents an admin self-escalating to owner). Cannot delete the organization. |
| `division_manager`      | Can read their organization's data (members, divisions). No division-specific tables exist yet to scope further. |
| `staff`                 | Can read their organization's data. Cannot manage memberships or divisions.        |
| `finance`               | Same as `staff` for most tables; additionally the only non-admin role that can read `payments` (Square sync) — see "Square sync" below.    |
| `contractor`            | Default: same internal-work access as `staff` (contacts/projects/tasks/comments read-write). Not confirmed business policy — see decision #2. |
| `client`                | Same as `staff` today — no client-portal sharing model exists yet; a client should **not** be given this role in a real organization until that model is built. |
| `artist`                | Default: same (no internal-work) access as `client`. Not confirmed business policy — see decision #2. |
| (signed out / `anon`)   | No access to any organization data. Can sign up, sign in, request a password reset. |

## Multi-role memberships

Since `supabase/migrations/20261220090100_multi_role_memberships.sql`, a
membership's `role` column is a **non-empty array** of roles
(`membership_role[]`, `memberships_role_non_empty` check constraint), not a
single value — one person can hold more than one role in the same
organization at once (e.g. `{staff, artist}`). `has_org_role` and
`has_org_role_with_mfa` grant access on **array overlap**
(`m.role && p_roles`): any one qualifying role in the set is enough, so a
`{staff, artist}` member gets `staff`'s internal-work access even though
`artist` alone would not grant it. The `memberships_insert`/
`memberships_update` policies block a non-`owner` from granting (or
changing a membership to) any role set that *contains* `owner`, regardless
of array order or what other roles are also in the set. Live-RLS-verified
with throwaway fixtures covering every role above plus a multi-role case —
see `docs/TESTING.md`.

## What every role shares

- A user always sees and edits their **own** profile, and sees the profiles
  of people who share at least one active organization with them.
- A user always sees their **own** membership rows, even in an organization
  where they otherwise have no read access to anything else (so they always
  know what they belong to).
- `audit_log` is append-only: no role, including `owner`, can update or
  delete an entry through the API. Only `owner`/`org_admin` can read it.

## CRM contacts (Phase 2 slice 1)

Since `supabase/migrations/20261216090000_crm_contacts.sql`:

| Role | Contacts / contact methods |
| --- | --- |
| `owner`, `org_admin` | Read, create, edit, **delete** |
| `division_manager`, `staff`, `finance`, `contractor` | Read, create, edit — **cannot delete** |
| `client`, `artist` | No access — CRM data is treated as internal until a client-portal sharing model exists (see "Open for later phases" below) |

This split is a default, not confirmed business policy — see decision #21
in `docs/DECISIONS_NEEDED.md`.

## Projects / tasks (Phase 2 slice 2)

Since `supabase/migrations/20261217090000_projects_tasks.sql`, the exact
same split as CRM contacts above:

| Role | Projects / tasks |
| --- | --- |
| `owner`, `org_admin` | Read, create, edit, **delete** |
| `division_manager`, `staff`, `finance`, `contractor` | Read, create, edit — **cannot delete** |
| `client`, `artist` | No access |

A task always belongs to a project; visibility is org-wide (no
per-project membership/collaborator list yet — same model as contacts).
A default, not confirmed business policy — see decision #22 in
`docs/DECISIONS_NEEDED.md`.

## Comments (Phase 2 slice 3, part 1)

Since `supabase/migrations/20261218090000_comments.sql`. One shared table
for comments on contacts, projects and tasks; read/create role split
matches the commented-on entity (same split as above), but edit/delete
have their own, stricter rule:

| Role | Read / create a comment | Edit a comment | Delete a comment |
| --- | --- | --- | --- |
| `owner`, `org_admin`, `division_manager`, `staff`, `finance`, `contractor` | Yes | Only their own | Their own, **or** `owner`/`org_admin` can delete anyone's (moderation) |
| `client`, `artist` | No access | — | — |

A default, not confirmed business policy — see decision #23 in
`docs/DECISIONS_NEEDED.md`.

## Notifications (Phase 2 slice 3, part 2)

Since `supabase/migrations/20261219090000_notifications.sql`. Not
role-based at all — purely recipient-scoped:

| Who | Read / mark read / delete a notification |
| --- | --- |
| The notification's own `recipient_id` | Yes |
| Anyone else, any role | No access |

Rows are created only by `SECURITY DEFINER` triggers (task assignment,
new comment on something you created) — no role, including `owner`, can
insert one directly. Which events trigger a notification is a default,
not confirmed business policy — see decision #24 in
`docs/DECISIONS_NEEDED.md`.

## Square sync (decision #26)

Since `supabase/migrations/20261221090000_square_sync.sql`. These tables
are a read-only mirror of Square data (customers linked via
`contacts.square_customer_id`, plus `square_locations`, `bookings`,
`booking_segments`, `payments`, and the raw `square_webhook_events` log)
— Square itself remains the system of record. **No role can insert,
update, or delete any of these tables through the API, including
`owner`** — only the webhook receiver's service-role client can write
them, so what the app shows is always exactly what the last-processed
Square webhook said.

| Role | `square_locations` / `bookings` / `booking_segments` | `payments` | `square_webhook_events` |
| --- | --- | --- | --- |
| `owner`, `org_admin` | Read | Read | Read |
| `division_manager`, `staff`, `contractor` | Read | No access | No access |
| `finance` | Read | Read | No access |
| `client`, `artist` | No access | No access | No access |

`payments` is scoped narrower than scheduling data (`owner`/`org_admin`/
`finance` only, excluding `division_manager`/`staff`/`contractor`) because
it carries real dollar amounts — the same tighter-for-sensitive-data
pattern as `contacts_delete`/`projects_delete` elsewhere in this matrix.
`square_webhook_events` (the raw delivery log, which can carry more
payload detail than the modeled columns) is `owner`/`org_admin` only, as
a debugging surface rather than a routine read. All of this is a
default, not confirmed business policy — see decision #26 in
`docs/DECISIONS_NEEDED.md`. Live-RLS-verified with throwaway fixtures —
see `docs/TESTING.md`.

The membership entitlement dashboard (`/dashboard/members`, decision
#30) is a derived view over `payments` (whether a contact's recent
payment history looks like an active Unlimited Member) and `bookings`/
`booking_segments` (today's usage) - no new table or RLS policy, just a
UI gate (`canReadPayments`) that mirrors `payments_select` exactly
(`owner`/`org_admin`/`finance`), narrower than the contacts/projects
read-write set above, since it surfaces payment amounts.

## Enforcement

Every rule above is a Postgres **Row Level Security** policy on the
underlying table (`supabase/migrations/20261215090000_foundation.sql`), not
an application-layer check — a direct REST or RPC call is bound by the same
rules as the app UI. See `docs/TESTING.md` for how each rule is verified.

### MFA step-up

Since `supabase/migrations/20261215100000_mfa.sql`, the mutations above
that are gated to `owner`/`org_admin` (organization rename/delete,
membership insert/update/delete, division toggle) additionally require the
session to be at AAL2 (a completed MFA challenge) **when the caller's role
is in that organization's `mfa_required_roles`** — `{owner, org_admin}` by
default, configurable per organization from Account Security. Reads and
sign-in are never gated by this. See `docs/MFA.md` for the full design and
why this default was chosen.

## Calendar (Phase 2 slice 3, part 3)

No new table or policy. `/dashboard/calendar` reads `tasks.due_date`
through the existing `tasks_select` RLS policy (every role except
`client`/`artist` — see "Projects + tasks" above), so a `client` or
`artist` sees an empty calendar, same as the projects/tasks list pages.

## Release & Programme Calendar (decision #31)

New table `release_programme_items`, behind `FEATURE_RELEASE_PROGRAMME_CALENDAR`.
`owner`/`org_admin`/`division_manager`/`staff`/`finance`/`contractor` can
read and write (`RELEASE_READ_WRITE_ROLES`, same set as "Projects / tasks"
above); only `owner`/`org_admin` can delete; `client`/`artist` have no
access at all, same as every other internal-work table. A new, narrower
permission not shared by any other feature — `RELEASE_APPROVE_ROLES`
(`owner`/`org_admin`/`division_manager`) — governs moving status out of
`awaiting_approval`, enforced by a `BEFORE UPDATE` trigger
(`enforce_release_item_approval`) at the database layer, not only hidden
in the UI: a `staff`/`finance`/`contractor` update that tries this
transition is rejected outright. A second trigger
(`validate_release_item_links`) rejects linking `related_project_id`/
`related_contact_id` to a record in a different organization, defense in
depth on top of each table's own RLS. The main calendar
(`/dashboard/calendar`) reads this table too, flag-gated, through the same
RLS — no separate policy for the calendar integration itself. See
`docs/DECISIONS_NEEDED.md` decision #31 and `docs/TESTING.md` for the live
RLS verification (role-based insert/select/delete denial, cross-tenant
isolation, approval-trigger denial/allowal, cross-org link-validation
denial, notification fan-out to the correct approver set).

## Open for later phases

- Fine-grained scoping once division-specific tables exist (e.g. a
  `division_manager` should probably see only their division's records,
  not the whole organization — not yet meaningful with no division tables).
- A `client` portal sharing model (Section 25 of the build guide) — explicit
  per-record grants, not just an organization-wide role.
- Whether `finance` needs a sub-role split (view vs. approve vs. refund).
