# Feature register

Live ledger of requirements vs. implementation status. See
`docs/DISCO_OS_BUILD_GUIDE.md` Section 12 for the field definitions this
table follows.

| Requirement | Module | User/role | Data | Permissions | Integration | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sign up with email/password | Foundation | Any visitor | `auth.users` → `profiles` (trigger) | n/a (pre-auth) | Supabase Auth | Manual (build succeeds; signup itself needs real email confirmation, so it's outside the automated E2E suite) | **Implemented**, not browser-tested |
| Sign in / sign out | Foundation | Any registered user | Supabase session cookie | n/a | Supabase Auth | Playwright E2E (`tests/e2e/auth-flow.spec.ts`) — **passing case + wrong-password-rejected case** | **Implemented & browser-tested** |
| Password reset | Foundation | Any registered user | n/a | n/a | Supabase Auth (email) | Manual | **Implemented**, not browser-tested |
| Dashboard requires sign-in | Foundation | Any visitor | n/a | Proxy redirects signed-out requests | none | Playwright E2E — **passed** | **Implemented & browser-tested** |
| Create organization (become owner) | Multi-company | Any signed-in user | `organizations`, `memberships`, `divisions` (6, seeded), `audit_log` | Direct insert blocked; only via `create_organization` RPC | none | RLS SQL (see `docs/TESTING.md`) — **passed**; Playwright E2E — **passed** | **Implemented & RLS/browser-verified** |
| List my organizations + role | Multi-company | Any signed-in user | `memberships` → `organizations` | RLS: own memberships only | none | RLS SQL — **passed** | **Implemented & RLS-verified** |
| Switch active organization | Multi-company | Any signed-in user with 2+ orgs | cookie, re-validated against caller's own memberships on every read | Cannot select an org the caller isn't a member of (re-validated server-side) | none | Manual | **Implemented**, not yet in the automated suite |
| Manage memberships (invite/change role/remove) | Multi-company | `owner`/`org_admin` | `memberships` | RLS: owner/org_admin only; only `owner` can grant `owner` | none | RLS SQL — **passed** (insert-denial case) | **Implemented & RLS-verified**, no UI yet |
| Toggle division enabled/disabled | Multi-company | `owner`/`org_admin` | `divisions` | RLS: owner/org_admin only | none | Not yet run | Schema + RLS **implemented, UI and explicit test not done** |
| Cross-tenant isolation (org B cannot see org A) | Security | n/a | all Phase 1 tables | RLS on every table | none | RLS SQL — **passed** | **Verified** |
| Organization deletion | Multi-company | `owner` | cascades memberships/divisions/audit_log | RLS: owner only | none | RLS SQL — **passed** (also found & fixed a cascade-delete audit-trigger bug) | **Implemented & RLS-verified**, no UI yet |
| CRM, projects, tasks | Shared work foundation | — | — | — | — | — | Planned (Phase 2) |
| Studio bookings, Crash Test, membership entitlements | Studio | — | — | — | Square | — | **Blocked** — see `docs/DECISIONS_NEEDED.md` |
| Artist development plans/milestones | Artist development | — | — | — | — | — | **Blocked** — eligibility/plan rules undecided |
| Radio scheduling/rotation/incidents | Radio & media | — | — | — | Airtime Pro (unconfirmed) | — | **Blocked** — schedule/API access undecided |
| Live events budgets/crew/riders | Live events | — | — | — | — | — | **Blocked** — budget/approval rules undecided |
| Digital media franchises/output targets | Digital media | — | — | — | — | — | **Blocked** — franchise list/targets undecided |
| Financial tracking/reporting | Finance | — | — | — | — | — | **Blocked** — source-of-truth decision undecided |
| Publishing & Sync Licensing (any feature) | Publishing | — | — | — | — | — | **Off by design** — division seeded disabled; do not build until activated |

Rows with "—" have no implementation yet; they are placeholders so every
checklist area in the build guide has a tracked row, not a silent gap.
