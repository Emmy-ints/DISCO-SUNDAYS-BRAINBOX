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
| 19 | MFA requirement: **implemented** as a configurable per-org, per-role default (`owner`+`org_admin` required out of the box, changeable per organization from Account Security) — see `docs/MFA.md` for why this default was chosen rather than asked about, and confirm or override it. Session length/inactivity timeout and employee offboarding procedure (build guide Section 14) remain undecided. | Security hardening before real staff/client data at scale; not blocking Phase 1/2 functionally | **Partially resolved** (MFA mechanism built, RLS-verified, and now also verified end-to-end live in a real browser — enroll, verify, sign-in challenge, recovery; see `docs/TESTING.md`. Session timeout & offboarding still **Open**) |

| 20 | ~~Correct `service_role` secret for the dev Supabase project~~ — **Resolved.** The credential saved for this environment was replaced via a secure re-submission and confirmed working; the MFA and `auth-flow` E2E suites both run and pass against it. See `docs/TESTING.md`. | — | **Resolved** |
| 21 | CRM contacts (`docs/BUILD_PLAN.md` Phase 2 slice 1) role/permission split: implemented as a default — `owner`/`org_admin`/`division_manager`/`staff`/`finance` can read and write contacts and contact methods, `client` cannot (CRM data is treated as internal), and only `owner`/`org_admin` can delete a contact or a contact method. No business taxonomy exists yet for `contacts.source` either, so it's free text rather than an enum. See `supabase/migrations/20261216090000_crm_contacts.sql` and `docs/PERMISSION_MATRIX.md`. | Phase 2 slice 1 — not blocking, but confirm or override before this reaches real client-facing data | **Open** (implemented as a default, RLS-verified live) |
| 22 | Projects/tasks (`docs/BUILD_PLAN.md` Phase 2 slice 2): implemented as a minimal default — same role/permission split as decision #21 (every role except `client` can read/write; only `owner`/`org_admin` can delete); a task always belongs to a project (no standalone tasks); no per-project membership/collaborator ACL yet (visibility is org-wide for any role that can read projects at all, same as contacts); `project_status`/`task_status` enum values (`active`/`on_hold`/`completed`/`archived` and `todo`/`in_progress`/`done`/`cancelled`) are a reasonable starting set, not confirmed workflow terminology; a task's `assignee_id` isn't restricted to the project's own organization members at the DB layer. See `supabase/migrations/20261217090000_projects_tasks.sql` and `docs/PERMISSION_MATRIX.md`. | Phase 2 slice 2 — not blocking, but confirm or override before this reaches real client-facing or cross-division use | **Open** (implemented as a default, RLS-verified live) |

| 23 | Comments (`docs/BUILD_PLAN.md` Phase 2 slice 3, part 1): implemented as a default — one shared `comments` table for contacts/projects/tasks (one of three FK columns set, enforced by a check constraint) rather than a table per entity, a schema-shape choice not a business-policy one; read/write role split reuses decision #21/#22 (every role except `client`); a comment can be edited only by its own author (not even `owner`/`org_admin`), but deleted by its author **or** `owner`/`org_admin` (moderation override) — none of this is confirmed business policy. See `supabase/migrations/20261218090000_comments.sql` and `docs/PERMISSION_MATRIX.md`. | Phase 2 slice 3 — not blocking, but confirm or override before this reaches real client-facing use | **Open** (implemented as a default, RLS-verified live) |

| 24 | In-app notifications (`docs/BUILD_PLAN.md` Phase 2 slice 3, part 2): implemented with only two trigger-driven event types — a task is assigned to you (insert or reassignment), and someone comments on something you created — chosen as the two the existing schema can already express without guessing further policy. No notification for: being mentioned by name in a comment, a task's due date approaching, a contact being reassigned, a project status change, or anything else. Self-triggered events never notify yourself. A recipient can delete or mark read only their own notifications (unlike `audit_log`, it's an inbox, not a compliance record). See `supabase/migrations/20261219090000_notifications.sql`. | Phase 2 slice 3 — not blocking, but confirm or override (especially the event-type list) before this reaches real client-facing use | **Open** (implemented as a default, RLS-verified live) |

Add new rows as later phases surface more decisions; never resolve one by
guessing a number, policy, or eligibility rule in code or copy.
