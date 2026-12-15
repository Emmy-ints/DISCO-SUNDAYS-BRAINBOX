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

Not done yet:
- MFA, session-length/inactivity policy, employee offboarding flow
  (Section 14 of the build guide) — no business policy decided yet.
- Org switcher beyond "list of orgs" (no "active org" concept persisted).
- Branded design tokens (currently a neutral placeholder palette).
- Any automated browser (Playwright) test of the sign-up → create-org
  journey.
- CI (lint/typecheck/build/test on every push) is not wired up yet.

## Phase 2 — shared work foundation (not started)

CRM contacts, projects, tasks, comments/activity, in-app notifications,
basic dashboard metrics. Blocked on nothing business-policy-specific; can
start once Phase 1's gaps above are closed or explicitly deferred.

## Phase 3 — studio operating workflows (blocked)

Crash Test consultations, studio bookings, Unlimited Membership
entitlements, stems, mix/master/revisions/QC/delivery, Square integration.
**Blocked** on the studio/membership decisions in `docs/DECISIONS_NEEDED.md`
— eligibility rules, pricing, entitlement limits, cancellation policy,
Square location/service mapping.

## Phase 4 — artist development (blocked)

Blocked on eligibility criteria, plan structure, booking limits, milestone
and release-approval rules.

## Phase 5 — radio & digital media (blocked)

Blocked on the actual broadcast schedule, rotation rules, Airtime Pro API
capability confirmation, and the digital media franchise list/targets.

## Phase 6 — live events & financial operations (blocked)

Blocked on budget categories/approval thresholds and the financial
source-of-truth decision (operational tracking vs. accounting system of
record) — this one gates every dashboard number the business will
eventually want to trust, so it should be resolved early even though the
feature itself is scheduled late.

## Phase 7 — integrations, background jobs, client portal (blocked)

Blocked on choosing a job runtime (none evaluated yet) and the client
sharing/portal policy.

## Phase 8 — AI, automation, reporting at scale (not started)

Starts read-only against whatever exists by then.
