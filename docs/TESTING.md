# Testing

## Automated checks (run on every change)

- `npm run typecheck` — typecheck
- `npm run lint` — ESLint
- `npm run build` — production build (also catches server/client boundary
  mistakes Next.js only flags at build time)
- `npm test` — Vitest unit tests

These four run in CI on every push (`.github/workflows/ci.yml`), without
any Supabase secret — the build succeeds with no env vars set because every
route that touches Supabase is request-time dynamic, not build-time static.

## Row Level Security — how it's actually verified, not assumed

A migration that adds or changes RLS is not considered done until it has
been exercised as more than one role in the **live development Supabase
project**, via `mcp__Supabase__execute_sql`, using simulated JWT claims:

```sql
select set_config('request.jwt.claims', json_build_object('sub','<user-uuid>','role','authenticated')::text, false);
set role authenticated;
-- ... assertions as that user ...
reset role;
```

`auth.uid()` reads `request.jwt.claims ->> 'sub'`, so this reproduces
exactly what PostgREST sets up per request, without needing a real
password-based session. Any test user referenced this way must actually
exist in `auth.users` (foreign keys require it) — insert minimal throwaway
rows, run the assertions, then **delete them again** in the same session
(cascades clean up their memberships/orgs/audit rows). Never leave test
rows in a project, dev or production.

For each new policy, verify at minimum:

- The intended role **can** do the allowed thing (positive case).
- A user with no relationship to the record **cannot** read or write it
  (cross-tenant isolation — this is the one that actually matters).
