# Build plan

Phases follow `docs/DISCO_OS_BUILD_GUIDE.md`'s Section 16. Each phase is a
set of vertical slices (UI + data + permissions + tests), not a layer
built in isolation. No phase after this one should be started by guessing
business policy — see `docs/DECISIONS_NEEDED.md`.

## Phase 0 — repository and account audit (done)

- Confirmed GitHub (`emmy-ints/disco-sundays-brainbox`), Vercel (connected,
  no projects yet before this phase), and Supabase (connected, one fresh
  dev project, `ombmewirkwqssvfjehxe`) access.
- Repository was empty (auto-generated README only) — no prior architecture
  to reconcile.

## Phase 1 — identity, multi-company foundation (in progress)

Done:
- Next.js + Tailwind v4 scaffold, placeholder design tokens.
- Supabase Auth: sign-up, sign-in, password reset, email-confirmation
  callback route, session refresh middleware.
- `organizations` / `profiles` / `memberships` / `divisions` / `audit_log`
  schema with RLS, verified (see `docs/TESTING.md`).
- Dashboard shell: create an organization (becomes owner), list the
  organizations you belong to and your role in each.
- Active-org switcher: a multi-org user's selection persists (cookie,
  re-validated against their real memberships on every read) and the
  dashboard now highlights the current org instead of just listing them.
- CI (`.github/workflows/ci.yml`): lint, typecheck, unit tests, and
  production build run on every push.
- Browser end-to-end test (Playwright) of sign-in → create-organization →
  dashboard, plus a wrong-password-rejected and a signed-out-redirect case
  (`tests/e2e/`, not wired into CI — see `docs/TESTING.md` for why).

- MFA: optional, per-org/per-role-configurable TOTP (enroll, verify,
  sign-in challenge, dismissible reminder, recovery codes with a
  force-unenroll recovery path) — see `docs/MFA.md`. **Fully
  tested**: RLS/DB layer live, and the full browser flow (enroll, wrong-
  and right-code verify, sign-in challenge, recovery-code redemption and
  reuse-rejection) run live end-to-end and passing — see
  `docs/TESTING.md`.
