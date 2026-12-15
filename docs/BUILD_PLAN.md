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
  force-unenroll recovery path) — see `docs/MFA.md`. RLS/DB layer verified
  live; **live browser testing blocked** on decision #20 in
  `docs/DECISIONS_NEEDED.md` (a working Supabase service-role key for this
  environment) — see `docs/TESTING.md`.

Not done yet, deliberately — each needs a decision, not an engineering guess:
- Session-length/inactivity policy, employee offboarding flow (Section 14
  of the build guide) — no business policy decided yet.
- Branded design tokens (currently a neutral placeholder palette) — open
  decision #18 in `docs/DECISIONS_NEEDED.md`; doesn't block any
  functionality, so left for whenever branding is actually decided.

## Phase 2 — shared work foundation (not started)

CRM contacts, projects, tasks, comments/activity, in-app notifications,
basic dashboard metrics. Blocked on nothing business-policy-specific.
**Held, not started**, per explicit instruction not to begin Phase 2 until
MFA is built, tested, and documented — MFA is built and documented, and
its RLS/DB layer is tested, but live browser testing is blocked on
decision #20 (a working service-role key) in `docs/DECISIONS_NEEDED.md`.
Starts the moment that's resolved and `tests/e2e/mfa.spec.ts` has actually
run and passed.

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