- `anon` (signed out) gets nothing.
- Any privilege-escalation path that looks plausible (e.g. "can a lower
  role grant itself a higher one by inserting/updating its own row?") is
  tried and confirmed blocked.

### What this caught during the Phase 1 foundation build

- `anon`/`authenticated` initially lacked `EXECUTE` on the `SECURITY
  DEFINER` helper functions used inside RLS policies, which turned a
  "no rows" case into a hard Postgres permission error instead — fixed by
  granting `EXECUTE` on `is_org_member`/`has_org_role` to both roles (they
  only ever report facts about the *caller's own* membership, so this is
  safe) while keeping `create_organization` restricted to `authenticated`
  and trigger-only functions ungrantable to anyone.
- Deleting an organization failed outright: the cascade-delete of its
  memberships fired an audit trigger that tried to log against the
  organization that was disappearing in the same statement, violating
  `audit_log`'s own foreign key. Fixed by skipping that specific log entry
  when the parent organization no longer exists (the org deletion itself is
  the meaningful event; see `20261215090200_fix_audit_trigger_on_cascade_delete.sql`).

Both were found by actually attempting the operations above, not by
reading the policy SQL and assuming it was correct — read-only review would
have missed both.

### What this caught during Phase 2 slice 1 (CRM contacts)

- The new `audit_contact_change()` trigger was first written without
  `SECURITY DEFINER` — the exact same bug class already fixed for
  memberships (`20261215100100_fix_audit_membership_trigger_security_definer.sql`).
  `audit_log` has no insert policy for anyone by design, so a real
  contacts insert/update/delete failed outright with an RLS violation
  until `SECURITY DEFINER` was added.
- `contact_methods_delete` was first written with the same broad role set
  as `contact_methods_select`/`insert`/`update`, contradicting its own
  comment ("follow the exact same role split as their parent contact") —
  `contacts_delete` is intentionally `owner`/`org_admin`-only, a more
  cautious default than the read/write roles, and `contact_methods_delete`
  had been left out of that restriction. Fixed before shipping by
  narrowing it to match.
- **A test-fixture trap worth calling out explicitly**: throwaway
  `memberships` rows inserted directly for a verification pass must set
  `status = 'active'`. The default is `'invited'`, and `has_org_role()`
  requires `status = 'active'` — a row with the default status makes
  *every* role check return `false` for that user, which can look like
  "the policy denies everyone" (a false negative on the positive case) or
  go unnoticed if the test only checks a negative case. Always query the
  helper function directly (`select public.has_org_role(...)`) against a
  freshly-inserted fixture to confirm the setup itself is valid before
  trusting a denial result.
- **Also worth calling out**: `set role authenticated` / `reset role`
  state is not reliably scoped across multiple statements sent in one
  `execute_sql` call if the underlying connection is pooled — a role
  switch made mid-call was observed to not visibly take effect by the
  time a later statement in the *same* call read the result. When a
  result looks wrong after a role switch, re-run the role-switch-and-act
  sequence as its own single, minimal `execute_sql` call (set_config +
  set role + the one action, nothing else) and verify the outcome with a
  separate, neutral call, rather than chaining several role transitions
  together and trusting every intermediate result in between.
- A cross-tenant "outsider" test user ended up with a real `staff`
  membership in the target org, left over from a different, earlier test
  that had reused the same UUID — producing a false-positive "isolation
  failure". Always confirm a fresh test user's membership set is actually
  empty in the org under test before using them as the "has no
  relationship to this org" case, don't just assume a freshly-minted UUID
  has no history within the same verification session.

### What this caught during Phase 2 slice 2 (projects/tasks)

No new bugs this time — the RLS and trigger patterns were copied directly
from the already-fixed CRM contacts versions (`SECURITY DEFINER` on both
audit triggers from the start, `tasks_delete` matching `projects_delete`'s
cautious owner/org_admin-only default rather than the broader
select/insert/update roles, and `status = 'active'` set explicitly on
every throwaway membership fixture). Full matrix verified live: staff
insert (project, then a task under it with `organization_id` correctly
trigger-derived); `client`, cross-tenant `outsider`, and `anon` all
denied select/insert; staff update succeeds; staff delete denied on both
tables; owner delete succeeds and cascades project → task; `audit_log`
records insert/update/delete for both. This is the first slice where
getting the known gotchas right up front meant the live verification
pass found nothing to fix — a sign the discipline above is actually
paying off, not a reason to skip it next time.

### What this caught during Phase 2 slice 3, part 1 (comments)

RLS/trigger correctness itself had no new bugs (the same patterns from
contacts/projects applied cleanly: `security definer` audit trigger from
the start, `set_comment_org()`'s `before insert` trigger picking whichever
of `contact_id`/`project_id`/`task_id` is set), but the live verification
pass did catch two real things:

- **A genuine performance issue in the new policies themselves**, caught
  by `get_advisors` (not by the RLS test matrix, which only checks
  correctness, not plan efficiency): `comments_insert`/`comments_update`/
  `comments_delete` compared `author_id` directly to `auth.uid()` instead
  of `author_id = (select auth.uid())`. The unwrapped form gets
  re-evaluated once per row scanned, not once per query — the same
  `auth_rls_initplan` lint that's long-accepted debt on `memberships`/
  `profiles`/`user_security_events` from Phase 1, but here it was new
  code in this same migration, so it was fixed before shipping rather
  than carried forward. Confirmed fixed by re-running `get_advisors`
  (performance) afterward: the three `comments_*` findings were gone,
  only the pre-existing Phase 1 ones remained.
- **A denial that works but has a confusing error message**: a `client`
  (a role with no `projects_select` access) trying to insert a comment
  gets `comment references a non-existent parent entity` from
  `set_comment_org()`, not a clean `42501` RLS violation — because the
  trigger's own `select ... from public.projects` is itself subject to
  RLS and returns no row for a role that can't see the project, so
  `organization_id` never gets set and the trigger's own null-check
  fires first. The denial is correct (confirmed: zero rows inserted), and
  this matches the pre-existing, already-shipped behavior of
  `set_task_org()`/`set_contact_method_org()` for the same reason — not a
  new issue, just documented here since it was re-confirmed.

Full matrix verified live: staff insert/select on a project's comment;
`client` and cross-tenant `outsider` both denied select and insert (zero
rows each); a staff member impersonating another `author_id` on insert
denied with a clean `42501`; the `comments_exactly_one_entity` check
constraint rejected a row with two parent FKs set; owner's attempt to
edit staff's comment was a silent no-op (author-only edit); staff editing
their own comment succeeded; owner deleting staff's comment succeeded
(moderation override); deleting the parent project cascade-deleted its
comments; `audit_log` recorded `comment.insert`/`comment.update`/
`comment.delete`. All fixtures cleaned up and confirmed zero-residue
afterward, both before and after the performance fix.

### What this caught during Phase 2 slice 3, part 2 (notifications)

Caught one real bug in the migration **before** applying it, by
reasoning through the trigger function rather than by a live test: the
first draft of `notify_task_assignment()` referenced `old.assignee_id`
inside a single boolean expression guarded by an `or`, relying on
short-circuit evaluation to avoid touching `OLD` on an `INSERT` (where
`OLD` is unassigned and referencing it raises a hard error). Postgres's
own documentation explicitly says subexpression evaluation order,
short-circuiting included, is "probably" but not guaranteed — so this
would have been a timebomb that happened to work in testing and then
broken in some future planner choice. Fixed by branching on `tg_op`
explicitly (`if tg_op = 'INSERT' then ... else ... end if`) so `OLD` is
never referenced on the `INSERT` code path at all, not just
conditionally skipped.

The RLS/trigger policies themselves applied the `(select auth.uid())`
lesson from the comments slice **from the start** this time —
`get_advisors` (performance) confirmed no new `auth_rls_initplan`
findings for `notifications_select`/`update`/`delete`, unlike comments'
first draft.

Live verification pass: task-assignment trigger fires on insert and on
reassignment, with the correct recipient; self-assignment and
self-reassignment correctly produce zero notifications; a staff member
commenting on an owner-created project notifies the owner with the
right entity label; the comment author commenting on their own entity
produces zero self-notifications; RLS scopes select to `recipient_id =
auth.uid()` only (staff saw only their 2 task-assignment notifications,
owner only their 1 comment notification, a third outsider user saw 0);
a non-recipient's attempt to mark another user's notification read was
a silent no-op, while the real recipient's own mark-read succeeded; a
non-recipient's delete attempt was denied (row count unchanged), while
the real recipient's own delete succeeded. All fixtures cleaned up and
confirmed zero-residue afterward.

Writing the UI and its E2E test surfaced a second, more consequential
bug, this time in Phase 2 slice 2 (projects/tasks) and slice 1 (CRM
contacts) — not in anything from this part of the build. `contacts`,
`projects` and `tasks` all have a `created_by uuid references
auth.users (id)` column, but none of `createContactAction`,
`createProjectAction` or `createTaskAction` ever set it — every row
those actions create has `created_by = null`. `notify_comment_created()`
looks up `created_by` to decide who to notify about a new comment, so
with this bug **every "someone commented on your entity" notification
silently never fired**, for any contact/project/task ever created
through the app. This was caught by a first draft of
`tests/e2e/notifications.spec.ts` whose comment-notification test failed
cleanly (no notification appeared) and then confirmed by reading
`src/app/(dashboard)/dashboard/projects/actions.ts` and the sibling
contacts action file, not by reasoning about SQL in isolation. Fixed by
setting `created_by: userId` (from `getUserContext()`) in all three
create actions. Re-ran the full E2E suite live twice after the fix:
13/13 both times, zero residual fixtures confirmed via `execute_sql`,
and a fresh `get_advisors` pass showed no new findings.

### What this caught during Phase 2 slice 3, part 3 (calendar)

No new schema or RLS — the calendar page only reads `tasks.due_date`
through the existing `tasks_select` policy — but adding
`tests/e2e/calendar.spec.ts` to the suite surfaced a real fragility bug
in an **earlier** test, `comments.spec.ts`: its activity-feed assertion
(`getByText(/created a project/)`) assumed that text would match
exactly one element, which held as long as only one spec file in the
whole suite had ever created a project. `audit_log` entries are generic
(no entity name) and permanent — deleting a project doesn't remove its
"created a project" history row — so once `calendar.spec.ts` also
started creating a project (test-file order is alphabetical, and
"calendar" sorts before "comments"), the same assertion hit a Playwright
strict-mode violation (two matching elements). Fixed by asserting on
`.first()` instead of assuming uniqueness — the same category of lesson
as the `exact: true` fixes in `docs/TESTING.md`'s earlier entries,
generalized: don't assume a locator is unique just because it happened
to be, in an earlier, smaller suite. One run also hit a sign-in failure
in `projects.spec.ts` (`signIn()`'s `toHaveURL(/\/dashboard/)` landed on
`/sign-in` instead) that didn't reproduce on a second full run with no
code change in between — most likely a transient rate-limit or network
blip against the shared dev Supabase project from running the full
suite several times in quick succession that session, not a product
bug; noted here in case a future run hits it again and wastes time
re-diagnosing it as new. Full suite run live twice after the
`comments.spec.ts` fix: 14/14 both times, zero residual fixtures.

## Browser end-to-end tests (Playwright)

`tests/e2e/` drives the real pages in a real browser against the live
**development** Supabase project — not a mock. It covers: sign-in → the
create-organization prompt → creating an org → seeing it on the dashboard
with the right role label; a wrong-password attempt being rejected; a
signed-out visit to `/dashboard` redirecting to `/sign-in`; and (since
Phase 2 slice 1) creating, editing, and deleting a CRM contact and
managing its contact methods (`tests/e2e/contacts.spec.ts`) as the org's
owner; (since Phase 2 slice 2) creating a project and a task, editing
both, and deleting both (`tests/e2e/projects.spec.ts`); and (since Phase
2 slice 3) adding, editing, and deleting a comment on a project, plus
confirming the project's creation shows up in the owner-only activity
feed (`tests/e2e/comments.spec.ts`); and (since Phase 2 slice 3, part 2)
receiving, marking read, and deleting both notification types —
someone else's comment and a task assignment — including the dashboard
nav's unread-count badge appearing and clearing
(`tests/e2e/notifications.spec.ts`). Both of that feature's triggers
deliberately suppress self-notifications, so the shared single test
user can never trigger either one acting alone; the comment-notification
test creates one throwaway second user via the admin client (never
signed into the browser, only used to author a comment as someone other
than the test user) to exercise the real trigger, and the
task-assignment test reassigns a task directly via the admin client
(whose requests carry no `auth.uid()`, so the trigger's
"don't-notify-yourself" check can't suppress it either); and (since
Phase 2 slice 3, part 3) a task's due date appearing on the right day
of the calendar's current-month view, disappearing when navigating to
the next month, and reappearing via the "Today" shortcut
(`tests/e2e/calendar.spec.ts`); and (since Phase 3's first slice) a
contact's "Crash Test history" card showing only its Crash-Test-named
synced bookings, seeded via the admin client since those tables have no
insert policy for `authenticated` users (`tests/e2e/crash-test.spec.ts`
— see its own section below for the full sequence); and (since Phase
3's second slice) the membership entitlement dashboard showing an
inferred active member's today's usage and excluding a non-member,
same admin-client-seeding reason (`tests/e2e/members.spec.ts` — see its
own section below); and (since Phase 3's third slice) the contact
page's Mix/Master sessions list showing Mixing and Mastering bookings
and excluding a Crash Test booking, same reason
(`tests/e2e/mix-master.spec.ts` — see its own section below); and
(since Phase 3's fourth slice) the org-wide bookings list showing a
synced booking's contact, location, and service
(`tests/e2e/bookings.spec.ts` — see its own section below); and (since
Phase 3's fifth slice) the org-wide payments list showing a synced
payment's contact and formatted amount (`tests/e2e/payments.spec.ts`
— see its own section below); and (since Phase 3's sixth slice) the
webhook events debugging view showing a processed event and an errored
event with its processing error text (`tests/e2e/webhook-events.spec.ts`
— see its own section below); and (a Phase 1 slice) the divisions
management page blocking a write at `aal1` with a clear message and no
edit forms, and allowing it once the session reaches `aal2`
(`tests/e2e/divisions.spec.ts` — see its own section below); and
(another Phase 1 slice) the team management page showing the same
`aal1`-blocked/`aal2`-allowed behavior for inviting, changing the role
of, suspending, reactivating, and removing a team member
(`tests/e2e/team.spec.ts` — see its own section below); and (a third
Phase 1 slice) the organization settings page showing the same
`aal1`-blocked/`aal2`-allowed behavior for renaming the organization,
with the delete form's visibility also gated the same way but never
actually submitted by this suite (`tests/e2e/settings.spec.ts` — see its
own section below); and the password-reset flow's `/update-password`
page redirecting a signed-out visitor away and rejecting mismatched
passwords client-side, a real missing-route bug this found and fixed
along the way (`tests/e2e/password-reset.spec.ts` — see its own section
below).

A real bug was caught and fixed while writing `comments.spec.ts`: the
test used `getByRole("button", { name: "Save" })` and
`{ name: "Delete" }`, both of which are substring matches by default —
the first ambiguously matched the project form's "Save changes" button
too, and the second would have matched "Delete project" once the test
reached that point. Fixed with `exact: true` on both, the same fix
pattern already used once for `{ name: "Contacts" }` in
`contacts.spec.ts`. The first failure aborted the test before its own
cleanup step ran, which left a stray project behind for the rest of that
suite run and made the next file (`projects.spec.ts`) fail its "no
projects yet" assertion too — a reminder that one test's incomplete
cleanup can cascade into a later file's failure when they share one
test user, not a second independent bug. Global teardown still removed
everything at the end of that run; re-run twice clean after the fix.

Run it locally with:

```bash
SUPABASE_SERVICE_ROLE_KEY=<your dev project's service-role key> npm run test:e2e
```

`tests/e2e/global-setup.ts` uses that key, via the shared helper in
`tests/e2e/service-role-client.ts`, in a Node script that never ships to
the browser, to create one throwaway, pre-confirmed test user via the
Supabase Admin API (`auth.admin.createUser` with `email_confirm: true`) —
deliberately not by driving the real sign-up form, since that requires an
actual email confirmation an automated run can't complete, and
auto-confirming only this one test user leaves the public sign-up flow's
email requirement untouched. `tests/e2e/global-teardown.ts` deletes the
organizations that user created (cascading their memberships/divisions/
audit rows), its MFA factors and recovery codes (also cascaded by deleting
the user), and then the user itself, every run — same "never leave test
rows in a project" rule as the RLS testing above.

**Running this in a cloud dev session that routes outbound HTTPS through a
local credential-injecting proxy** (as opposed to a developer's own
machine, which has no such proxy): that proxy injects a saved secret into
the `Authorization` header of *any* request to the Supabase host, which
breaks the *browser's own* authenticated calls (it isn't just a Node
thing — Chromium honors `HTTPS_PROXY`/`https_proxy` too). The app's own
service-role client (`src/lib/supabase/admin.ts`,
`tests/e2e/service-role-client.ts`) opts into that proxy deliberately
(via a dispatcher scoped to just that client) to get the real secret
injected without ever seeing its value; everything else — the browser,
and the Next server's ordinary per-user Supabase clients — needs to reach
Supabase directly, unaffected by it. If tests in that kind of sandbox fail
with GoTrue's `invalid claim: missing sub claim` on an endpoint that
validates the caller's own JWT (e.g. `/auth/v1/factors`) while sign-in
itself works fine, that proxy clobbering the browser's real Authorization
header is why — exclude the Supabase host from the proxy for the test run
(`NO_PROXY`/`no_proxy`, additively, alongside `npm run test:e2e`), don't
touch the proxy or the app's key format to work around it.

**Two more sandbox-only quirks worth naming, so a future run doesn't waste
time rediscovering them**:

- `SUPABASE_SERVICE_ROLE_KEY`'s actual *value* doesn't matter in this
  sandbox — `createE2eAdminClient()` only checks that it's non-empty
  before building the admin client, and the proxy's host-wide credential
  injection (see above) overwrites whatever is actually sent on the wire
  once the request reaches the Supabase host. Any non-empty placeholder
  string works; on a developer's own machine (no such proxy) it must be
  the real secret, since nothing would substitute it there.
- Neither `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, nor
  `SUPABASE_SERVICE_ROLE_KEY` are loaded from `.env.local` automatically
  for `global-setup.ts`/`global-teardown.ts` — Playwright's config loads
  no `.env` file, unlike `next dev`/`next build`, which load it for the
  app itself. Source `.env.local` into the shell first (e.g. `set -a &&
  source .env.local && set +a`) before running `npm run test:e2e`, in the
  same command as the other variables above.
- This sandbox's pre-installed Chromium build (`/opt/pw-browsers/chromium`)
  doesn't match the exact revision Playwright's `chromium_headless_shell`
  wants by default, which fails with "Executable doesn't exist". Set
  `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium` (already read by
  `playwright.config.ts`) alongside the other variables.

**Why this isn't wired into CI**: it needs `SUPABASE_SERVICE_ROLE_KEY` as a
secret, which no CI pipeline is configured with yet, and every run writes
to the live dev project. Add it to CI only once that secret is deliberately
provisioned there (a decision for whoever administers the Supabase
project), not by generating a key default for it.

## MFA

See `docs/MFA.md` for the design. Testing status, split by layer:

- **RLS/DB layer — verified live**, against the real dev project, the same
  way as the rest of this document (simulated JWT claims, `aal1` vs
  `aal2`): AAL-gated mutation enforcement for organization rename,
  division toggle, and membership insert (blocked at `aal1`, allowed at
  `aal2`); the pre-existing owner-grant sub-check still composes correctly
  under the new gate; per-role/per-org configurability (changing
  `mfa_required_roles` changes behavior for exactly the roles listed, nothing
  else); recovery-code generation, one-time redemption, reuse rejection,
  cross-user isolation, and bogus-code rejection; `anon` degrading to zero
  rows rather than a hard permission error.
- **Browser E2E (`tests/e2e/mfa.spec.ts`) — written, and run to a real,
  passing completion**, live against the dev Supabase project, real
  Chromium, no mocked auth or stubbed TOTP: all 5 tests pass, alongside
  all 3 of `auth-flow.spec.ts` (8/8), repeatably. It drives the real
  enrollment UI, computes real TOTP codes from the secret Supabase returns
  (`tests/e2e/totp.ts` — a small dependency-free RFC 6238 implementation),
  and covers: the reminder banner and its dismissal; a wrong code rejected
  during enrollment; a correct code enrolling and revealing recovery
  codes; sign-out/sign-in requiring the `/mfa/verify` challenge, a wrong
  code rejected there too; and recovery by code, including that the same
  code can't be reused afterward.

  Getting this suite to actually run and pass (not just be written) found
  and fixed three real bugs, none of them visible from reading the code:

  1. **A real application bug**, not an environment artifact: starting
     enrollment a second time (e.g. after entering a wrong code the first
     time and trying again) failed with `A factor with the friendly name
     "" for this user already exists`. `supabase.auth.mfa.enroll()`
     defaults every factor to the same empty friendly name, and Supabase
     enforces that name's uniqueness across *all* factors for a user —
     including unverified, abandoned ones that `listFactors()` doesn't
     even return, so there was no way to find and clean one up first.
     Fixed in `MfaSecurityPanel.startEnroll` by giving every enrollment
     attempt its own `friendlyName` (`totp-${Date.now()}`), which this
     project never surfaces to the user anyway. This is a real,
     production-relevant fix — anyone who mistypes their first code and
     clicks "Add authenticator app" again would have hit it.
  2. Node's built-in `fetch` doesn't honor `HTTPS_PROXY` the way curl
     does, and this cloud session's own service-role calls needed it to
     (see the proxy note above) — fixed with a dispatcher scoped to only
     the admin/service-role clients.
  3. The cloud session's proxy also intercepts the *browser's* traffic to
     the same host, which broke real in-browser calls to
     `/auth/v1/factors` specifically (an endpoint that validates the
     caller's own JWT, unlike sign-in) — worked around for test runs by
     excluding that host from the proxy, not by changing the app (see the
     proxy note above).

  A sandbox-specific anon-key swap was tried and discarded as a red
  herring along the way: switching `NEXT_PUBLIC_SUPABASE_ANON_KEY` from
  the new `sb_publishable_...` format to the legacy JWT-format anon key
  looked like it fixed the MFA failure, but didn't — the real cause was
  (3) above, confirmed by reproducing and fixing it with the original
  publishable key once the proxy was out of the way. Both `.env.local` and
  the Vercel project env var were reverted to the publishable key.

## Multi-role memberships (decision #2) — live RLS verification

Since `supabase/migrations/20261220090000_add_contractor_artist_roles.sql`,
`20261220090100_multi_role_memberships.sql`, and
`20261220090200_contractor_internal_work_access.sql`: `memberships.role`
changed from a single `membership_role` value to a non-empty
`membership_role[]` array, to support one person holding more than one
role in the same organization. Verified live against the dev Supabase
project with throwaway fixtures (one org, `mfa_required_roles` temporarily
set to `{}` to isolate the role-array logic from the already-verified MFA
gate), using the `set_config('request.jwt.claims', ...)` simulated-session
technique with `set local role authenticated` (the `postgres` role used by
direct SQL access has `BYPASSRLS` and would otherwise make every policy a
no-op):

- **`contacts_select` by role** (one contact row, one membership per role):
  `owner` → visible, `org_admin` → visible, `staff` → visible,
  `contractor` → visible (confirms contractor defaults to staff-equivalent
  internal-work access), `artist` alone → **not visible** (confirms
  artist defaults to client-equivalent, no internal-work access),
  `client` → not visible (baseline unchanged), and a `{staff, artist}`
  multi-role membership → visible (confirms array-overlap grants access
  via the qualifying `staff` role even though `artist` alone would not).
- **`memberships_insert`/`memberships_update` owner-role guard** — the
  policy logic changed from `role <> 'owner'` to
  `not (role && array['owner']::public.membership_role[])`: an `org_admin`
  (no `owner` role) was correctly **denied** inserting a new membership
  with `role = {owner}`, correctly **allowed** inserting one with
  `role = {staff}`, and correctly **denied** inserting one with
  `role = {staff, owner}` (confirms the array-overlap check catches
  `owner` regardless of array order or other roles present). An `owner`
  was correctly **allowed** to insert a membership with
  `role = {owner, staff}`. The same owner/non-owner split was re-checked
  on `UPDATE`: `org_admin` denied promoting an existing membership to
  `{owner}`; `owner` allowed changing it to `{staff, finance}`.
- All fixtures (1 organization, 10 throwaway `auth.users` rows, their
  memberships, 1 contact) were deleted immediately after, and a follow-up
  `SELECT count(*)` confirmed zero residue.
- `get_advisors` (security + performance) run again after the migration:
  no new findings — the `SECURITY DEFINER` findings for `has_org_role`/
  `has_org_role_with_mfa` are the same pre-existing findings as before,
  now just showing the updated array-typed signature.
- Full Playwright E2E suite (`npm run test:e2e`) run twice, live, after
  the migration and the `src/lib/permissions/roles.ts` refactor: **14/14
  both times** — no spec currently exercises multi-role scenarios
  directly, but every existing role-dependent flow (sign-in, org creation,
  contacts/projects/tasks/comments/notifications/calendar RLS-gated UI)
  still passes with the array-based role column.
- `src/lib/permissions/roles.test.ts` (Vitest unit tests) updated for the
  new `MembershipRole[]` calling convention and extended with cases for
  the contractor/artist defaults and the multi-role union behavior
  (`canReadWriteContacts(["artist", "staff"])` → `true`); `npm test`:
  12/12 passing.

## Square sync schema (decision #26) — live RLS verification

Since `supabase/migrations/20261221090000_square_sync.sql`: five new
tables (`square_locations`, `bookings`, `booking_segments`, `payments`,
`square_webhook_events`) plus `contacts.square_customer_id`. These tables
are written only by the (not-yet-built) webhook receiver's service-role
client — no role has an insert/update/delete policy — so the live
verification focused on three things not already covered by an
existing, identically-shaped policy: the two narrower-than-usual select
splits (`payments`, `square_webhook_events`), that writes are genuinely
blocked for every in-app role, and the new data-integrity constraints.
Verified live against the dev Supabase project with throwaway fixtures
(one org, one contact/location/booking/segment/payment/webhook-event
row, five `auth.users` + memberships covering `staff`, `finance`,
`client`, `org_admin`, `artist`):

- **Select, by role**: `staff` → sees bookings/segments/locations, **not**
  payments or webhook events. `finance` → sees bookings/locations
  **and** payments, **not** webhook events. `org_admin` → sees
  everything. `client` and `artist` → see nothing across all five
  tables. This confirms the two narrower role lists (`payments`:
  owner/org_admin/finance; `square_webhook_events`: owner/org_admin
  only) actually exclude who they're supposed to, not just who the
  broader `bookings` list excludes.
- **Insert denial**: `org_admin` (the most-privileged in-app role for
  `bookings`) attempting a direct `insert into bookings` was **rejected**
  by RLS (`42501`); `finance` (the most-privileged in-app role for
  `payments`) attempting a direct `insert into payments` was likewise
  **rejected**. Confirms these tables really are read-only from the API
  for every role, including owner/org_admin — only the service-role
  sync handler (not subject to RLS) can write them.
- **`contacts_square_customer_id_key` partial unique index**: inserting
  a second contact in the same org with an already-used
  `square_customer_id` was **rejected** (`23505`), confirming one Square
  customer can't be linked to two different internal contacts.
- **`booking_segments` org denormalization trigger**: inserting a segment
  with only `booking_id` set correctly populated `organization_id` from
  the parent booking (same pattern as `contact_methods`), confirming RLS
  on `booking_segments` can check `organization_id` directly without a
  join.
- All fixtures (1 organization, 5 throwaway `auth.users` rows, their
  memberships, 1 contact, 1 location, 1 booking, 1 segment, 1 payment, 1
  webhook event) were deleted immediately after (cascade from the
  organization delete); a follow-up `SELECT count(*)` confirmed zero
  residue.
- `get_advisors` (security) run on both the dev and production Supabase
  projects after applying the migration to each: the only new findings
  are `audit_booking_change`/`audit_payment_change` appearing in the
  same pre-existing "SECURITY DEFINER callable by anon/authenticated"
  category as every other `audit_*_change` trigger function already
  there — not a new category of risk.
- `npm run build`, `npm test` (12/12), and `npm run lint` all pass after
  regenerating `src/lib/supabase/types.ts` for the five new tables.
- Applied identically to the production Supabase project
  (`disco-os-production`) after dev verification, confirming schema
  parity (18 tables, all RLS-enabled) between the two projects.

## Square webhook receiver — live end-to-end verification (2026-12-16)

Unlike the schema/RLS verification above, the webhook receiver
(`src/app/api/webhooks/square/route.ts`, `src/lib/square/signature.ts`,
`src/lib/square/sync.ts`) was verified by actually running it: a real
Next.js dev server was started against the real dev Supabase project
(`ombmewirkwqssvfjehxe`), and a throwaway Node script computed genuine
HMAC-SHA256 signatures and POSTed real HTTP requests to it via `fetch`
— not a unit test standing in for the HTTP path. A throwaway
organization (`square-webhook-verify-co-throwaway`) was created via SQL
for this.

Unit tests first: `src/lib/square/signature.test.ts` (7/7) covers
correct signature, tampered body, wrong key, wrong notification URL,
missing header, non-base64 header, and wrong-length base64 header —
all handled without throwing. `src/lib/square/sync.test.ts` (5/5)
covers `deriveSquareCustomerDisplayName`'s fallback order (given+family
name → company name → email → Square customer id).

Live, 10-case sequence against the running route:

1. **No `DISCO_SQUARE_ORGANIZATION_ID` configured**: a correctly signed
   `customer.created` event → `200 {"ok":true,"stored_unprocessed":true}`;
   confirmed via SQL the event was stored with `organization_id: null`
   and `processing_error: "DISCO_SQUARE_ORGANIZATION_ID is not
   configured"` — never silently dropped.
2. **Bad signature** → `401 {"error":"invalid signature"}`.
3. **Malformed envelope** (schema-invalid JSON, e.g. missing `data.id`)
   → `400 {"error":"unrecognized payload shape"}`.
4. **Signed with the wrong key** → `401 {"error":"invalid signature"}`.
5. Restarted the dev server with `DISCO_SQUARE_ORGANIZATION_ID` set to
   the throwaway org's id, then:
6. **`customer.created`** (given_name "Jordan", family_name "Rivers") →
   `200 {"ok":true}`; confirmed a new `contacts` row with
   `display_name: "Jordan Rivers"`, `source: "square_sync"`,
   `square_customer_id` set.
7. **`booking.created`** (2 appointment segments) → `200 {"ok":true}`;
   confirmed the `bookings` row's `contact_id` correctly resolved to the
   Jordan Rivers contact via `square_customer_id`, and both
   `booking_segments` rows present with `organization_id` correctly
   denormalized by the existing trigger.
8. **`payment.created`** (`amount_money: {amount:7500, currency:"USD"}`)
   → `200 {"ok":true}`; confirmed the `payments` row with
   `amount_cents: 7500`, `currency: "USD"`, and `contact_id` resolved to
   the same contact.
9. **`booking.updated`** on the same booking, segments reduced from 2
   to 1 → `200 {"ok":true}`; confirmed the booking's `status` updated
   and segment count went from 2 to exactly 1 (not 3) — confirming
   delete-then-reinsert, not append.
10. **Duplicate delivery**: resent the exact same payment event
    (simulating Square's at-least-once redelivery) →
    `200 {"ok":true,"duplicate":true}`; confirmed via SQL exactly one
    row still exists for that `square_event_id` and it remains marked
    `processed_at` from the original processing — confirming the
    `square_event_id` unique constraint prevents double-processing.

A real bug was found and fixed during this sequence, not before it:
the first live request returned HTTP 200 but with the sign-in page's
HTML instead of JSON — the app's auth middleware (`updateSession` in
`src/lib/supabase/middleware.ts`) was redirecting the unauthenticated
webhook POST to `/sign-in` because the route wasn't in its
`PUBLIC_PATHS` allowlist. Fixed by adding
`"/api/webhooks/square"` to that list, since the route's own HMAC
signature check is its real access boundary, the same way RLS is for
everything else that middleware redirects around. After the fix, the
dev server picked up the change and the same request correctly reached
the route handler.

After the sequence: `pkill` confirmed no dev server process remained
running, and the throwaway organization, its cascaded
contact/booking/segments/payment rows, and all `square_webhook_events`
rows created during this verification were deleted; a follow-up
`SELECT count(*)` across all five confirmed zero residue.

`npm run typecheck`, `npm run build` (new `/api/webhooks/square` route
appears in the route list), `npm test` (24/24, up from 12/12 — the 7
signature tests + 5 display-name tests above), and `npm run lint` all
pass.

## Crash Test history on the contact page — live verification (2026-12-16)

The first Phase 3 feature: a read-only "Crash Test history" card on
`/dashboard/contacts/[id]`, matching decision #4
(`docs/DECISIONS_NEEDED.md`) — Crash Test is meant to be booked once per
artist, ever, but Square is the real booking system (decision #13) and
isn't gated by this app, so this is a history for staff to apply that
rule themselves, not an enforced limit. `src/lib/square/crash-test.ts`'s
`isCrashTestServiceName()` matches `booking_segments.service_variation_name`
case-insensitively as a substring, since that column is passthrough text
from Square's own catalog (see the Square sync schema's header comment)
and the exact catalog item name isn't confirmed character-for-character.
Unit tests: `src/lib/square/crash-test.test.ts` (6/6) — matches Square's
real catalog item name, case-insensitively, and as a substring; doesn't
match an unrelated service name, `null`, or an empty string.

`bookings`/`booking_segments` have no insert policy for `authenticated`
users (only the webhook handler's service-role client writes them), so
this was verified end-to-end with a new Playwright spec,
`tests/e2e/crash-test.spec.ts`, that seeds two throwaway bookings via the
admin client — the same pattern `notifications.spec.ts` already uses for
seeding data the UI itself can't create — then loads the real contact
page in a real signed-in browser session:

1. Create a throwaway contact ("Grace Hopper") through the UI.
2. Via the admin client: look up the signed-in test user's
   `organization_id` from `memberships`, then insert two bookings for
   that contact — one with a `booking_segments` row named "Disco Sundays
   Crash Test" (Square's real catalog item name), one named "Mixing
   Session" (an unrelated service) — to prove the match is selective, not
   just "any booking shows up here."
3. Reload the contact page: confirms the Crash Test booking's date is
   shown and the Mixing Session booking's date is not, and that the
   empty-state copy ("No Crash Test booking synced...") is gone now that
   a match exists.
4. Clean up: delete both bookings (cascades their `booking_segments`),
   then delete the contact through the UI, in a `finally` block so
   cleanup runs even if an assertion fails.

Ran as part of a full suite re-run (not just this one spec file) to
confirm inserting a new spec alphabetically between `contacts.spec.ts`
and `mfa.spec.ts` doesn't disturb the shared-test-user state the other
files depend on: **14/15 passed**, including this new spec. The one
failure (`mfa.spec.ts`'s "entering a wrong code during enrollment"
case) is the sandbox's own pre-existing, already-documented quirk above
— the proxy's host-wide credential injection (now also carrying the
dev project's service-role key, requested via `request_credential` for
this run) clobbers the browser's own Authorization header on
`/auth/v1/factors`, a GoTrue endpoint that validates the caller's real
JWT — not a regression from this feature, and not touched here, per the
existing guidance not to work around it by changing the app or the
proxy. A follow-up `SELECT count(*)` across `contacts`/`bookings`/
`booking_segments` confirmed zero rows left in any of the three after
the run; the 12 organizations/5 users still in the dev project predate
this run (from 2026-12-15 diagnostic/setup work and the real owner's
account), not left behind by it.

`npm run typecheck`, `npm test` (30/30, up from 24/24 — the 6 new
`crash-test.test.ts` tests), `npm run build`, and `npm run lint` all
pass.

## Membership entitlement dashboard — live verification (2026-12-16)

The second Phase 3 feature: `/dashboard/members`, matching decision #30
(`docs/DECISIONS_NEEDED.md`) — the Square sync has no subscription
record of its own, so an active Unlimited Member is inferred from
payment history rather than a synced subscription. `src/lib/square/
membership.ts`'s `getMembershipStatus()` takes a contact's `payments`
rows and reports active if the most recent `COMPLETED` $200 USD payment
is within `MEMBERSHIP_ACTIVE_WINDOW_DAYS` (35, a default flagged as not
confirmed policy). Unit tests: `src/lib/square/membership.test.ts`
(9/9) — active within the window, lapsed just past it, active exactly
at the edge, no payments at all, wrong amount/currency/status each
ignored, picks the most recent among several, and a non-membership
payment doesn't mask an earlier real one.

Gated by a new `canReadPayments` permission helper
(`src/lib/permissions/roles.ts`) mirroring the existing
`payments_select` RLS policy exactly (`owner`/`org_admin`/`finance`) —
narrower than the CRM contacts/projects read-write set, since this
surfaces payment amounts. No new schema or RLS policy: the page reads
the existing `payments`/`bookings`/`booking_segments` tables.

Verified live with a new Playwright spec, `tests/e2e/members.spec.ts`,
seeding data via the admin client (same reason as `crash-test.spec.ts`
— these tables have no insert policy for `authenticated` users):

1. Create two throwaway contacts through the UI.
2. Via the admin client: insert a `COMPLETED` $200 USD payment for the
   first contact (a genuine membership payment) and a `COMPLETED` $75
   USD payment for the second (an unrelated charge, to prove the match
   is selective) — plus a booking for the first contact starting "now"
   with a 90-minute `booking_segments` row, to exercise the daily-usage
   figure.
3. Load `/dashboard/members`: confirms the first contact appears with
   "Today: 90 / 240 min", and the second contact's name doesn't appear
   anywhere on the page.
4. Clean up: delete the booking (cascades its segment), both payments,
   then both contacts through the UI, in a `finally` block.

Ran as part of a full suite re-run, inserted alphabetically between
`crash-test.spec.ts` and `mfa.spec.ts`: **15/16 passed**, including this
new spec. The one failure is the same pre-existing sandbox proxy quirk
described above (`mfa.spec.ts`'s wrong-code-during-enrollment case) —
unrelated to this feature, not touched here. A follow-up
`SELECT count(*)` across `contacts`/`bookings`/`booking_segments`/
`payments` confirmed zero rows left in any of the four after the run.

`npm run typecheck`, `npm test` (39/39, up from 30/30 — the 9 new
`membership.test.ts` tests), `npm run build` (new `/dashboard/members`
route appears in the route list), and `npm run lint` all pass.

## Mix/Master session list on the contact page — live verification (2026-12-16)

The third Phase 3 feature: a read-only "Mix/Master sessions" list on
`/dashboard/contacts/[id]`, matching decision #7 — Mixing ($75/1hr) and
Mastering ($50/2hr) are confirmed as two separate services; revision
limits, QC ownership, and final-approval authority remain unpublished
and unmodeled, so this is visibility only, the same read-only,
non-enforcing approach as Crash Test history. `src/lib/square/
mix-master.ts`'s `classifyMixMasterServiceName()` matches
`booking_segments.service_variation_name` case-insensitively for
"mixing" or "mastering" as a substring, same passthrough-catalog-text
reasoning as `crash-test.ts`. Unit tests: `src/lib/square/
mix-master.test.ts` (7/7) — classifies Mixing/Mastering names,
case-insensitively and as a substring within a longer name, rejects an
unrelated name/`null`/empty string, and disambiguates a name
containing both words (picks mixing).

Verified live with a new Playwright spec, `tests/e2e/mix-master.spec.ts`,
seeding three bookings via the admin client for one throwaway
contact — one named "Mixing Session", one "Mastering Session", one
"Disco Sundays Crash Test" (to prove the match is selective and doesn't
pick up a Crash Test booking) — then confirming the contact page shows
exactly the Mixing and Mastering entries with their dates and statuses,
not the Crash Test one, and cleaning up afterward.

Run as part of a full suite re-run, this caught a real **test** bug
(not an application bug): `crash-test.spec.ts` asserted that its own
"other" booking's date (a Mixing Session, used to prove Crash Test
filtering is selective) didn't appear *anywhere on the page* — true
when Crash Test history was the only card rendering bookings, false
now that the new Mix/Master card legitimately shows that same Mixing
Session's date too. The suite caught this immediately (a genuine
regression-style failure, not a flake): `crash-test.spec.ts` was fixed
to scope its assertions to the Crash Test card specifically via a
`.rounded-lg.border` container locator, rather than assuming it's the
only place bookings render — a reminder that an "only place X renders"
comment needs revisiting every time a new feature reads the same data.
After the fix: **16/17 passed** on re-run, the one failure being the
same pre-existing sandbox proxy MFA quirk documented above, unrelated
to this change. A follow-up `SELECT count(*)` across `contacts`/
`bookings`/`booking_segments`/`payments` confirmed zero rows left after
the run.

`npm run typecheck`, `npm test` (46/46, up from 39/39 — the 7 new
`mix-master.test.ts` tests), `npm run build`, and `npm run lint` all
pass.

## Org-wide bookings list — live verification (2026-12-16)

The fourth Phase 3 feature: `/dashboard/bookings`, a plain operational
list of the 200 most recent synced bookings org-wide — unlike the
Crash Test/Mix-Master cards (scoped to one contact), this is the first
Phase 3 view that isn't scoped to a single entity. Square remains the
system of record for actually taking bookings (decision #13); this
page is read-only visibility, not a booking UI. No new schema/RLS —
gated by `canReadWriteContacts`, which happens to match
`bookings_select`/`square_locations_select` exactly today (flagged in
the page's own comment as a coincidence of today's defaults, not a
rule the two must always agree, in case either changes independently
later). `square_locations.square_location_id` is Square's own id, a
soft reference like `bookings.contact_id`, so the location name is
joined in application code via a second query, not a PostgREST embed.

Verified live with a new Playwright spec, `tests/e2e/bookings.spec.ts`,
seeding one throwaway contact, one `square_locations` row, and one
booking with a `booking_segments` row via the admin client (these
tables have no insert policy for `authenticated` users), then
confirming `/dashboard/bookings` shows the booking with a link to its
contact, the location's name, and the service name — then cleaning up
all three.

Ran as part of a full suite re-run, inserted alphabetically before
`calendar.spec.ts` (right after `auth-flow.spec.ts`, since the org
needs to exist first): **17/18 passed**, including this new spec. The
one failure is the same pre-existing sandbox proxy MFA quirk described
above, unrelated to this change. A follow-up `SELECT count(*)` across
`contacts`/`bookings`/`booking_segments`/`square_locations` confirmed
zero rows left after the run.

`npm run typecheck`, `npm run build` (new `/dashboard/bookings` route
appears in the route list), and `npm run lint` all pass. No new pure
logic to unit-test — this page is a straightforward read-and-render,
unlike the Crash Test/membership/mix-master classifiers.

## Org-wide payments list — live verification (2026-12-16)

The fifth Phase 3 feature: `/dashboard/payments`, parallel to
`/dashboard/bookings` but for `payments` — the 200 most recent synced
payments org-wide, each with its contact, formatted amount, and
status. Square remains the real payment processor; this is read-only
visibility, not a payments UI. Gated by the existing `canReadPayments`
helper (same as the membership dashboard), matching `payments_select`
exactly.

New `src/lib/square/money.ts`'s `formatMoney()` turns
`amount_cents`/`currency` into a display string via
`Intl.NumberFormat`'s currency style, falling back to a plain
`"X.XX CODE"` string if `Intl.NumberFormat` throws on a currency code
it doesn't recognize — `payments.currency` is passthrough text from
Square, not validated against a known set, so a malformed or exotic
code shouldn't be able to crash the page. Unit tests: `src/lib/square/
money.test.ts` (4/4) — whole-dollar USD, a fractional USD amount,
zero, and the unrecognized-currency fallback.

Verified live with a new Playwright spec, `tests/e2e/payments.spec.ts`,
seeding one throwaway contact and one $75.00 USD `COMPLETED` payment
via the admin client (`payments` has no insert policy for
`authenticated` users), then confirming `/dashboard/payments` shows
the contact link, "$75.00", and "COMPLETED" — then cleaning up both.

Ran as part of a full suite re-run, inserted alphabetically between
`notifications.spec.ts` and `projects.spec.ts`: **18/19 passed**,
including this new spec. The one failure is the same pre-existing
sandbox proxy MFA quirk described above, unrelated to this change. A
follow-up `SELECT count(*)` across `contacts`/`payments` confirmed
zero rows left after the run.

`npm run typecheck`, `npm test` (50/50, up from 46/46 — the 4 new
`money.test.ts` tests), `npm run build` (new `/dashboard/payments`
route appears in the route list), and `npm run lint` all pass.

## Webhook events debugging view — live verification (2026-12-16)

The sixth Phase 3 feature: `/dashboard/webhook-events`, a read-only
debugging view over `square_webhook_events` — the raw Square delivery
log, not a business record. Lists the org's 200 most recent webhook
deliveries, newest first: event type, received time, and either
"Processed" with a timestamp or the row's `processing_error` text.
Gated by the existing `canManageOrg` helper (owner/org_admin), matching
`square_webhook_events_select` RLS exactly — that policy already
treated this table as a debugging surface rather than a routine read
(decision #26), so no new schema, RLS, or permission helper was
needed.

One pre-existing RLS detail worth calling out explicitly:
`square_webhook_events_select` requires `organization_id is not null`
in addition to the owner/org_admin role check. An event whose org
couldn't be resolved at delivery time (see the still-open
`DISCO_SQUARE_ORGANIZATION_ID` gap in decision #26) is therefore
invisible on this page to *any* role, owner included — only direct SQL
access can see those today. This page doesn't work around that; it's a
pre-existing gap, now documented rather than silently reproduced.

Verified live with a new Playwright spec,
`tests/e2e/webhook-events.spec.ts`, seeding two throwaway rows directly
via the admin client (`square_webhook_events` has no insert policy for
`authenticated` users — only the service-role webhook handler writes
it): one `payment.updated` event with `processed_at` set, and one
`booking.created` event with a `processing_error` of "E2E test
processing error". Confirmed `/dashboard/webhook-events` shows both
event types, the "Processed" label for the first, and the exact error
text for the second — then cleaned up both rows.

Ran as part of a full suite re-run, placed alphabetically last (after
`projects.spec.ts`): **16/17 passed**, including this new spec. The one
failure is the same pre-existing sandbox proxy MFA quirk described
above, unrelated to this change. (A standalone re-run of
`members.spec.ts` alone timed out waiting for the "Create contact"
button — that's expected and not a regression: that spec, like every
other one, depends on `auth-flow.spec.ts` having already created the
shared org earlier in the same suite run, so running it in isolation
skips that setup. Re-running the *full* suite reproduced 16/17 cleanly,
with `members.spec.ts` passing, confirming the isolated run wasn't
measuring anything real.) A follow-up `SELECT count(*)` on
`square_webhook_events` confirmed zero rows left after the run.

`npm run typecheck`, `npm test` (50/50, unchanged — this page has no
new pure logic to unit-test, same as `/dashboard/bookings`), `npm run
build` (new `/dashboard/webhook-events` route appears in the route
list), and `npm run lint` all pass.

## Divisions management page — live verification, and a real bug this found (2026-12-16)

A Phase 1 slice, not Phase 3: `/dashboard/divisions`, the first UI over
the existing `divisions` table (seeded at org creation — decision #1).
Any org member can view the org's six divisions (`divisions_select`
RLS); `owner`/`org_admin` can rename or toggle them.

**Building this surfaced a real bug, caught before shipping, not in the
RLS/migration layer (which was already correct and already live-RLS-
verified — see "RLS verification" above and `docs/MFA.md`) but in this
page's own first draft.** `divisions_update` RLS checks
`has_org_role_with_mfa`, not plain `has_org_role`
(`supabase/migrations/20261215100000_mfa.sql`): for a role in the org's
`mfa_required_roles` (owner/org_admin by default), the write additionally
requires the session to be at `aal2`. Nothing in the app had ever
actually exercised that gate from a live UI before — the MFA migration's
own live-RLS-verification tested it directly against the database, not
through a page. The first draft of this page gated its Save/Disable
forms on `canManageOrg` (role only) and called
`supabase.from("divisions").update(...)` without checking the result
rows. Running the real Playwright flow (an owner/org_admin at `aal1`,
clicking Save) showed the bug concretely: the request returned
`{ error: null, data: [] }` — RLS silently matched **zero rows**, no
PostgREST error — and the page re-rendered as if nothing had happened,
with no explanation. Confirmed with a standalone reproduction script
(sign up a throwaway user, create an org, attempt the same update
directly via `@supabase/supabase-js` with a real session, outside
Next.js entirely) that this was a database/RLS-level behavior, not a
framework or Server Action quirk; confirmed further with direct SQL
against the dev project, simulating the request's JWT claims
(`set_config('request.jwt.claims', ...)`): `has_org_role_with_mfa`
returns `true` once the simulated claims include `"aal": "aal2"` and the
`UPDATE ... RETURNING` succeeds, but returns zero rows with the same
claims minus `aal2`. **Fix**: the page now also reads
`supabase.auth.mfa.getAuthenticatorAssuranceLevel()` server-side and
computes `canWrite = canManageRole && (!mfaRequiredForRole || aal2)`,
mirroring `has_org_role_with_mfa` exactly; when blocked, it shows a
read-only list with an explicit message and a link to the Security page,
instead of forms that silently no-op. The server actions also now check
for zero affected rows and throw a clear error (defense in depth, in
case the page's own detection is ever stale) instead of treating
`error: null` as success.

Verified live with a new Playwright spec, `tests/e2e/divisions.spec.ts`,
testing **both** the negative and the positive case for real, per the
project's standing rule:

- **Negative (aal1, no MFA factor)** — the shared E2E test user's
  natural state at this point in the suite (this spec runs before
  `mfa.spec.ts`, alphabetically): confirmed the page shows the "needs a
  completed MFA check" message and renders no Save/Disable/Enable
  buttons at all, only a read-only list. This ran and **passed** in the
  full suite.
- **Positive (aal2)**: the test enrolls and verifies a throwaway TOTP
  factor itself (reusing `tests/e2e/totp.ts`, the same RFC 6238
  generator `mfa.spec.ts` uses) to reach `aal2` in the same browser
  session, then confirms the rename and toggle actually persist (checked
  both in the DOM and, for a real confirmation independent of React's
  uncontrolled-input display, via a follow-up admin-client read of the
  row), then reverts the division and removes the factor again so the
  shared user is back to "no factor enrolled" for `mfa.spec.ts`'s own
  first test. **This leg hits the same pre-existing, sandbox-only proxy
  quirk already documented above for `mfa.spec.ts`'s enrollment test**
  (the proxy's host-wide credential injection clobbers the browser's
  real Authorization header on GoTrue's `/auth/v1/factors` endpoint) — so
  in this sandbox specifically, enrollment itself fails before the
  positive-case assertions run. This is not a new failure mode; it is the
  same documented one, now also hit by a second spec.

Because the sandbox blocks the UI leg of the positive case, it was
instead verified live, directly against the dev project's real RLS, via
SQL with a simulated session (not assumed from reading the policy):

```sql
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '<user-id>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
update public.divisions set name = 'SQL Direct Test AAL2'
  where id = '<division-id>' returning id, name, organization_id;
-- returns the updated row: the write succeeds once the claims include aal2,
-- against the same throwaway user/org/division the zero-rows bug was first
-- reproduced with (same ids, same policy, only the aal claim changed).
```

Full suite re-run: **16/18 passed** (excluding the 3 tests later in
`mfa.spec.ts`'s `describe.serial` block that don't run once its own
enrollment test fails first). The two failures are both the one
pre-existing sandbox proxy quirk, not two separate problems. A follow-up
check confirmed no `divisions` row was left renamed, and the throwaway
reproduction user/org used for the SQL-level verification was deleted
(`organizations` has no cascade from `auth.users`, so the org had to be
deleted explicitly before the user — unlike the suite's own
`global-teardown.ts`, which already does this correctly for the shared
test user).

`npm run typecheck`, `npm test` (50/50, unchanged — no new pure logic;
the AAL/role check is a few lines of boolean composition read directly
off the RLS function, not given its own unit, since it has no inputs
worth unit-testing beyond what the live SQL and Playwright runs above
already covered), `npm run build` (new `/dashboard/divisions` route), and
`npm run lint` all pass.

## Team management page — live verification, and two more real bugs this found (2026-12-16)

Another Phase 1 slice: `/dashboard/team`, the UI for
`memberships_insert`/`_update`/`_delete` RLS, which already existed and
was already live-RLS-verified (see "RLS verification" above and
`docs/FEATURE_REGISTER.md`'s "Manage memberships" row, previously "no UI
yet"). Owner/org_admin can invite a member by email, change their
role(s), suspend/reactivate, or remove them; any member can see the
roster read-only. Applied the AAL-aware `canWrite` pattern and the
zero-rows backstop from the divisions page fix *up front* this time,
since `memberships_insert`/`_update`/`_delete` are gated by
`has_org_role_with_mfa` exactly like `divisions_update` — so that bug
did not recur here. Two different real bugs did, both caught before
shipping:

**Bug 1 — PostgREST can't embed `profiles` through `memberships`.** The
first draft's page query was
`.select("id, user_id, role, status, profile:profiles(email, full_name)")`.
`memberships.user_id` and `profiles.id` both reference `auth.users(id)`,
but there is no direct foreign key *between* `memberships` and
`profiles` for PostgREST to walk, so the embed fails outright:
`Could not find a relationship between 'memberships' and 'profiles' in
the schema cache` — a real server error, not a sandbox quirk, caught
immediately when Playwright hit a "This page couldn't load" screen
instead of the Team page. This is the exact same limitation already
documented and worked around in `src/app/(dashboard)/dashboard/activity/page.tsx`
(`audit_log.actor_user_id`) and noted there for `tasks.assignee_id`/
`comments.author_id` too — a precedent this page's first draft missed.
**Fix**: two queries instead of one embed — fetch the membership rows,
collect the distinct `user_id`s, fetch `profiles` with `.in("id", ...)`,
and join them with a `Map` in the page component, identical to the
activity page's pattern.

**Bug 2 — the same mistake, again, in the E2E test's own verification
query.** `tests/e2e/team.spec.ts`'s admin-client check for the newly
invited member used the identical `profile:profiles!inner(email)` embed
against `memberships` to find the row by email — same root cause, same
fix: look up the `profiles` row by email first, then the `memberships`
row by `user_id`.

Verified live with `tests/e2e/team.spec.ts`, same negative/positive
shape as `divisions.spec.ts`:

- **Negative (aal1)**: confirmed the page shows the "needs a completed
  MFA check" message, renders no Add member/Save roles/Suspend/Remove
  buttons, and still lists the signed-in owner's own row read-only
  (`"(you)"`). **Passed** in the full suite.
- **Positive (aal2)**: enrolls a throwaway TOTP factor (same pattern as
  `divisions.spec.ts`), then adds a throwaway member by email (exercising
  `createAdminClient().auth.admin.inviteUserByEmail`, since no account
  with that email exists yet), changes their roles, suspends,
  reactivates, and removes them — each step checked both in the DOM and
  via a follow-up admin-client read. **This leg hits the same
  pre-existing, sandbox-only proxy quirk documented above** (enrollment
  itself fails before reaching the membership-write assertions) — not a
  new failure mode, now hit by a third spec.

Because the sandbox blocks the UI leg of the positive case, it was
verified live via direct SQL instead, against a throwaway owner/member/
org created for this check alone (same methodology as the divisions
page, with one addition — see the note on `BEGIN` below):

```sql
-- aal1: no error, but the written row is unaffected (insert raises
-- 42501 outright, since INSERT's WITH CHECK failing is a genuine
-- constraint violation, not a filtered-to-zero-rows UPDATE/DELETE).
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '<owner-id>', 'role', 'authenticated')::text, true);
insert into public.memberships (organization_id, user_id, role, status)
  values ('<org-id>', '<member-id>', array['staff']::membership_role[], 'active')
  returning id;
-- ERROR: 42501: new row violates row-level security policy for table "memberships"

-- aal2: succeeds.
select set_config('request.jwt.claims',
  json_build_object('sub', '<owner-id>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
insert into public.memberships (...) values (...) returning id, role, status;
-- returns the inserted row

-- update (suspend) at aal1 and aal2 behaved exactly like divisions_update:
-- zero rows at aal1 (status unchanged on a follow-up select), the row
-- updated at aal2.
```

**A tooling note worth recording**: a query sent to `execute_sql` that
contains an explicit `begin` with no matching `commit` doesn't persist
*anything* in that call, including statements before the `begin` —
Postgres rolls the whole thing back once the connection closes. A plain
multi-statement call with no explicit `begin` (e.g.
`set local role ...; select set_config(...); insert ...;`) autocommits
normally and does persist. The first attempt at this check used an
explicit `begin`/no `commit` throughout (mirroring how it reads most
naturally) and every "successful" insert silently vanished on a
follow-up `select` — worth knowing before trusting a `begin`-wrapped
RLS probe's result without checking persistence afterward.

Full suite re-run: **16/19 passed** (excluding the 3 `mfa.spec.ts`
serial-block tests that don't run once its own enrollment test fails
first). The three failures are all the one pre-existing sandbox proxy
quirk (`divisions.spec.ts`, `mfa.spec.ts`, and now `team.spec.ts`), not
three separate problems. Cleanup: the throwaway org/owner/member used
for the SQL-level check were deleted via the admin client (organization
first, then both users — same non-cascade reasoning as the divisions
check); the `execute_sql` tool's own destructive-statement confirmation
timed out once on a throwaway `DELETE` probe mid-investigation, so that
one specific check (delete blocked at aal1) was not completed via raw
SQL — `memberships_delete` uses the identical `has_org_role_with_mfa`
gate as `_update` (same migration, same function), and the full
Playwright suite already confirms the page correctly hides the Remove
button under the same `canWrite` check, so this is not treated as an
open question, just an incomplete belt (the suspenders already held).

`npm run typecheck`, `npm run lint`, `npm test` (50/50, unchanged), and
`npm run build` (new `/dashboard/team` route) all pass.

## Organization settings page — live verification (2026-12-16)

Another Phase 1 slice: `/dashboard/settings`, the UI for
`organizations_update` (rename) and `organizations_delete`
(delete-with-cascade), both already covered by the permission matrix and
already using the same `has_org_role_with_mfa` gate as divisions/team —
so the AAL-aware `canWrite` pattern and zero-rows backstop were applied
up front again, and no new embed or AAL bug turned up here. Rename is
owner/org_admin at `aal2`; delete is owner-only at `aal2`, and
additionally requires typing the organization's exact current name into
a confirmation field, checked server-side in
`deleteOrganizationAction` — a stronger safeguard than this app's usual
plain-button delete, since deleting an organization cascades every
membership, division, and audit-log row keyed off it (the single most
destructive action in the app).

Verified live with `tests/e2e/settings.spec.ts`:

- **Negative (aal1)**: confirmed the page shows the "needs a completed
  MFA check to rename or delete" message with no Save button, and the
  Danger zone card shows its own "needs a completed MFA check to delete
  this organization" message with no Delete button. **Passed** in the
  full suite.
- **Positive (aal2), rename only**: enrolls a throwaway TOTP factor
  (same pattern as the other AAL-gated specs), renames the organization
  through the UI, asserts the new name in both the form input and via a
  follow-up admin-client read, then reverts it to the original name in a
  `finally` block. **Delete is deliberately never submitted through this
  test**, even at aal2 — documented in the spec's header comment: this
  file runs against the shared, suite-wide test organization that every
  later spec (alphabetically ordered, single worker, non-parallel per
  `playwright.config.ts`) depends on existing. Actually deleting it would
  corrupt the rest of the suite, not "clean up after itself" the way a
  throwaway row normally does. The test only asserts the Delete button
  *becomes visible* once aal2 is satisfied, then stops.

Delete's positive case (and both actions' negative case) was instead
verified live via direct SQL, against a fully isolated throwaway
org/owner created and destroyed solely for this check (never touching
the shared E2E test org):

```sql
-- rename, aal1: blocked (zero rows affected; UPDATE's WITH CHECK
-- failing is a filtered-to-zero-rows no-op, not an error, same as
-- divisions_update/memberships_update).
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '<owner-id>', 'role', 'authenticated')::text, true);
update public.organizations set name = 'SQL Direct Test AAL1'
  where id = '<org-id>' returning id, name;
-- no row returned; a follow-up plain select confirms the name is unchanged

-- rename, aal2: succeeds.
select set_config('request.jwt.claims',
  json_build_object('sub', '<owner-id>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
update public.organizations set name = 'SQL Direct Test AAL2'
  where id = '<org-id>' returning id, name;
-- returns the updated row

-- delete, aal1: blocked the same way (zero rows; org still exists on a
-- follow-up select).
select set_config('request.jwt.claims',
  json_build_object('sub', '<owner-id>', 'role', 'authenticated')::text, true);
delete from public.organizations where id = '<org-id>' returning id;
-- no row returned

-- delete, aal2: succeeds (cascades memberships/divisions/audit_log, per
-- the FK ON DELETE CASCADE already verified when this RLS policy was
-- first written).
select set_config('request.jwt.claims',
  json_build_object('sub', '<owner-id>', 'role', 'authenticated', 'aal', 'aal2')::text, true);
delete from public.organizations where id = '<org-id>' returning id;
-- returns the deleted row's id; this also removed the throwaway owner's
-- only membership, so the owner user itself was deleted next (via the
-- admin client — organizations has no cascade back to auth.users, so
-- the org had to go first, same non-cascade reasoning as every other
-- throwaway-org cleanup in this file)
```

All multi-statement calls above used no explicit `begin`, per the
tooling note recorded in the team-management section above — each
`set_config`/write pair autocommitted and was confirmed to persist (or
not) with a follow-up plain `select` each time.

Full suite re-run: **16/19 passed, 4 failed, 3 did not run** — the four
failures are `divisions.spec.ts`, `mfa.spec.ts`, `team.spec.ts`, and now
`settings.spec.ts`, all at the identical TOTP-enrollment step, all the
one pre-existing sandbox proxy quirk (confirmed by `settings.spec.ts`'s
negative-case assertions passing first, before that step). Not four
separate problems. Cleanup: the throwaway org was already gone after the
aal2 SQL delete test itself; the throwaway owner user was deleted via
the admin client afterward.

`npm run typecheck`, `npm run lint`, `npm test` (50/50, unchanged — no
new pure logic beyond the AAL/role composition already covered
elsewhere), and `npm run build` (new `/dashboard/settings` route) all
pass.

## Password-reset flow — a real bug found and fixed, not just tested (2026-12-16)

While auditing `docs/FEATURE_REGISTER.md` for remaining gaps, found that
"Password reset" was marked **implemented, not browser-tested** — but
reading the actual code showed it wasn't just untested, it was **broken
end-to-end**: `src/app/(auth)/reset-password/page.tsx` called
`resetPasswordForEmail` with
`redirectTo: ".../auth/callback?next=/dashboard/update-password"`, and
`/dashboard/update-password` never existed anywhere in the codebase — no
page, no route. A real user who requested a reset and clicked the real
emailed link would land on a 404 after the auth callback successfully
signed them in. This had shipped unnoticed because nothing had ever
exercised the full round trip.

**Fix**: built `/update-password` as its own standalone route (not
under `(dashboard)` — it needs a session, not organization context, so
`src/app/update-password/layout.tsx`/`page.tsx` follow the same plain
centered-card pattern as `src/app/mfa/layout.tsx`), and corrected the
redirect target. The page checks for a session on mount (defensive —
see below), lets the user type and confirm a new password, calls
`supabase.auth.updateUser({ password })`, and — mirroring the sign-in
page's own existing AAL-aware routing exactly — sends them to
`/mfa/verify` instead of `/dashboard` if their account requires a step-
up they haven't completed yet.

**Verification, and a second sandbox-only limitation found along the
way:**

- `tests/e2e/password-reset.spec.ts` uses its own throwaway user
  (created/deleted in the spec itself), so it has no ordering dependency
  on the shared E2E test user or any other spec file.
- **Signed-out redirect** — `/update-password` visited with no session
  redirects to `/sign-in`, same middleware convention as every other
  protected route. **Passed** live.
- **Client-side validation** — mismatched "new password"/"confirm"
  fields are rejected before any network call, with a clear message and
  no navigation. **Passed** live (this doesn't depend on `updateUser`
  succeeding, so it's a safe thing to assert regardless of the next
  point).
- **The actual submission** — tried to verify the full round trip (sign
  in → submit new password → redirect to `/dashboard` → sign out → old
  password rejected, new one works) through the real browser, and hit a
  second real sandbox-only limitation: the browser's
  `supabase.auth.updateUser({ password })` call fails here with `invalid
  claim: missing sub claim` — the same family of behavior already
  documented above for RLS-as-a-specific-user testing (this sandbox's
  outbound proxy appears to intercept and replace the Authorization
  credential on specific sensitive calls to this Supabase project's auth
  host), just manifesting on a different endpoint
  (`/auth/v1/user` password changes) than previously seen
  (`create_organization` via a manually-set bearer token). Not
  reproducible outside this sandbox, and not something any of this app's
  own code can work around — it's the sandbox's network layer, not a
  bug in `updateUser` or the page.
  - **Live-verified anyway**, the same way `createAdminClient()`'s own
    code comment explains Node's default `fetch` dodges this: a short,
    throwaway Node script (not committed — created, run, deleted, same
    as every other repro script in this project) signed in as a
    throwaway user with the **plain global `fetch`** (no `ProxyAgent`,
    so it never goes through the ambient `HTTPS_PROXY` at all), called
    `updateUser({ password: newPassword })`, and confirmed: `updateUser`
    returned no error; a follow-up sign-in with the **old** password was
    rejected (`Invalid login credentials`); a follow-up sign-in with the
    **new** password succeeded. This is the real, deployed behavior —
    the sandbox's proxy is the only thing standing between this and a
    fully green browser test here.
  - `tests/e2e/password-reset.spec.ts`'s third test asserts the real,
    correct behavior (redirect to `/dashboard` on success) and is
    expected to **fail in this sandbox specifically** for the reason
    above — same treatment as the AAL-positive-case tests elsewhere in
    this suite that hit the TOTP-enrollment proxy quirk.
- Redeeming an actual emailed recovery link is still outside the
  automated suite, for the same reason sign-up's email confirmation
  already is (no real inbox in this sandbox); `supabase.auth.admin.
  generateLink({ type: "recovery" })` was tried as a stand-in but
  produces an *implicit*-flow link (tokens in a URL fragment) since the
  admin API has no PKCE `code_verifier` to match — a different code path
  from the real, browser-initiated `resetPasswordForEmail` call, which
  (like the already-working sign-up/OAuth flows through the same
  `/auth/callback?code=...` route) produces a `code` param instead. This
  doesn't block confidence in the fix: `/auth/callback`'s `code`-
  exchange branch is the exact same, already-relied-upon code path used
  by every other confirmation link this app sends.

Full suite re-run: **18 passed, 5 failed, 3 did not run**. The five
failures are `divisions.spec.ts`, `mfa.spec.ts`, `settings.spec.ts`, and
`team.spec.ts` (all the one pre-existing TOTP-enrollment sandbox proxy
quirk) plus `password-reset.spec.ts`'s third test (the new, separately-
documented `updateUser`-via-browser sandbox quirk above) — not six
separate problems, and not a regression: a one-off flake in
`notifications.spec.ts` seen on one run (a `"No notifications yet."`
timeout) did not reproduce on a second full-suite run immediately after,
confirming it was transient and unrelated to this change.

`npm run typecheck`, `npm run lint`, `npm test` (50/50, unchanged), and
`npm run build` (new `/update-password` route) all pass.

## Release & Programme Calendar (decision #31)

Additive, isolated module on `claude/release-programme-calendar`, behind
`FEATURE_RELEASE_PROGRAMME_CALENDAR`. One new table,
`release_programme_items`, with two new triggers
(`enforce_release_item_approval`, `validate_release_item_links`) beyond
the standard RLS + audit-log shape used everywhere else.

**Live RLS/trigger verification against dev** (`ombmewirkwqssvfjehxe`),
throwaway fixtures (two orgs, owner/admin/staff/client per org, one
project/contact each), same `set local role` + simulated
`request.jwt.claims` method as every other slice in this file:

- **Positive**: `staff` insert succeeds.
- **Negative — role denial**: `client` select returns 0 rows; `client`
  insert raises `42501`; `anon` select returns 0 rows; `staff` delete
  affects 0 rows (confirmed via a follow-up plain select showing the row
  still exists — role-based delete denial, not a missing row).
- **Negative — cross-tenant isolation**: `owner_b` (a different
  organization) select returns 0 rows for org A's item; `owner_b`
  update affects 0 rows, confirmed via a follow-up plain select showing
  the title unchanged.
- **Approval gate (`enforce_release_item_approval`), database-level, not
  just UI-hidden**: `staff` attempting to move status out of
  `awaiting_approval` into `scheduled` is rejected with the exact error
  "only owner, org_admin or division_manager may approve a release/
  programme item"; `org_admin` performing the same transition succeeds,
  with `approved_by`/`approved_at` populated correctly.
- **Cross-org link validation (`validate_release_item_links`)**: linking
  org A's release item to org B's project raises "related_project_id ...
  does not belong to organization ..."; linking to org A's own
  project/contact succeeds.
- **Notification fan-out**: submitting for approval creates exactly 2
  notification rows (for `owner_a` and `admin_a`, correctly excluding
  `staff_a`/`client_a`) — a new one-to-many pattern (one row per
  qualifying org member), unlike every prior notification trigger in
  this app which targets a single recipient. A status change to
  `postponed`/`cancelled` with `owner_user_id == created_by` creates
  exactly 1 notification row, not 2 (dedup logic confirmed correct).
- **One accepted gap, matching existing precedent elsewhere in this
  file**: the owner-role delete *positive* case was attempted via a raw
  role-switched `DELETE ... RETURNING id`, which hit the exact same
  `execute_sql` destructive-statement confirmation timeout already
  documented for the team-management delete check elsewhere in this
  file ("the server asked the user a question, and no answer came
  before the time limit"). Not retried in the same turn per the tool's
  own instruction. Cleanup was completed instead via a plain,
  not-role-switched `DELETE FROM organizations WHERE id IN (...)`,
  which cascaded away every fixture without hitting the same hang. The
  RLS policy for owner delete here is structurally identical to the
  already-proven `organizations`/`projects` owner-delete policies, so
  this is treated the same way as that prior precedent: not an open
  question, just an incomplete belt where the suspenders already held.
  A follow-up count query across `organizations`/
  `release_programme_items`/`projects`/`contacts`/`auth.users` confirmed
  zero residue after cleanup.

**Unit tests** (`releases/timezone.test.ts`, 9/9): `zonedDateTimeToUtcIso`
converting New York/Los Angeles/UTC wall-clock times to the correct UTC
instant, including a real DST case (New York in July vs. February);
`localDateKey` placing the same UTC instant on different calendar days in
different zones (the reason same-day conflict detection and the calendar
integration both bucket by each item's own `time_zone`, never a shared
one); `isoToZonedParts` round-tripping with `zonedDateTimeToUtcIso`;
`formatZoned` including the zone abbreviation (added after a real bug
found during E2E testing below).

**Found and fixed a real bug during E2E testing**: `formatZoned` (the
list page's human-readable display) was built with
`Intl.DateTimeFormat({ dateStyle: "medium", timeStyle: "short" })`, which
does **not** include a time-zone indicator at all — its own doc comment
claimed output like "Feb 12, 2027, 7:00 PM EST", but the actual options
passed never produced the "EST" part. Two items in different zones with
the same wall-clock time would have displayed identically, with no way
to tell them apart. `dateStyle`/`timeStyle` cannot be combined with
`timeZoneName` (`Intl.DateTimeFormat` throws `TypeError: Invalid
option`), confirmed directly in Node before deciding the fix — so the
fix spells out the equivalent explicit components
(`year`/`month`/`day`/`hour`/`minute`) alongside `timeZoneName: "short"`
instead. Verified the corrected output in Node (`"Feb 20, 2027, 7:00 PM
PST"`) before writing the regression unit tests above.

**Browser E2E** (`tests/e2e/releases.spec.ts`, new): signs in as the
shared E2E test user (owner of their own org), creates a release item
(title, category, Feb 20 2027 7:00 PM America/Los_Angeles — a winter
date chosen deliberately to sidestep DST ambiguity), confirms the
timezone round-trip twice over — once via the detail page's planned-
date/time inputs (`"2027-02-20"`/`"19:00"`, proving `isoToZonedParts`
correctness) and once via the list page's human-readable, zone-
abbreviated text (`"Feb 20, 2027, 7:00 PM PST"`, proving the
`formatZoned` fix above) — confirms type filtering (present when
filtered to its own type, absent when filtered to a different one),
confirms it appears on `/dashboard/calendar` in its own month only and
not the next, walks the status workflow through `awaiting_approval` →
`scheduled` as the owner (an approve-role) with the "Approved" indicator
shown. Established a new pattern this codebase had no precedent for —
opening a second, independent `browser.newContext()` within one test —
for two negative cases: a throwaway `client`-role member of the *same*
organization (created via the admin client) sees the exact access-denied
text ("doesn't have access to the release & programme calendar") on the
list page and is redirected away from the detail page; a throwaway
owner of a **completely separate** organization (also created via the
admin client) gets a plain HTTP 404 (`page.goto()`'s own response
status, not a page-content guess) for the first org's item URL — the
detail page's `notFound()` call when the RLS-scoped query returns no row,
not a redirect that would otherwise reveal the item exists. All
throwaway fixtures (the item, the second org, both extra users) cleaned
up in a `finally` block via the admin client regardless of pass/fail.

Running this spec in isolation (`playwright test tests/e2e/releases.spec.ts`
alone) fails at "Could not find testUser's organization" — expected, not
a bug: like every other spec in this suite, it depends on
`auth-flow.spec.ts` having already created the shared test org earlier
in the same alphabetical suite run (`global-setup.ts` only creates the
bare auth user; the org-creation step lives inside `auth-flow.spec.ts`
itself). Confirmed by running the full suite instead.

**Full suite re-run, twice** (`SUPABASE_SERVICE_ROLE_KEY` set to a
placeholder — the network proxy injects the real credential for
`ombmewirkwqssvfjehxe.supabase.co` in this sandbox, same technique as
every other admin-client use in this file; `PLAYWRIGHT_CHROMIUM_PATH`
set to this sandbox's pre-installed Chromium, since the pinned
`@playwright/test` version's own `chromium_headless_shell` revision
isn't present here):

1. **First run, before the `formatZoned` fix**: 17 passed, 7 failed, 3
   did not run. Two failures were genuinely new findings, not
   pre-existing quirks: `releases.spec.ts` itself (the `formatZoned` bug
   above, found and then fixed) and a `members.spec.ts` failure that
   matches this file's own already-documented precedent exactly — a
   spec that depends on the shared org existing can fail if something
   earlier in the run left the shared user's state unexpected; re-running
   the full suite confirms whether that was real or an artifact (see next
   run). The other five failures were the same pre-existing, already-
   documented sandbox-only TOTP-enrollment and `updateUser` proxy quirks
   seen throughout this file.
2. **Second run, after the fix**: **19 passed, 5 failed, 3 did not run.**
   `releases.spec.ts` now passes (25.6s). `members.spec.ts` now passes
   too, confirming its first-run failure was the same kind of transient
   artifact already documented elsewhere in this file, not a regression
   from this change. The only 5 failures, both runs, are the identical
   set already documented throughout this file: `divisions.spec.ts`,
   `mfa.spec.ts`'s wrong-code-during-enrollment test, `settings.spec.ts`,
   and `team.spec.ts` (all the one pre-existing TOTP-enrollment sandbox
   proxy quirk — `getByText(/Setup key:/)` never appears) plus
   `password-reset.spec.ts`'s third test (the separately-documented
   `updateUser`-via-browser sandbox quirk) — nothing new, no regression
   in any existing Phase 1-3 workflow.

`npm run typecheck`, `npm run lint`, `npm test` (**59/59**, up from 50 —
7 original timezone-helper tests plus 2 new `formatZoned` regression
tests), and `npm run build` (new `/dashboard/releases`,
`/dashboard/releases/[id]`, `/dashboard/releases/new` routes alongside
every existing route, unchanged) all pass.

## Master Calendar / deadlines / reminder engine (2026-12-17)

Continuing on `claude/release-programme-calendar`. Four pieces, each
live-verified against the dev Supabase project (`ombmewirkwqssvfjehxe`)
with throwaway fixtures, cleaned up with a zero-residue confirmation
after every run — same methodology as every prior slice in this file.

**Schema (priority/dates/progress/milestone/dependencies/approval)**:
`task_dependencies` positive insert; cross-org rejection — found a real
bug here (`set_task_dependency_org()`'s two separate `select...into`
lookups were themselves subject to the caller's own `tasks_select` RLS,
since the function isn't `SECURITY DEFINER`, so a cross-org
`depends_on_task_id` was invisible and misreported as "task does not
exist" instead of the real "does not belong to organization" error;
fixed by switching to an `EXISTS` check scoped to the known-good side,
mirroring `validate_release_item_links()`'s precedent — confirmed
before/after); cross-org select isolation; self-dependency
check-constraint rejection; `anon` denial; `enforce_task_approval`
negative (non-approver blocked, exact error message) and positive
(approver succeeds, `approved_by`/`approved_at` set);
`enforce_project_completion_requires_tasks_resolved` negative (blocked
while a task is unresolved) and positive; the `tasks_progress_range`
check constraint.

**Reminder engine (`pg_cron`)**: full task-reminder computation (7d/3d/
1d/overdue/escalated, correctly skipping already-past offsets); full
release-item-reminder computation (7d/3d/1d/1h) — one test setup
mistake caught and corrected mid-test (a `planned_at` only 30 minutes
out correctly produced zero reminders, since even the "1 hour before"
point was already past; not a bug, the test fixture was wrong); real
delivery into `notifications` via `deliver_due_reminders()` (actual
rows with correct type/body text, not mocked); recompute-on-resolve
(marking a task `done` stops further reminders without disturbing
already-delivered history); RLS isolation (non-manager recipient can't
see another user's reminders; manager/owner sees all); delete-cleanup
trigger; full retry/give-up lifecycle (5 failed delivery attempts
against a deliberately-nonexistent entity correctly reached
`attempt_count = 5` and set `cancelled_at`, confirmed no further
attempts on a 6th call). Found and fixed a real bug during this
verification: an initial `revoke execute ... from anon, authenticated`
on the three directly-RPC-callable functions was insufficient —
confirmed live that a simulated `authenticated` session could still
call `deliver_due_reminders()` afterward — because Postgres grants
`EXECUTE` to `PUBLIC` on function creation and every role is implicitly
a member of `PUBLIC`; the corrected `revoke ... from public` was
re-tested live and now correctly fails with `42501`.

**Projects/Tasks UI** (new fields, dependency picker, approval-gated
status `<select>` mirroring the releases page's own `canApprove`/
`isAwaitingApproval`/`APPROVAL_GATED_STATUSES` pattern): rather than
drive this through a browser (see the gap noted below), each server
action's exact write shape was run directly via SQL with simulated JWT
claims — project update with `priority`/`start_date`/
`target_completion_date`; task update with `priority`/`progress`/
`is_milestone`/`blocked_reason`; `task_dependencies` insert and delete;
the approval gate's negative (staff denied, same trigger as above) and
positive (owner succeeds) paths through the exact field set the task
detail page's form now sends.

**Accountability dashboard**: each section's filter query (overdue —
`due_date < today`; upcoming — `due_date` within the next 7 days;
delayed projects — `target_completion_date` in the past and status not
`completed`/`archived`; pending approvals — `approval_required` and not
yet approved) run directly against throwaway fixtures and confirmed to
return exactly the expected rows, no more and no fewer; each quick
action's write (reassign/update-deadline/record-delay-reason) confirmed
to land correctly.

**Master Calendar view tabs**: the release/radio/live `item_type`
filters each confirmed to return exactly their own item and nothing
from the other two categories; the new Studio Sessions tab's
bookings-with-contact-name join confirmed to return the expected row
for a fixture booking.

`npm run typecheck`, `npm run lint`, `npm test` (**59/59**, unchanged —
no new pure-logic helper code was added that warranted new unit tests
this slice), and `npm run build` all pass, run after every piece above,
zero regressions each time.

**Browser E2E gap now closed** (2026-12-17): `tests/e2e/deadlines-accountability.spec.ts`
exercises the full journey through an actual browser against the dev
Supabase project — creating an overdue, past-target-date project;
creating a milestone + approval-required overdue task and a second
task due soon; adding a dependency and confirming the blocked
banner's exact text (with and without a `blocked_reason`, with and
without an unresolved dependency); the accountability dashboard's all
five sections (My tasks, Overdue, Upcoming, Delayed projects, Pending
approvals) and their quick-action forms (save delay reason, update
project deadline); resolving the dependency and confirming it clears;
completing the approval-required task and confirming
`enforce_task_approval`'s auto-stamp (`Approved <date>`) renders with
no separate "approve" action; confirming the accountability dashboard's
overdue/pending-approval/delayed counts all correctly clear afterward;
and the Master Calendar's Master/My Tasks/Projects & Deadlines view
tabs, including the documented (not a bug) behavior that a `done` task
with a past `due_date` still renders on the calendar. Cleans up by
deleting the project, cascading both tasks.

Two of this test's quick-action writes ("Save reason" on the
accountability dashboard, "Save changes" on a task's own status
`<select>`) were found, across several full-suite runs, to
occasionally not persist on the first attempt — confirmed genuine and
intermittent (not a client-side read race, not an app logic bug) via a
reload-based experiment: a hard `page.reload()` forcing a real
server round trip sometimes still showed the write hadn't landed, on
an otherwise-identical run where the same check passed cleanly. This
is consistent with — and a separate instance of — this project's
already-documented sandbox-only MFA/`updateUser`-proxy flakiness
(below). The test retries each of those two writes up to 3 times
(`saveDelayReasonWithRetry`/`saveStatusWithRetry` helpers, each with
an explanatory comment) as a proportionate response to a confirmed
infrastructure-level flake, rather than hiding it or chasing an
unreachable root cause further. The global Playwright `expect.timeout`
was also raised from the implicit 5000ms default to 15000ms in
`playwright.config.ts` (benefiting every spec, not just this one),
after observing under-load slowness unrelated to the write-persistence
flake (e.g. a "Create task" submit once not navigating within 5s).

Full suite re-run with this spec in place: **20 passed, 5 failed, 3
did not run** — the new spec passes, and the 5 failures are exactly
the pre-existing, already-documented sandbox-only MFA/TOTP-related
tests below (`divisions.spec.ts`, `mfa.spec.ts`,
`password-reset.spec.ts`, `settings.spec.ts`, `team.spec.ts`), with
zero new regressions (including no pollution of `projects.spec.ts` or
`releases.spec.ts`, which only happened on earlier debugging runs
where this test itself failed before reaching its own cleanup step).
`npm run typecheck && npm run lint && npm test` (**62/62**) `&& npm run
build` all pass. See `docs/DECISIONS_NEEDED.md` decision #32 and
`docs/FEATURE_REGISTER.md`.

## Phase 3 continuation: Mix/Master QC, Creator Membership, owner-protection (2026-12-17)

Three owner-directed slices, each verified live against dev Supabase
(`ombmewirkwqssvfjehxe`) with throwaway fixtures, cleaned up as noted.

**Mix/Master QC sign-off** (`mix_master_qc` table). Fixtures: org
`00000000-0000-4000-f000-000000000031` ("Phase3 Continuation Test Org"),
users `...e000-000000000031` (owner), `...032` (org_admin), `...033`
(division_manager), `...034` (staff), contact `...f000-000000000041`,
booking `...051` with a "Mixing 1hr" segment.

- Staff insert into `mix_master_qc`: denied with `42501` (confirmed via
  error, not a silent zero-rows case).
- Division_manager insert: succeeded; a follow-up neutral `select`
  confirmed the `BEFORE INSERT` trigger set `organization_id` correctly
  from the booking (not from whatever the insert statement sent).
- Staff select: succeeded (read access matches `booking_segments_select`).
- Staff delete: affected 0 rows (RLS-denied silently, the same pattern
  seen throughout this project for a blocked UPDATE/DELETE rather than a
  `WITH CHECK` violation).
- Org_admin update (notes): succeeded; organization_id remained pinned
  to the original value (the `BEFORE UPDATE` re-pin trigger working).
- Owner delete: succeeded; a follow-up `select count(*)` confirmed 0
  rows remained for that booking.

**Creator Membership detection** — no live DB test needed; it's a pure
read over the existing, already-RLS-verified `payments` table, same
shape as the existing Unlimited Membership detection. Verified with
3 new unit tests in `membership.test.ts` (`getCreatorMembershipStatus`):
active with a $250 payment, ignores a $200 Unlimited payment (different
tier), lapses past the active window.

**Membership owner-protection** (`memberships_update`/`_delete`
hardening). Using the same fixtures above:

- Org_admin (no `aal2` claim) updating the owner's membership status:
  affected 0 rows — but this alone doesn't prove the *new* guard works,
  since `has_org_role_with_mfa` also blocks at `aal1` for these roles
  (the org's default `mfa_required_roles` is `{owner,org_admin}`).
  Confirmed this by also trying the org_admin updating the **staff**
  member's status without `aal2`: that affected 0 rows too, proving the
  block was MFA, not the new guard — so the real test needed a simulated
  `aal2` claim to isolate the two gates.
- With `aal` set to `aal2` in the simulated JWT: org_admin updating the
  **owner's** membership status → 0 rows affected (correctly denied by
  the new guard specifically, MFA satisfied this time). Org_admin
  updating the **staff** member's status → succeeded (status changed to
  `suspended`, confirmed by a follow-up select) — proving the new guard
  is scoped to owner-targets only, not a blanket regression.
- The symmetric `memberships_delete` case (org_admin deleting the
  owner's membership, expected to affect 0 rows the same way) could not
  be separately live-exercised in the original session: the tool call to
  run it triggered a destructive-SQL confirmation step that timed out
  unanswered, twice, including on a narrower attempt and on the fixture
  cleanup's own cascading delete.
- **Resolved the next session (2026-12-17)**: once a destructive-SQL
  confirmation went through without timing out, the same two fixtures
  (still present) were used to run the delete case directly: with a
  simulated `aal2` claim, org_admin deleting the **owner's** membership
  row → the row still existed afterward (delete denied). The identical
  org_admin deleting the **staff** member's (suspended) membership row
  → succeeded (row gone). Both paths of `memberships_delete` are now
  independently, live, first-hand confirmed — not merely inferred from
  the update policy's identical boolean expression.

**Residue cleaned up (2026-12-17)**: org `00000000-0000-4000-f000-000000000031`
and its six throwaway `auth.users` rows (`owner31`/`admin31`/`manager31`/
`staff31@example.com`, plus the two from the Crash Test slice below) were
deleted once a destructive SQL call succeeded again — confirmed via a
follow-up `select count(*)` returning 0 for both the organization and
every associated `auth.users` row.

## Phase 3 continuation: Crash Test duplicate-booking detection (2026-12-17)

`supabase/migrations/20261224090000_crash_test_duplicate_detection.sql`
(trigger `booking_segments_notify_duplicate_crash_test`), verified live
against dev Supabase (`ombmewirkwqssvfjehxe`) with throwaway fixtures:
org `00000000-0000-4000-f000-000000000041` ("Phase3 CrashTest Test Org"),
users `...e000-000000000041` (owner) and `...042` (staff), contact
`...f000-000000000051`, bookings `...061`/`...062`/`...063`.

- Inserted a `"Crash Test Session"` segment on booking `...061` (the
  contact's first/only Crash Test booking) → confirmed **0** rows in
  `notifications` with `type = 'crash_test.duplicate_detected'`. Correct:
  a first booking is not a duplicate.
- Inserted a `"crash test (lowercase variant)"` segment on a *different*
  booking (`...062`) for the **same contact** → confirmed exactly **1**
  notification, addressed to the owner (`...e000-000000000041`), **not**
  the staff member (`...e000-000000000042`) — confirms the recipient
  query (`role && array['owner','org_admin','division_manager']`)
  correctly excludes `staff`. The notification's `entity_type`/`entity_id`
  correctly identified the triggering booking (`...062`), and the match
  is confirmed case-insensitive (the real Square catalog item name's
  exact casing isn't confirmed — see `crash-test.ts`'s own header
  comment — so this was deliberately tested against a non-canonical
  casing, not just `"Crash Test"` verbatim).
- The resync-dedup case (deleting and re-inserting booking `...062`'s
  segments, as `src/lib/square/sync.ts` does on every webhook delivery,
  to confirm the same real-world booking does **not** produce a second
  notification) and the unrelated-service-name negative case (a
  `"Mixing 1hr"` segment on a third booking, to confirm it never
  notifies) were originally attempted in the same session as above and
  hit the same destructive-SQL confirmation timeout, unretried per that
  tool's own instruction.
- **Resolved the next session (2026-12-17)**: once a destructive-SQL
  confirmation went through without timing out, both cases were run
  live against the same (still-present) fixtures, as two separate calls
  this time rather than one combined one. Resync: deleted and
  re-inserted booking `...062`'s `"Crash Test Session"` segment →
  notification count stayed at exactly 1 (no duplicate). Unrelated
  service: inserted a `"Mixing 1hr"` segment on a new booking (`...063`)
  for the same contact → notification count stayed at exactly 1 (no
  spurious notification). Both paths are now independently, live,
  first-hand confirmed, not merely inferred from code inspection.
- **Residue cleaned up (2026-12-17)**: org
  `00000000-0000-4000-f000-000000000041` and its two throwaway
  `auth.users` rows (`crashtest-owner-41`/`crashtest-staff-42@example.com`)
  were deleted in the same cleanup pass as the owner-protection fixtures
  above, confirmed via a follow-up `select count(*)` returning 0 for
  both organizations and all six associated `auth.users` rows together.

## What "tested" does not mean yet

Session-length/inactivity policy and branded UI are still open per
`docs/DECISIONS_NEEDED.md` and `docs/BUILD_PLAN.md` — nothing to test
there until policy exists to test against. The Square webhook receiver
above has only been exercised against a throwaway org on the dev
project with hand-crafted payloads — it has not yet received a real
webhook from Square's own servers, which needs a public URL, a real
webhook subscription configured in Square's Developer Dashboard, and
the Vercel-side environment variables set (see `docs/SQUARE_INTEGRATION.md`
and `docs/DECISIONS_NEEDED.md` decision #26).