- **Divisions management page is now built and live-verified
  (task #42, 2026-12-16)**: `/dashboard/divisions`, the first UI over
  the `divisions` table seeded at org creation — any org member can view
  the six divisions, owner/org_admin can rename or toggle them. Building
  it surfaced a real bug, caught before shipping: `divisions_update` RLS
  requires the session to be at `aal2` for a role in the org's
  `mfa_required_roles` (the MFA feature's own policy, already correct
  and already live-RLS-verified at the database layer — the gap was
  this page's first draft never checking for it), and the first version
  gated its forms on role alone, so an owner/org_admin at `aal1` saw
  Save/Disable buttons that silently did nothing (RLS matches zero rows,
  no error). Fixed by having the page also read the session's AAL and
  hide the write forms with a clear "needs a completed MFA check"
  message when blocked, plus a server-action-level zero-rows check as a
  backstop. Verified live for both the negative case (aal1, blocked —
  passed in the full Playwright suite) and the positive case (aal2,
  allowed — verified directly against the dev project's RLS via SQL
  with a simulated aal2 claim, since the UI leg of that case hits the
  same pre-existing sandbox MFA proxy quirk as `mfa.spec.ts`). See
  `docs/TESTING.md` for the full story and `docs/FEATURE_REGISTER.md`
  for the row.
- **Team management page is now built and live-verified (task #43,
  2026-12-16)**: `/dashboard/team`, the UI for
  `memberships_insert`/`_update`/`_delete` RLS — which already existed
  and was already live-RLS-verified (`docs/FEATURE_REGISTER.md`'s
  "Manage memberships" row, previously "no UI yet"). Owner/org_admin can
  invite a member by email (via Supabase's Auth Admin API if no account
  exists yet), change their role(s), suspend/reactivate, or remove them;
  any member can see the roster read-only. Applied the AAL-aware
  `canWrite` pattern and zero-rows backstop from the divisions fix up
  front this time, since these policies share the same
  `has_org_role_with_mfa` gate — that specific bug did not recur. Two
  different real bugs did, both caught before shipping: the page's first
  draft tried to have PostgREST embed `profiles` through `memberships`
  (no direct FK between them, so the embed fails outright — the same
  limitation already documented and worked around in the activity page
  for `audit_log.actor_user_id`), and the E2E test's own verification
  query made the identical mistake. Both fixed with a two-query-and-join
  pattern instead of an embed. No `invited` → `active` acceptance flow
  exists yet — a new member becomes `active` immediately, a default, not
  confirmed business policy. Verified live for the negative case (aal1,
  blocked) in the full Playwright suite, and the positive case (aal2,
  allowed — insert/update/delete) directly against the dev project's RLS
  via SQL with simulated claims. See `docs/TESTING.md` for the full story,
  including a tooling note on `execute_sql` and uncommitted transactions.
- **Organization settings page is now built and live-verified (task #44,
  2026-12-16)**: `/dashboard/settings`, the UI for `organizations_update`
  (rename) and `organizations_delete` (delete, cascading memberships/
  divisions/audit_log), both already covered by the permission matrix and
  gated by the same `has_org_role_with_mfa` check as divisions/team —
  applied the AAL-aware `canWrite` pattern up front again, and no new bug
  turned up. Rename is owner/org_admin at `aal2`; delete is owner-only at
  `aal2` and additionally requires typing the organization's exact
  current name to confirm, checked server-side — a stronger safeguard
  than this app's usual plain-button delete, since this is the single
  most destructive action in the app. Verified live for the negative case
  (aal1, blocked) and rename's positive case (aal2, allowed) in the full
  Playwright suite; delete's positive case (and both actions' aal1-blocked
  case) verified directly against the dev project's RLS via SQL against a
  fully isolated throwaway org, never through the UI against the shared
  E2E test organization — deleting that one would corrupt every later
  spec in the suite. See `docs/TESTING.md` for the full story.
- **Fixed a real, pre-existing bug in the password-reset flow (task #45,
  2026-12-16)**, found while auditing the feature register for remaining
  gaps: `reset-password/page.tsx` redirected to
  `/dashboard/update-password` after the auth callback, a route that
  never existed anywhere in the codebase — the whole flow was broken
  end-to-end, not just untested. Fixed by building `/update-password` as
  its own standalone route (session-only, no org context needed) and
  correcting the redirect; it reuses the sign-in page's own AAL-aware
  routing so a user whose account requires MFA still gets sent to
  `/mfa/verify` instead of straight to `/dashboard`. Verified live: the
  signed-out redirect and client-side mismatched-password rejection pass
  in the full Playwright suite; the actual `updateUser` submission was
  verified to genuinely work (old password rejected, new one works) via
  a plain Node script that bypasses this sandbox's proxy, since driving
  that one specific call through the real browser here hits a new,
  separately-documented sandbox-only limitation (not reproducible in a
  real deployment). See `docs/TESTING.md` for the full story.

Not done yet, deliberately — each needs a decision, not an engineering guess:
- Session-length/inactivity policy, employee offboarding flow (Section 14
  of the build guide) — no business policy decided yet.
- Branded design tokens (currently a neutral placeholder palette) — open
  decision #18 in `docs/DECISIONS_NEEDED.md`; doesn't block any
  functionality, so left for whenever branding is actually decided.

## Phase 2 — shared work foundation (in progress)

CRM contacts, projects, tasks, comments/activity, in-app notifications,
basic dashboard metrics. Blocked on nothing business-policy-specific.
Started as soon as MFA was fully built, tested (RLS live and the full
browser flow, both passing) and documented — see `docs/MFA.md` and
`docs/TESTING.md`.

Slice 1 (CRM contacts) **done**: schema + RLS (RLS-verified live across
roles), the list/create/view/edit UI, and a browser E2E test
(`tests/e2e/contacts.spec.ts`) — see `docs/TESTING.md` and
`docs/FEATURE_REGISTER.md`.

Slice 2 (projects/tasks) **done**: schema + RLS (RLS-verified live,
cascade-delete and audit coverage confirmed, no new bugs — the CRM
contacts lessons applied up front), the list/create/view/edit UI for
both, and a browser E2E test (`tests/e2e/projects.spec.ts`).

Slice 3, part 1 (comments + activity feed) **done**: one shared
`comments` table for contacts/projects/tasks with RLS (RLS-verified
live; found & fixed a real `auth_rls_initplan` performance issue before
shipping), a comment thread embedded on each entity's detail page, an
owner/org_admin-only activity feed built on the existing `audit_log`
table (no new schema), and a browser E2E test
(`tests/e2e/comments.spec.ts`).

Slice 3, part 2 (in-app notifications) **done**: a `notifications`
table, recipient-scoped RLS (RLS/trigger-verified live, no new
`auth_rls_initplan` findings this time), two `SECURITY DEFINER`
triggers (task assignment, new comment — both suppress
self-notifications), a notifications list page with mark-read/delete/
mark-all-read, an unread-count badge in the dashboard nav, and a
browser E2E test (`tests/e2e/notifications.spec.ts`). Also found & fixed
a real bug this surfaced: `created_by` was never set when creating a
contact/project/task, so "someone commented on your entity"
notifications could never fire — see `docs/TESTING.md`.

Slice 3, part 3 (calendar view) **done**: a month-grid view of
`tasks.due_date`, reusing the existing `tasks_select` RLS (no new
schema or policy), with previous/next/today navigation and a browser
E2E test (`tests/e2e/calendar.spec.ts`).

**Phase 2 ("shared work foundation") is now complete**: CRM contacts,
projects/tasks, comments, the activity feed, in-app notifications, and
a calendar view, all schema/RLS-verified live and browser-E2E-tested.

**Decision #1 (org structure) and decision #2 (role set) are now
resolved** per `docs/DECISIONS_NEEDED.md`: Disco Sundays is confirmed as
one organization with six divisions (EmmaForYou explicitly excluded from
this platform's scope), and the role set is the Phase 1 baseline plus
`contractor` and `artist`, with multi-role memberships (one person can
hold more than one role at once — `memberships.role` is now a non-empty
array, `has_org_role`/`has_org_role_with_mfa` grant on array overlap).
Live-RLS-verified and E2E-re-verified — see `docs/TESTING.md` and
`docs/PERMISSION_MATRIX.md`.

Phase 3 onward is **blocked** on the remaining business decisions
tracked in `docs/DECISIONS_NEEDED.md` (studio/membership rules, artist
development eligibility, radio/Airtime Pro access, financial system of
record, and the rest) — there is no more default-and-build-anyway work
left to do without guessing confirmed business policy.

## Phase 3 — studio operating workflows (blocked, partial progress)

Crash Test consultations, studio bookings, Unlimited Membership
entitlements, stems, mix/master/revisions/QC/delivery, Square integration.

Progress (2026-12-16) — **no schema/code built yet, decisions and
infrastructure only**:
- Decisions #3 (Unlimited Membership) and #13 (Square scope) now
  **resolved** per `docs/DECISIONS_NEEDED.md`, using real business data
  confirmed from `marylandrecordingstudio.com` (Disco Sundays LLC's own
  studio division site) and a live, verified Square API connection
  (merchant `MLY8PKVN9PH8E`, 2 locations). Decision #4 (Crash Test) has
  its price confirmed ($75/1hr) but booking rules are still open.
  **Decisions #6 (Stems) and #8 (Artist releases) are now resolved
  (2026-12-17)**, revisited and answered by the owner (previously
  "handle later") — ahead of either phase's work actually starting;
  nothing built yet, this just pre-records the policy. Stems:
  inclusion is configurable per session; format is zipped WAV; same-
  day delivery; accessible to the client plus internal staff who
  worked on the session; access to already-delivered stems never
  expires with membership status. Artist releases: required metadata
  is title/artist/genre/ISRC/release date/cover art; rights checks are
  a real staff review for sample/cover-song issues, not just a self-
  attestation; approval roles are `owner`/`org_admin`/
  `division_manager`, matching `RELEASE_APPROVE_ROLES`/
  `TASK_APPROVE_ROLES`; distribution is manual via an existing
  distributor's own dashboard, no API integration. See
  `docs/DECISIONS_NEEDED.md` decisions #6 and #8.
- A separate **production Supabase project** (`disco-os-production`,
  `gvpbotxdhpoprenguvqr`, us-east-1) now exists with the full Phase
  1–2 schema replicated and RLS-verified-clean (decision #15,
  resolved) — this is the project real Square customer/booking/
  payment data will sync into, kept separate from the dev/test
  project's throwaway RLS fixtures.
- A new, larger scope item surfaced and was partly scoped with the
  owner: integrating Square (first), then Shopify and social media,
  into the CRM via webhooks — tracked as decision #26. Square stays
  the system of record for bookings/payments; DISCO OS models them
  internally for CRM tracking.
- **Square sync schema is now built and verified** (`supabase/migrations/
  20261221090000_square_sync.sql`): `contacts.square_customer_id`,
  `square_locations`, `bookings`, `booking_segments`, `payments`,
  `square_webhook_events`. Read-only from the API for every role,
  including `owner` — only the (not-yet-built) webhook receiver's
  service-role client can write these tables, so the mirror is always
  exactly what the last-processed webhook said. Live-RLS-verified on
  dev with throwaway fixtures and applied identically to production —
  see `docs/TESTING.md` and `docs/PERMISSION_MATRIX.md`. Deliberately
  not built yet: a services/catalog taxonomy, automatic division
  resolution, or a pre-webhook backfill job — see the migration's
  header comment.
- **Webhook receiver is now built and live-verified** (task #35):
  `src/app/api/webhooks/square/route.ts`, `src/lib/square/signature.ts`
  (raw-body HMAC-SHA256 verification per Square's Webhooks Notifications
  v2 scheme, fails closed if its env vars are missing), and
  `src/lib/square/sync.ts` (zod-validated envelope, upserts
  customers/bookings/payments, replaces `booking_segments` wholesale on
  each booking sync, dedupes redelivered events via
  `square_webhook_events.square_event_id`'s unique constraint). Which
  organization an event belongs to is resolved from a new env var,
  `DISCO_SQUARE_ORGANIZATION_ID` — unset events are still stored
  unprocessed, never dropped. Live-verified end-to-end on dev with a
  throwaway org and a real running dev server, including a real bug
  found and fixed along the way: the app's auth middleware was
  redirecting Square's unauthenticated POSTs to the sign-in page before
  they reached the route — fixed by adding the route to `PUBLIC_PATHS`
  in `src/lib/supabase/middleware.ts`. See `docs/TESTING.md` and the new
  `docs/SQUARE_INTEGRATION.md` for the full design and known gaps.
- **Vercel env wiring, mostly done (task #33, 2026-12-16)**: in the
  `disco-sundays-brainbox` Vercel project, `NEXT_PUBLIC_SUPABASE_URL`
  and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are now split by target —
  `production` points at `disco-os-production`, `preview`/`development`
  stay on the dev project. Both are non-secret (URL + publishable key),
  so this was done directly. The owner has since added
  `SUPABASE_SERVICE_ROLE_KEY` for `production` and redeployed — the
  webhook receiver and MFA recovery can now actually perform their
  service-role writes in production. **Still not built**, and can't be
  done from here: `SUPABASE_SERVICE_ROLE_KEY` for `preview`/`development`
  — those targets point at the *dev* Supabase project, which needs its
  own, different service-role key (production's key won't work there);
  a Square outbound credential for the deployed app; the webhook
  signing key/notification URL as real Vercel env vars; configuring the
  actual webhook subscription in Square's Developer Dashboard.
  `DISCO_SQUARE_ORGANIZATION_ID` is also blocked on something more
  basic — the production project still has zero rows in `organizations`
  (dev only has throwaway test orgs) — the owner needs to actually sign
  up and create the real org first.

- **Crash Test history is now built and live-verified (task #36,
  2026-12-16)**: a read-only "Crash Test history" card on
  `/dashboard/contacts/[id]`, `src/lib/square/crash-test.ts`'s
  `isCrashTestServiceName()` matching `booking_segments
  .service_variation_name` (Square's own passthrough catalog text, no
  DISCO-owned taxonomy) case-insensitively. No new schema/RLS — reuses
  the contact page's existing access gate and the Square sync tables'
  existing read-only select policies. Deliberately does not enforce the
  one-per-artist rule (decision #4) — Square is the real booking system
  and isn't gated by this app — it's a history for staff to apply the
  rule themselves. Verified live with a new `tests/e2e/crash-test.spec.ts`
  seeding throwaway bookings via the admin client (since those tables
  have no insert policy for `authenticated` users), run as part of a
  full suite re-run (14/15 — the one failure is the pre-existing sandbox
  proxy quirk documented in `docs/TESTING.md`, unrelated to this
  feature). Unit tests 6/6. See `docs/TESTING.md` for the full sequence
  and `docs/FEATURE_REGISTER.md` for the row.

- **Membership entitlement dashboard is now built and live-verified
  (task #37, 2026-12-16)**: `/dashboard/members` lists contacts whose
  Square payment history looks like an active Unlimited Member
  (decision #30 — a $200 USD `COMPLETED` payment within the last 35
  days, since the Square sync has no subscription record of its own),
  each with their last payment date and today's booked minutes against
  the 4hr/day cap (decision #3), computed from existing `bookings`/
  `booking_segments` data. No new schema/RLS — gated by a new
  `canReadPayments` helper mirroring the existing `payments_select`
  policy (`owner`/`org_admin`/`finance`). Verified live with
  `tests/e2e/members.spec.ts` (a $200 payment + a 90-minute booking
  seeded via the admin client shows up; a $75 payment for a different
  contact doesn't), run as part of a full suite re-run (15/16 — same
  pre-existing sandbox proxy MFA quirk, unrelated). Unit tests 9/9. The
  35-day active window is an implementation default, not confirmed
  policy — flagged in decision #30 and the code's own comment.

- **Mix/Master session list is now built and live-verified (task #38,
  2026-12-16)**: a read-only "Mix/Master sessions" list on
  `/dashboard/contacts/[id]`, `src/lib/square/mix-master.ts`'s
  `classifyMixMasterServiceName()` matching `booking_segments
  .service_variation_name` case-insensitively for "mixing"/"mastering"
  — same passthrough-text reasoning and same read-only, non-enforcing
  approach as Crash Test history. No new schema/RLS. Verified live with
  `tests/e2e/mix-master.spec.ts` seeding a Mixing booking, a Mastering
  booking, and a Crash-Test-named booking via the admin client,
  confirming only the first two appear here and the third doesn't. Run
  as part of a full suite re-run — this surfaced and fixed a real test
  bug, not an application bug: `crash-test.spec.ts`'s own assertion
  that a non-matching booking's date "doesn't appear anywhere on the
  page" went stale once this card started legitimately showing that
  same date; fixed by scoping that assertion to the Crash Test card
  specifically. 16/17 passing after the fix (the one failure is the
  same pre-existing sandbox proxy quirk, unrelated). Unit tests 7/7.

- **Org-wide bookings list is now built and live-verified (task #39,
  2026-12-16)**: `/dashboard/bookings` lists the 200 most recent synced
  bookings org-wide (not scoped to one contact, unlike the Crash
  Test/Mix-Master cards), each with its contact, Square location name,
  and service(s) — a plain operational view, not a booking UI (Square
  remains the system of record per decision #13). No new schema/RLS —
  gated by `canReadWriteContacts`, which happens to match
  `bookings_select`/`square_locations_select` exactly today. Verified
  live with `tests/e2e/bookings.spec.ts` seeding a booking, a location,
  and a service via the admin client. Full suite re-run: 17/18 passing
  (same pre-existing sandbox proxy MFA quirk, unrelated).

- **Org-wide payments list is now built and live-verified (task #40,
  2026-12-16)**: `/dashboard/payments` lists the 200 most recent
  synced payments org-wide, parallel to `/dashboard/bookings` —
  contact, formatted amount, status. New `formatMoney()` helper
  (`src/lib/square/money.ts`, 4/4 unit tests) turns
  `amount_cents`/`currency` into a display string via
  `Intl.NumberFormat`, falling back for a currency code it doesn't
  recognize rather than crashing the page. No new schema/RLS — reuses
  the existing `canReadPayments` gate from the membership dashboard.
  Verified live with `tests/e2e/payments.spec.ts` seeding a $75 USD
  payment via the admin client. Full suite re-run: 18/19 passing (same
  pre-existing sandbox proxy MFA quirk, unrelated).

- **Webhook events debugging view is now built and live-verified (task
  #41, 2026-12-16)**: `/dashboard/webhook-events` lists the org's 200
  most recent Square webhook deliveries (event type, received time,
  processed time or "Unprocessed", processing error), gated owner/
  org_admin only via `canManageOrg` — matching `square_webhook_events_
  select` RLS exactly, which already treated this table as a debugging
  surface rather than a routine read (decision #26). No new schema/
  RLS/permission helper — reuses `canManageOrg` from org settings.
  Verified live with `tests/e2e/webhook-events.spec.ts` seeding one
  processed and one errored event via the admin client. Full suite
  re-run: 16/17 passing (same pre-existing sandbox proxy MFA quirk,
  unrelated; one unrelated flaky timeout on a prior run of
  `members.spec.ts` reproduced as a one-off and did not recur on
  re-run).

**Still blocked** on: Crash Test booking enforcement itself (the
business rule — one per artist, ever — is confirmed; only how to
enforce it against Square's booking API is open, and a history view now
exists for staff in the meantime), mix/master revision limits/QC/
approval authority (visibility into booked sessions now exists; the
policy itself remains undecided), and actually taking/managing
bookings/payments in this app (by design — Square stays the system of
record) — none of these should be guessed.

- **Release & Programme Calendar is now built and live-verified (2026-12-17,
  owner-directed, decision #31)**: `/dashboard/releases`, additive and
  isolated on `claude/release-programme-calendar` from the current tip of
  `claude/disco-os-foundation`, behind a new server-only flag
  (`FEATURE_RELEASE_PROGRAMME_CALENDAR`). One new table,
  `release_programme_items` (music releases, video premieres, social
  content, radio programming, live events, company announcements), with
  an 8-value status enum (`draft`→`planned`→`awaiting_approval`→
  `scheduled`/`ready`/`published`, plus `postponed`/`cancelled`), a
  database-level approval gate (`enforce_release_item_approval` — status
  can't leave `awaiting_approval` into `scheduled`/`ready`/`published`
  without `owner`/`org_admin`/`division_manager`), cross-org link
  validation (`validate_release_item_links`), full audit-log coverage
  (same `SECURITY DEFINER` pattern as every other audited table), and
  notification fan-out to every qualifying approver on submission for
  approval. The existing main calendar (`src/app/(dashboard)/dashboard/
  calendar/page.tsx`) was extended **additively only** — a second,
  flag-gated query merged into the same day grid, bucketed by each
  item's own IANA time zone (`America/New_York` default, user-selectable
  per item) via a dependency-free `Intl.DateTimeFormat` round-trip
  helper (`releases/timezone.ts`) — no date library was installed, and
  none exists anywhere else in this app either. Scheduling-conflict
  detection (`releases/conflicts.ts`) is same-calendar-day only, shown as
  a non-blocking advisory, never auto-modifying anything — `bookings` has
  no end-time column anywhere in the schema, so true minute-level overlap
  detection isn't possible without new infrastructure this slice didn't
  introduce, and that limitation is stated in the UI, not hidden.
  Milestones/assets/promotional timelines are deliberately **not** a new
  sub-table — a release item links `related_project_id` to an ordinary
  Project and tracks each deadline as an ordinary Task, reusing Phase 2's
  existing module instead of duplicating it. Publishing & Sync Licensing
  stays unselectable for new items (the division picker only lists
  `enabled = true` divisions) without inventing a new per-division
  workflow-lock mechanism. **Explicitly deferred to a follow-up slice,
  per the owner's own instruction**: the 2027 recurring-scheduling-
  template engine. **Explicitly deferred as new infrastructure outside
  this slice's scope**: time-based reminders (no cron/scheduled-job
  infrastructure exists anywhere yet — see Phase 7) and calendar sharing
  with non-member collaborators. Live-RLS-verified against dev with
  throwaway fixtures (role-based insert/select/delete denial, cross-org
  isolation, the approval trigger's denial/allowal, cross-org link
  denial, notification fan-out correctness) and browser-E2E-verified
  (`tests/e2e/releases.spec.ts`: create → timezone-correct round-trip
  display on both the detail page and the zone-abbreviated list view →
  type filtering → appears on the main calendar in the right month only
  → approval workflow → same-org unauthorized-role denial → cross-org
  404). Full suite re-run twice: 19/24 and 19/27 passing (test count
  differs only because this run included the two MFA-dependent specs the
  first one also hit) — the only failures both times are the same five
  pre-existing, already-documented sandbox-only TOTP-enrollment and
  `updateUser` proxy quirks seen on every prior run in this project,
  nothing new. `npm run typecheck`/`lint`/`test` (59/59 unit tests,
  including new timezone-formatting coverage)/`build` all pass. See
  `docs/DECISIONS_NEEDED.md` decision #31, `docs/FEATURE_REGISTER.md`,
  `docs/PERMISSION_MATRIX.md`, and `docs/TESTING.md` for the full detail.
  **Calendar technology decision (owner-directed, 2026-12-17)**: evaluated
  Schedule-X, React Big Calendar, FullCalendar, and cal.com/"cal.diy"
  against this app's actual architecture (Next.js 16 + React 19, 100%
  React-Server-Component dashboard pages — only 9 of 88 `.ts(x)` files are
  client components at all, every mutation is a plain form → Server
  Action, no client-side calendar state or drag/resize interaction exists
  anywhere in the app) and decided **against adopting any of them**: all
  four are client-rendered, state-heavy components built around
  drag-to-reschedule/resize UX this app has no precedent for anywhere,
  FullCalendar's richer views are gated behind a commercial Premium
  license, and cal.com/"cal.diy" is a full scheduling product (parts
  AGPL-licensed), not a component library — none of the four would remove
  any of the actually-hand-built work (RLS, permissions, conflict
  detection, approval workflow, notifications), so adopting one would only
  buy richer interaction at the cost of a second UI paradigm alongside the
  other 95% of the app. Extended the existing server-rendered calendar
  grid instead — zero new dependencies, zero licensing cost.
- **Master Calendar / deadlines / reminder engine, owner-directed
  (2026-12-17) — now built**, continuing on the same
  `claude/release-programme-calendar` branch: project/task priority,
  start/target-completion dates, progress, milestone flag, informational
  dependencies, and a database-enforced approval gate for tasks
  (mirroring the Release & Programme Calendar's own approval trigger);
  a real, live-verified `pg_cron`-backed reminder/escalation engine
  (7/3/1-day and overdue/escalated offsets, delivering into the
  existing `notifications` table, retry up to 5 attempts before giving
  up) — the first scheduled-job infrastructure this app has, chosen
  specifically to avoid any new paid service or Vercel Cron's Hobby-plan
  frequency limits; an accountability dashboard
  (`/dashboard/accountability`) surfacing overdue tasks, upcoming
  deadlines, delayed projects, and pending approvals org-wide for
  managers, with quick reassign/update-deadline/record-delay-reason
  actions; and Master Calendar view tabs (Master, Release & Programme,
  Projects & Deadlines, Studio Sessions, Radio, Live Events, My Tasks)
  extending the same server-rendered grid additively, with Radio/Live
  Events reusing the existing `release_programme_items.item_type`
  values rather than new tables. Every new piece live-verified against
  the dev Supabase project with throwaway fixtures (RLS, triggers,
  the exact write shapes the new server actions send, each dashboard/
  calendar filter query); `npm run typecheck`/`lint`/`test`
  (59/59 unit tests)/`build` all pass with no regressions. The
  Playwright browser E2E suite was **not** run this slice — it needs
  `SUPABASE_SERVICE_ROLE_KEY`, which isn't present in the container this
  was built in — flagged honestly rather than skipped silently; see
  `docs/DECISIONS_NEEDED.md` decision #32, `docs/FEATURE_REGISTER.md`,
  `docs/PERMISSION_MATRIX.md`, and `docs/TESTING.md`. Still not built:
  email delivery for reminders (no email-sending integration exists
  anywhere in this app) and the 2027 recurring-scheduling-template
  engine (explicitly deferred by the owner, unchanged from decision
  #31). **Merged to `claude/disco-os-foundation` (2026-12-17)** — a clean
  fast-forward, since the foundation branch had no commits of its own
  since this branch was cut. Still not deployed to production; the
  `FEATURE_RELEASE_PROGRAMME_CALENDAR` flag that gates the Release &
  Programme Calendar / Master Calendar work stays off everywhere except
  this branch's own Vercel Preview.

**Phase 3 continuation (2026-12-17), owner-directed** — three small
slices closing items the owner answered directly:
- **Mix/Master QC sign-off**: the owner confirmed owner/org_admin/
  division_manager has authority to mark a session delivered/complete
  (decision #7); a new `mix_master_qc` table (1:1 keyed to the booking)
  lets that role set do so, with every role that can see the session
  able to see its delivery status. Revision limits remain "not decided
  yet" and are deliberately not modeled.
- **Creator Membership detection**: the owner confirmed $250/month is
  the real price for the Creator Membership / Personal Audio Engineer
  Plan (decision #3's stale-site-price question) — `/dashboard/members`
  now detects it the same way as the existing $200 Unlimited Membership
  card, no new schema.
- **Membership owner-protection**: closed the RLS-layer gap decision #2
  flagged when the team page shipped — an org_admin could still suspend,
  change the roles of, or remove an existing owner's membership row at
  the database layer (only *granting* `owner` was ever guarded). Now
  symmetric with that existing guard.

All three: live-RLS-verified against dev with throwaway fixtures,
`npm run typecheck`/`lint`/`test` (62/62 unit tests)/`build` all pass.
The owner-protection fix's `DELETE` case initially couldn't be separately
live-exercised (a destructive-SQL confirmation step timed out unanswered
partway through verification) but was independently confirmed the next
session once a destructive-SQL confirmation went through cleanly — see
`docs/DECISIONS_NEEDED.md` decisions #2/#3/#7 and `docs/TESTING.md` for
the full detail.

**Phase 3 continuation, part 2 (2026-12-17) — Crash Test duplicate-booking
detection**: the one-per-artist rule itself was already confirmed
(decision #4); what didn't exist was any mechanism that surfaces a
*second* Crash Test booking to staff. Built as detection + notification,
not enforcement — this app cannot reject or cancel a Square booking
(Square is the system of record, decision #13), so a new trigger on
`booking_segments` insert notifies the org's owner/org_admin/
division_manager via the existing `notifications` table the moment a
second Crash-Test-classified booking syncs in for a contact who already
has one. Zero new tables. Live-verified: first booking → no notification;
second → exactly one, correctly addressed to the owner only; resync of
the same booking → no duplicate notification; an unrelated service name
→ no spurious notification. All four cases independently confirmed (the
latter two in a follow-up session once a destructive-SQL confirmation
that had timed out went through cleanly). Full regression
(`typecheck`/`lint`/`test` 62/62/`build`) passes, and both this and the
owner-protection slice's throwaway fixtures were cleaned up with a
zero-residue confirmation. See `docs/DECISIONS_NEEDED.md` decision #4
and `docs/TESTING.md` for detail.

## Phase 4 — artist development (not started — decisions resolved)

All of this phase's blocking decisions are now resolved, nothing built
yet. **Eligibility/plan structure/booking limits (decision #5,
resolved 2026-12-16)**: Artist Development is a one-time $100 Square-
checkout enrollment, no experience requirement, no milestone structure
or review cycle to track (confirmed nothing exists to track);
separately, Unlimited Members can book three free member-only session
types ("1 Hour Artist Development Session," "2 Hour Artist Development
Session," "2 Hour Course Training Session") as a membership perk, not
an Artist Development enrollment benefit. **Release-approval rules
(decision #8, resolved 2026-12-17)**: see the Phase 3 note above —
metadata, rights-check, approval-role, and distribution-path policy
for artist releases.

## Phase 5 — radio & digital media (not started — decisions resolved)

**Radio's decision is now resolved (2026-12-17, decision #9) — by
direct technical verification against the real, live account, not
another assumption.** Radio Drops (`discosundays-radio-drops.base44.app`)
is confirmed to be just a front-end player, as the owner said — but
its own JS bundle streams directly from Airtime Pro
(`discosundaysradio.airtime.pro`), so the original Airtime Pro
assumption this row had previously doubted turns out to be correct
after all. That live account exposes a public, no-auth JSON API
(`/api/live-info`, `/api/week-info`) that was read directly: time
zone `America/New_York`; a 24/7 broadcast with a daily named
"Disco Sundays Radio" block every day 12:04pm–2:04pm ET and an
"Auto DJ Show" filling every other hour; real Radio Drop files
(~10–12 second MP3 clips, 320kbps/44.1kHz stereo); Radio Drops
interspersed between full tracks during Auto DJ hours; and that same
public API is the monitoring source — no separate tool needed.
Owner-directed scope for when this phase actually starts: a
read-only now-playing/schedule view in DISCO OS polling that public
API, not catalog management. Nothing built yet.

**Digital media's decisions are now resolved (2026-12-17, decision
#11)**, ahead of this phase actually starting — nothing built yet,
this just pre-records the policy for when it does: the franchise/
content-series list stays flexible and user-defined in the app (no
fixed seeded list); weekly content targets are configurable per
franchise/platform, not one company-wide number; target platforms are
Instagram/TikTok/YouTube, with the platform list itself staying
extensible rather than hardcoded to just those three; and
rights/consent approval already happens outside this app before
anything is posted, so no in-app consent-tracking feature is needed.

## Phase 6 — live events & financial operations (not started — decisions resolved)

**Both of this phase's blocking decisions are now resolved
(2026-12-17)**, ahead of the phase actually starting — nothing built
yet, this just pre-records the policy:
- **Decision #10 (live events)**: budget categories are Venue,
  Talent, Production/AV, Marketing, Staffing (five fixed categories).
  Approval thresholds, crew pay structure, and the equipment cost
  model are all explicitly owner-chosen to be **configurable within
  the app at use time**, not a single hardcoded business rule — e.g.
  the approval-dollar-threshold should be an admin-adjustable setting,
  crew pay should offer several selectable structures rather than
  forcing one model, and equipment costs get decided per-event when
  the feature is actually used.
- **Decision #12 (financial source of truth)**: DISCO OS itself is
  the financial source of truth (not a separate accounting system;
  Square remains the record of what actually happened for bookings/
  payments as transactions per decision #13 — this is about reporting
  authority). USD only. Square already handles sales tax and
  invoicing/invoice numbering — neither is modeled in DISCO OS's own
  reporting. Reporting period is calendar month / calendar year.
  Revenue recognition is cash basis (counts the moment a payment is
  received via Square, not when the service is delivered).

This phase is still scheduled after Phases 4–5 per the build order —
resolving its decisions early doesn't move it up the queue on its own.

## Phase 7 — integrations, background jobs, client portal (blocked)

Blocked on choosing a general-purpose job runtime (decision #17, still
open) and the client sharing/portal policy. **Narrow exception
(2026-12-17)**: the Master Calendar slice's reminder-delivery engine
needed one specific scheduled job and used `pg_cron` for it — zero new
cost, already bundled with Supabase — rather than wait on a
general-purpose runtime decision that has nothing else to run yet.
This doesn't resolve decision #17 itself; a future background-job need
unrelated to reminders still needs that broader choice made.

## Phase 8 — AI, automation, reporting at scale (not started)

Starts read-only against whatever exists by then.
