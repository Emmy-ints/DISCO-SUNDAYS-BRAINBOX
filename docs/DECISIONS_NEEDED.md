# Decisions needed from the business owner

Per `docs/DISCO_OS_BUILD_GUIDE.md` Section 23. Nothing below is invented or
assumed in the codebase — each blocks the phase(s) noted until answered.
Update the status column as decisions land; do not delete rows, so the
history of what was decided and when stays visible.

| # | Decision | Blocks | Status |
| --- | --- | --- | --- |
| 1 | Exact organizations and legal/business boundaries (is "Disco Sundays" one organization with six divisions, or do EmmaForYou/Maryland Recording Studio need to be separate organizations in the platform?) | Everything — this is literally what `create_organization` creates | **Open** |
| 2 | Employee/contractor/client/artist role names and access, beyond the Phase 1 baseline in `docs/PERMISSION_MATRIX.md` | Phase 2+ permission scoping | **Open** (baseline implemented, refinement pending) |
| 3 | Unlimited Membership: benefits, limits, rollover, renewal, cancellation, inactivity, pricing/tax | Phase 3 | **Open** |
| 4 | Crash Test: service definition, booking rules, paid/free, duration | Phase 3 | **Open** |
| 5 | Artist Development Plan: eligibility, booking limits, milestones, review cycle | Phase 4 | **Open** |
| 6 | Stems: inclusion, formats, deadlines, access, inactive-member rules | Phase 3 | **Open** |
| 7 | Mix/master: revision limits, technical specs, QC owner, final approval authority | Phase 3 | **Open** |
| 8 | Artist releases: required metadata, rights checks, approval roles, distribution path/API | Phase 4 | **Open** |
| 9 | Radio: broadcast schedule/time zone, rotation rules, Radio Drop spec, monitoring source, Airtime Pro API capability (needs verifying against the real account, not assumed) | Phase 5 | **Open** |
| 10 | Live events: budget categories, approval thresholds, crew rates, equipment cost model | Phase 6 | **Open** |
| 11 | Digital media: franchise list, weekly targets, target platforms, rights/consent rules | Phase 5 | **Open** |
| 12 | Financial source of truth: operational tracking vs. accounting system of record; currency, tax, period, invoice numbering, revenue recognition rules | Phase 6, and any dashboard number anywhere | **Open** |
| 13 | Square: exact locations/services to map to DISCO services | Phase 3 | **Open** |
| 14 | Data retention, deletion, privacy jurisdiction, RPO/RTO recovery targets | Security hardening before any real customer/financial data is stored | **Open** |
| 15 | Production Supabase project: create it as a separate project from the current development one (`ombmewirkwqssvfjehxe`), and confirm who owns/pays for it | Any production go-live | **Open** |
| 16 | Vercel: confirm plan (Hobby is personal/non-commercial only per its own terms; this is a commercial platform) before production deploy | Any production go-live | **Open** |
| 17 | Background job runtime choice (none evaluated yet — e.g. Trigger.dev vs. Vercel-native) | Phase 7 | **Open** |
| 18 | Brand colours, typography, and the rest of the design system (currently a neutral placeholder palette) | Any phase doing visible UI work, cosmetically — not blocking functionally | **Open** |
| 19 | MFA requirement: **implemented** as a configurable per-org, per-role default (`owner`+`org_admin` required out of the box, changeable per organization from Account Security) — see `docs/MFA.md` for why this default was chosen rather than asked about, and confirm or override it. Session length/inactivity timeout and employee offboarding procedure (build guide Section 14) remain undecided. | Security hardening before real staff/client data at scale; not blocking Phase 1/2 functionally | **Partially resolved** (MFA mechanism built & RLS-verified; session timeout & offboarding still **Open**; live browser testing of MFA blocked on decision #20) |

| 20 | Correct `service_role` secret for the dev Supabase project (`ombmewirkwqssvfjehxe`) — the one currently saved for this environment is rejected by Supabase itself (`Invalid API key` / `no_authorization`, confirmed by actually running the E2E suite, not assumed). Needed for: the MFA recovery flow's force-remove-lost-factor step in production, and for any Playwright E2E run (including the pre-existing `auth-flow.spec.ts`, not just the new `mfa.spec.ts`) to create its throwaway test user. See `docs/MFA.md` and `docs/TESTING.md`. | Live browser testing of MFA and the pre-existing E2E suite; production MFA recovery | **Open** |

Add new rows as later phases surface more decisions; never resolve one by
guessing a number, policy, or eligibility rule in code or copy.
