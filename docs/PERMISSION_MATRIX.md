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

**Owner-protection hardening (decision #2, 2026-12-17,
`supabase/migrations/20261223100000_membership_owner_protection.sql`)**:
the guard above only ever covered *granting* the `owner` role. An
org_admin could still suspend, change the roles of, or remove an
**existing owner's own** membership row — only the team page's app-layer
check (decision #2) hid those actions in the UI, nothing stopped them at
the database layer. `memberships_update`'s `USING` clause and
`memberships_delete`'s `USING` clause now both also require the actor to
hold `owner` whenever the row being acted on already has `owner` in its
role array — symmetric with the existing `WITH CHECK` guard for granting
it. An org_admin can still freely update/remove any non-owner membership;
only another owner can touch an existing owner's. Live-RLS-verified
(update case: org_admin blocked against an owner target, allowed against
a non-owner target, both with a simulated `aal2` claim) — see
`docs/TESTING.md` for the one caveat (the delete case wasn't separately
live-exercised this session).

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

This split was a default, now owner-confirmed (2026-12-17) — see decision
#21 in `docs/DECISIONS_NEEDED.md`.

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
A default, now owner-confirmed (2026-12-17) — see decision #22 in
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

A default, now owner-confirmed (2026-12-17) — see decision #23 in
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
now owner-confirmed (2026-12-17) — see decision #24 in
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

**Creator Membership detection (decision #3, 2026-12-17)**: no new table
or RLS — `/dashboard/members` reuses the existing `payments_select`
policy above (`owner`/`org_admin`/`finance`), just adding a second
price-based filter ($250/month) alongside the existing $200 Unlimited
Membership one over the same read-only `payments` data.

**Crash Test duplicate-booking detection (decision #4, 2026-12-17)**: no
new table or RLS. `supabase/migrations/20261224090000_crash_test_duplicate_detection.sql`
adds a `SECURITY DEFINER` trigger on `booking_segments` insert, mirroring
`notify_task_assignment`/`notify_comment_created`'s own pattern — when a
second Crash-Test-classified booking syncs in for a contact who already
has one, it inserts a `notifications` row (type
`crash_test.duplicate_detected`) for every `owner`/`org_admin`/
`division_manager` membership in the org. Recipients then read it under
the existing `notifications_select` policy (`recipient_id = auth.uid()`)
— no one gets broader read access than they already had. This is
detection/alerting only: Square remains the system of record for bookings
(decision #13) and this app cannot reject or cancel a Square booking, so
the duplicate booking still exists after the notification fires.

## Mix/Master QC sign-off (decision #7, 2026-12-17)

Since `supabase/migrations/20261223090000_mix_master_qc.sql` — a small,
separate status table (`mix_master_qc`, keyed 1:1 to the `bookings` row
it tracks via `booking_id`), since `bookings`/`booking_segments` above
can't be written by any `authenticated` role.

| Role | Read delivery status | Mark / clear delivered (insert/update/delete) |
| --- | --- | --- |
| `owner`, `org_admin`, `division_manager` | Yes | Yes |
| `staff`, `finance`, `contractor` | Yes | No |
| `client`, `artist` | No access | No access |

Read access matches `booking_segments_select` exactly (anyone who can see
a Mix/Master session can see whether it's delivered). Write access is
narrower — owner/org_admin/division_manager only, owner-confirmed
(decision #7) as the QC/final-approval authority, the same role set as
`RELEASE_APPROVE_ROLES`/`TASK_APPROVE_ROLES` elsewhere in this app. A
`BEFORE INSERT` trigger derives `organization_id` from the booking server-
side (never trusts the client's value); a `BEFORE UPDATE` trigger re-pins
it on every update so it can't be moved to a different org. Revision
limits remain **"not decided yet"** (owner, 2026-12-17) and are
deliberately not modeled — no count, no cap, nothing enforced.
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

## Calendar (Phase 2 slice 3, part 3; tabs added decision #32)

`/dashboard/calendar` reads `tasks.due_date` through the existing
`tasks_select` RLS policy (every role except `client`/`artist` — see
"Projects + tasks" above), so a `client` or `artist` sees an empty
calendar, same as the projects/tasks list pages. The **view tabs**
added in decision #32 add no new table or policy either — each tab is
a different filter over a source that already has its own RLS, and the
tab itself is only offered in the nav when the caller's role can
actually read that source:

| Tab | Source | Who sees it |
| --- | --- | --- |
| Master | Everything below, merged | Everyone with calendar access |
| Projects & Deadlines | `tasks` | Every role except `client`/`artist` |
| My Tasks | `tasks` filtered to `assignee_id = auth.uid()` | Same as above |
| Release & Programme | `release_programme_items`, `item_type` not radio/live | `canReadWriteReleases` roles, flag on |
| Radio | `release_programme_items` filtered `item_type = 'radio_programming'` | Same as Release & Programme |
| Live Events | `release_programme_items` filtered `item_type = 'live_event'` | Same as Release & Programme |
| Studio Sessions | `bookings` (read-only Square mirror) | `canReadWriteContacts` roles (same gate as `/dashboard/bookings`) |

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

## Deadlines, milestones, dependencies & approval (decision #32)

Additive columns on `projects`/`tasks` (`priority`, `progress`,
`is_milestone`, `start_date`/`target_completion_date`,
`approval_required`/`approved_by`/`approved_at`, `blocked_reason`) plus a
new `task_dependencies` table — no change to the read/write/delete role
split documented under "Projects / tasks" above, since these are just
more fields and one more table on the same two entities.

| Rule | Enforcement |
| --- | --- |
| `task_dependencies` read/write | Same role split as `tasks` (every role except `client`/`artist`); a trigger rejects a `depends_on_task_id` in a different organization than `task_id` |
| Moving an `approval_required` task to `done` | New, narrower permission `TASK_APPROVE_ROLES` (`owner`/`org_admin`/`division_manager` — same set as `RELEASE_APPROVE_ROLES`), enforced by a `BEFORE UPDATE` trigger (`enforce_task_approval`), not only hidden in the UI |
| Moving a project to `completed` while any task is unresolved | Blocked by a `BEFORE UPDATE` trigger (`enforce_project_completion_requires_tasks_resolved`) for every role — not role-gated, just date-independent: a project's end date passing never auto-completes it or bypasses this check |
| "Blocked" status shown in the UI | Computed in application code only (`blocked_reason is not null OR any dependency isn't done/cancelled`) — never stored, so it can't drift out of sync with the dependency graph |

## Reminder/notification delivery engine (decision #32)

New `scheduled_reminders` table, computed by triggers on `tasks`/
`release_programme_items` and delivered into the existing
`notifications` table by a `pg_cron` job every 5 minutes — no app-facing
write path at all.

| Role | `scheduled_reminders` |
| --- | --- |
| The reminder's own `recipient_id` | Read only |
| `owner`, `org_admin`, `division_manager` | Read every reminder in their organization (oversight) |
| Everyone else | No access |

No role, including `owner`, can insert/update/delete this table through
the API — rows are written only by the `SECURITY DEFINER` compute/deliver
functions, and `EXECUTE` on those functions is revoked from `PUBLIC`
(not just `anon`/`authenticated` — Postgres grants `EXECUTE` to `PUBLIC`
by default and every role is implicitly a member of it, so revoking only
from the named roles would have left them callable anyway; this was
found and fixed live, see `docs/TESTING.md`), so they can't be invoked
directly over PostgREST either — only `pg_cron`'s own job-owner role and
the `postgres`/service-role admin bypass this, by design.

## Accountability dashboard (decision #32)

`/dashboard/accountability` adds no new table or policy — it's a
different lens on `tasks`/`projects`/`release_programme_items`, each
still governed by its own existing RLS above.

| Section | Who sees it |
| --- | --- |
| My tasks | Anyone with task read access (every role except `client`/`artist`) — scoped to their own `assignee_id` |
| Overdue tasks / upcoming deadlines / delayed projects / pending approvals (org-wide) | `TASK_APPROVE_ROLES` only (`owner`/`org_admin`/`division_manager`) |
| Quick actions (reassign / update deadline / record delay reason) | Same `TASK_APPROVE_ROLES` gate at the action layer — not a new DB-level restriction, since any role with task write access could already make the same edits one at a time from the task detail page; this page just offers a faster path for managers specifically |

## Open for later phases

- Fine-grained scoping once division-specific tables exist (e.g. a
  `division_manager` should probably see only their division's records,
  not the whole organization — not yet meaningful with no division tables).
- A `client` portal sharing model (Section 25 of the build guide) — explicit
  per-record grants, not just an organization-wide role.
- Whether `finance` needs a sub-role split (view vs. approve vs. refund).
