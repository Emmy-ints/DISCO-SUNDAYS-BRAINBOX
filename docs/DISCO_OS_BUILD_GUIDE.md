# DISCO OS: expanded Claude Code cloud build guide

> Source of truth for this repository's product scope and build method,
> provided verbatim by the business owner (Disco Sundays / DISCO OS,
> formerly "Disco Sundays BrainBox"). Preserved here so every later session
> and every doc that cross-references it ("Section N of the build guide")
> points at a real, versioned file. Business-policy specifics this guide
> itself says are undecided are tracked in `docs/DECISIONS_NEEDED.md`, not
> invented from this text — see that guide's own Section 23.

Build DISCO OS as one shared, multi-company business platform, using Claude Code cloud for development, GitHub as the code source, Vercel for the application, and Supabase for identity, business data, permissions, and initial file storage. Claude should work from an authorized cloud session against the GitHub repository, not spend time setting up local hosting. The full product should be built in tested phases. The specialized company workflows in this guide must be defined before Claude turns them into screens or database tables.

This guide explains what the platform needs, how the pieces fit together, how Claude should use public repositories, and how to tell whether a feature truly works. It is written for a business owner, not just a developer. Terms are explained where they first matter. The attached DISCO OS scope and improvement notes are the product brief; this document turns them into a build method and traceable requirements. It does not invent missing membership rules, pricing, studio policies, artist criteria, financial treatment, or broadcast procedures. Those must be confirmed by the business before implementation.

## 1. The product DISCO OS should become

DISCO OS is intended to manage the work of Disco Sundays and any future businesses from a shared web platform. EmmaForYou is explicitly **not** part of this platform's scope (confirmed 2026-12-16 — see `docs/DECISIONS_NEEDED.md` #1). The same applies to three other real, live Disco Sundays products discovered while researching other decisions: the **RAP Program**, **Disco Rewards**, and **The Disco Sundays App** are each explicitly **not** part of this platform's scope either (confirmed 2026-12-16 — see `docs/DECISIONS_NEEDED.md` #27–28), and `discosundays.com` (a second, Shopify-powered site, separate from `marylandrecordingstudio.com`) is likewise out of scope, including as a candidate for decision #26's eventual Shopify sync target (see #29). It should connect people, clients, artists, employees, projects, tasks, events, bookings, documents, communication, finances, websites, content, and performance records. A person who is both an artist and a studio client should have one identity with several relationships, not multiple disconnected profiles.

The six divisions are:

1. Recording & Audio Production.
2. Artist Development & Label Services.
3. Publishing & Sync Licensing. This division must remain configurable and OFF / ON HOLD until the business activates it.
4. Disco Sundays Radio & Media.
5. Live Events & Entertainment Production.
6. Digital Media, Content & Technology.

The platform has a visible side and an operating side. A dashboard, booking calendar, or agent chat is the visible side. The operating side is its database, rules, permissions, integrations, automated tests, audit history, retries, backups, and deployment. A feature is not complete because its page looks finished. It is complete only when its whole user journey works and the underlying records and access rules are correct.

### What the finished platform should connect

A recording enquiry arrives from a website. DISCO OS records the prospect, keeps the source, and assigns an authorized team member. After qualification, the prospect books a service through Square. The integration identifies the correct Square location and service, matches the customer to an existing contact where appropriate, and preserves Square's booking ID. A valid booking update or cancellation changes the DISCO booking record once, not twice. The studio team sees the session, the right engineer and room are assigned, required preparation tasks are created, and the client's membership entitlements are checked. After recording, stem requests, mix/master revisions, quality checks and delivery are tracked. Management can see operational performance and verified financial records linked to their sources.

That example is a target workflow, not a claim that those policies are already decided. DISCO OS must make each business rule explicit and configurable where policy may change.

## 2. How Claude Code should build it in the cloud

### The roles of Claude Code, GitHub, Vercel, and Supabase

| Service | Its job | What happens in a normal build |
| --- | --- | --- |
| Claude Code cloud | Remote coding workspace and software agent. | Claude reads the authorized repo, edits code, runs available commands and tests, documents work, and pushes a branch. Cloud sessions count toward the applicable Claude plan usage; Anthropic says the cloud virtual machine has no separate fee. |
| GitHub | Private code home and change history. | Stores the code, branches, pull requests, review discussion, and automated checks. It is the code source of truth. |
| Vercel | Hosts the Next.js application. | Builds a Preview from a branch and builds the production version from the configured production branch. Its official MCP can provide tools for documentation, project/deployment management, logs, and analytics depending on the connected access. |
| Supabase | User identity, relational database, database-enforced access, and initial file storage. | Auth signs people in; PostgreSQL stores records; Row Level Security limits which records each user can access; Storage keeps private files. Its official MCP supports project scoping, read-only mode, and selectable tool groups when configured. |

The normal workflow is:

1. Claude opens a cloud session for the correct private GitHub repository.
2. Claude inspects the current application and documents its existing structure before changing it.
3. Claude works on a new branch, implements one feature slice, and runs relevant checks in the cloud environment.
4. Claude pushes that branch to GitHub.
5. Vercel's GitHub connection creates a Preview deployment.
6. Claude uses authorized Vercel tools to inspect deployment status/logs where available and fixes verified failures.
7. The change is merged and promoted according to the repo's release rules.
8. Supabase database changes are delivered as versioned migrations. They are tested in a development project before production use.

The cloud workspace is not the public application host. Do not build a separate local-hosting workflow unless a specific required command cannot run in Claude's cloud environment. If a command needs a temporary preview server, use the supported cloud/preview mechanism and keep Vercel as the application host.

### What "direct access" does and does not mean

Claude Code can work directly with GitHub in the cloud when the GitHub connection is authorized for the repository. Vercel and Supabase connections are separate. Claude must inspect the available tools in its current session and confirm the exact project/team before using them. MCP is a standard connector for selected assistant tools; it is not a magic credential that grants every possible account action.

The Vercel and Supabase official documentation should be treated as the source of truth for current connection steps and capabilities. The access granted depends on your role, OAuth authorization, organization policy, client support, and tool catalog. Claude must not claim it has set an environment variable, applied a migration, or deployed production unless an actual authorized operation confirms that result.

### Use autonomy without treating access as unlimited

Claude should carry out routine, reversible development steps using the tools already authorized: audit the repo, plan, implement, test, document, push branches, investigate previews, and prepare release notes. Human steps should be limited to account authorization, business decisions, accepting billing/legal terms, and operations requiring an owner action or an unavailable tool.

Claude should not bypass Anthropic permission controls to gain unrestricted command access against important GitHub, Vercel, or Supabase accounts. Keep the authorization scope wide enough for the assigned task but limited to the proper repo, team, and environment. Use development Supabase for code work and Vercel Preview for validation. Before an irreversible or high-impact operation, the task must clearly state the exact operation, target, and authority. If it does not, Claude should stop at a safe checkpoint and request the smallest owner-only action needed. Anthropic's permissions guidance cautions against bypass mode outside isolated environments.

## 3. Secrets and account connections

A secret is a private credential that allows a system to access an account or data, such as an API key, database service key, OAuth token, or webhook signing secret. Claude can help manage secrets only if a secure provider tool actually supports that operation. If it does not, the account holder must enter the value in provider settings. That one-time action should not require showing the value to Claude.

Use this operating rule:

- Store app runtime secrets in Vercel Environment Variables or the provider's protected secret store. Keep separate development/Preview and production values.
- Never paste secret values into Claude prompts, CLAUDE.md, GitHub issues, source files, screenshots, logs, or terminal output.
- Browser-visible NEXT_PUBLIC_ variables are public. Never put service-role keys, OAuth tokens, model keys, webhook secrets, or private API keys there.
- Supabase service-role keys bypass ordinary database row policies. Keep them server-only and do not use them for regular user requests. Prefer a signed-in user's scoped session.
- Use synthetic test data rather than live client/employee/payment records in test fixtures or AI prompts.
- Let Claude check whether a named variable is configured without displaying its value. Report the name and target environment only.
- If a credential appears in a commit, log, prompt, or browser output, revoke/rotate it. Deleting the latest copy does not remove it from Git history.
- Use scoped provider connections and separate development and production Supabase projects. Use branch protections and restrict production access.

For each integration, add a non-secret configuration record to the application that identifies the provider, organization, enabled scopes/features, last sync, health, and owner. Credentials stay in the provider vault, not in those records.

## 4. Technical choices and how they fit together

| Layer | Choice | What it does in everyday language |
| --- | --- | --- |
| Web application | Next.js + TypeScript | The code framework for pages and server operations. TypeScript helps catch mismatched data and code before it runs. |
| Code source | Private GitHub repository | Holds the actual application and its changes. |
| Coding location | Claude Code cloud | Lets Claude work against the remote repository without a local checkout/host. |
| Application hosting | Vercel | Builds and serves the Next.js app. |
| Identity | Supabase Auth | Handles sign-in, sessions, resets, and supported identity options. |
| Business records | Supabase PostgreSQL | Stores structured records and links between them. A client, session, task, and payment can reference one another. |
| Data access | PostgreSQL Row Level Security (RLS) | Database rules limit which records a user can read or change. These rules protect direct API access too. |
| Files | Supabase Storage initially | Stores private early documents and media. Very large audio/video collections may need separate object storage later. |
| User interface | Tailwind CSS + shadcn/ui | Styling and reusable controls Claude can adapt to a consistent DISCO design. |
| Tests | Vitest, React Testing Library, Playwright, MSW, pgTAP | Different tools check rules, controls, whole browser journeys, simulated services, and database permissions. |
| Background work | A durable job runner selected after requirements | Runs scheduled work, webhook processing, reminders and retries when nobody has the app open. |

Use Supabase Auth + PostgreSQL as the default identity/data arrangement. It fits the relational business records and avoids a second identity bridge between Firebase Auth and Supabase. Supabase Free is useful for development, but not a guarantee of $0 ongoing business operation. Hosting, storage, backups, egress, email, model usage, monitoring, and background jobs may cost money.

An API is a documented connection for one app to request data or actions from another. A webhook is an event message sent by one system to another, such as a booking update. RLS means database rules filter access to rows. A migration is a tracked change to database structure or policies. A CI check is an automated build or test run on a code change. Idempotency means repeating the same event does not create duplicate effects.

## 5. Before database implementation: required design artifacts

Claude should not blindly create every possible table. It should first turn actual business workflows into a data and permissions design. Require these artifacts before substantial schema work:

1. Entity-relationship diagram (ERD): a picture showing the important record types and how they connect.
2. Data dictionary: a table describing each field, meaning, data type, required/optional status, allowed values, source, privacy level, and retention rule.
3. Source-of-truth map: for each kind of information, names the authoritative system.
4. Permission matrix: lists who may view, create, edit, approve, export, archive, and delete each record type.
5. Workflow/state diagrams: show how a request moves from new to complete, what rules block a transition, who acts, and what is recorded.
6. Feature traceability register: links every product requirement to screens, records, permissions, integrations, tests, a phase, and release state.
7. Integration contract: shows provider account/scopes, field mappings, event direction, error handling, retries, and how to disconnect.

The schema below is a discovery checklist, not a command to build every entity on day one:

| Business area | Records to consider | Example relationships and controls |
| --- | --- | --- |
| Company and staff | Organizations, profiles, memberships, invitations, roles, teams, departments, contractors, availability. | Membership joins a user to an organization and role. Account deactivation revokes access without deleting historical audit entries. |
| CRM and sales | Contacts, contact methods, organizations, leads, opportunities, deals, interactions, communication history, source, notes. | One person can hold multiple relationship types. Duplicate matching should suggest, not silently merge, ambiguous records. |
| Studio | Rooms, engineers, service packages, bookings, sessions, membership plans, member accounts, entitlements, usage ledger, stem requests, mix/master jobs, revisions, QC checks, deliveries. | Service/package determines eligible workflow only after business rules are approved. Sessions link back to booking and contact. Each entitlement use has a ledger event. |
| Artist development | Artist profiles/applications, assessments, development plans, bookings, milestones, releases, agreements, opportunities, distribution metadata, approvals, reports. | A milestone links to its owner, due date, evidence, approver, status and release. Rights-bearing records need restricted access. |
| Publishing, on hold | Writers, works, recordings, splits, rights/ownership evidence, agreements, licensing records and enquiries. | Keep schema/features behind an inactive module flag until activation and rights policy approval. |
| Radio | Shows, schedules, presenters, playlists, tracks, rotation rules, submissions, Radio Drops, sponsors, broadcast incidents and tests. | Schedules and on-air state need timestamps/time zones. Track each broadcast failure and recovery. Playback check results link to the asset/version tested. |
| Events | Events, venues, clients, vendors, crew, equipment allocations, technical riders, run-of-show items, costs, estimates, invoices and post-event reports. | Resource allocations must detect schedule conflicts. Costs distinguish estimated from committed and actual. |
| Digital media | Content ideas, franchises, sources, acquisition permissions/rights checks, assets, versions, scripts, edits, approvals, channel posts, publishing records and performance. | Every content item links to a source, rights check, editor, approver, scheduled channel/time, published URL and measured results. |
| Finance | Estimates, invoices, payments, deposits, partial payments, refunds, expenses, budgets, reconciliations, currencies and financial periods. | Square payment, unpaid invoice, manually entered expense, and recognized revenue remain separate record/event types. Every adjustment is audited. |
| Integrations and background operations | Connected accounts, scopes, external IDs, webhook receipts, sync runs, jobs, attempts, errors, retries, revocations. | Unique event IDs prevent duplicate processing. Each job is traceable, pausable, retriable and restricted to an authorized organization. |

## 6. Permission model: decide it once, enforce it everywhere

A role is a named set of capabilities, such as Owner, Organization Admin, Division Manager, Staff, Finance Viewer, Client, or System Operator. A role should not be a hidden promise that all users with that label can see every record. Access may also depend on organization membership, division assignment, project membership, record sharing, or special fields.

Start with a permission matrix and refine it with the owner. Baseline (this repository's `docs/PERMISSION_MATRIX.md` records exactly what is implemented against it):

| Role | Company/work records | Finance | Approvals | External actions | Administration |
| --- | --- | --- | --- | --- | --- |
| Owner | All explicitly owned organizations | View/edit as configured | Can approve | Configure/authorize; sensitive actions logged | Full account-level administration |
| Organization Admin | One assigned organization | Only assigned finance permissions | Can approve within scope | Limited and logged | Manage members/settings for that organization |
| Division Manager | Assigned division and permitted linked projects | View only if granted | Approve scoped requests | No broad account linking by default | Division settings only |
| Staff | Assigned work and shared records | No access unless granted | Submit/complete own requests | No external sends by default | No privilege changes |
| Finance role | Financial records for assigned organizations | View/edit according to sub-role | Approve financial items according to thresholds | No payment/refund action unless explicitly granted | No general admin rights |
| Client | Records explicitly shared to that client account | Only approved invoices/payment status | Respond to client approvals | No access to internal tools | No internal administration |
| AI agent | Only records/tools explicitly granted for its job | Read-only summaries by default | Cannot approve itself | No external action unless narrowly configured | Never use service-role/superuser authority |

These are starting roles, not final policy. A permitted person should be able to perform an allowed action, and an unauthorized person should be denied even when they call the database endpoint directly. Use server-side checks for actions and RLS as the database boundary. Test both success and denial. Test file URLs too; a private record with a public storage link is still a leak.

## 7. Detailed workflow specifications for DISCO Sundays operations

The workflows below turn the business-specific requirements from the attachment into buildable process maps. For any value or policy not supplied, Claude should create a decision item and use a configurable placeholder only where appropriate. It must not guess prices, limits, timing, membership entitlements, eligibility, or approval authority.

### 7.1 Studio enquiry, Crash Test consultation, and session booking

Purpose: Route incoming recording enquiries into the right paid or member service and prepare staff before a session.

Workflow: receive enquiry (save source/timestamp/org/consent/match) → check Crash Test eligibility (business must define it) → create consultation slot (conflict-safe) → staff records outcome/recommendation/approval → validate Square location/service and preserve its external booking ID; handle new/reschedule/cancel/refund/duplicate-webhook independently → create/update session, assign room/engineer if available/permitted, generate prep checklist → notify responsible staff in-app → record completion, work delivered, follow-up, entitlement debit.

Business decisions required: Crash Test eligibility; booking lead time, cancellation/reschedule rules, buffers, room capacity, engineer assignment rule, required intake info; Square location/service → DISCO service mapping.

Acceptance tests: valid booking creates one session; repeated webhook creates no duplicate; cancellation updates state without erasing history; conflicting room/engineer cannot double-book; unauthorized staff cannot see another org's booking; client sees only explicitly shared info; a Square payment is not mistaken for recognized revenue.

### 7.2 Disco Sundays Unlimited Membership

Purpose: Manage membership from application/onboarding through entitlement use, renewal, pause/cancellation, retention and profitability analysis.

Workflow: define membership product/terms/versions/eligible org-service combos → start membership only from authorized source/approved staff action → onboarding (contact, terms, service preference, status, orientation) → on booking request, check status + entitlement before confirming; usage ledger records grant/reserve/use/release/adjust/expire → on session completion settle reserved usage; on cancellation apply approved rule, preserving both original and amended events → show correct renewal state, notify; on cancel/expire stop future entitlements per policy but retain lawful history → retention workflow creates follow-up tasks (no automatic marketing until consent/messaging rules exist) → report active members, renewals, cancellations, entitlement use, capacity, profitability.

Owner decisions required: price/tax treatment; billing provider/source of truth; benefits; usage limits/rollover; overuse; booking priority; blackout dates; cancellation/pause/failed-payment/refund/renewal/inactive-member policies; costs included in profitability; sharing/transfer rules; notices/consent.

Acceptance tests: active member with valid entitlement can book; expired/cancelled member cannot consume new entitlement; duplicate payment/webhook does not grant benefits twice; cancellation follows chosen rule; every adjustment has actor/reason/timestamp; reported revenue reconciles to authoritative records.

### 7.3 Artist Development Plan booking and restrictions

Purpose: Let eligible artists book development support while preserving an agreed plan, capacity, eligibility and approval history.

Workflow: collect/confirm artist profile → assess eligibility (documented rubric) → create dated development plan → define milestones/owners → allow only permitted booking types/times → hold/complete sessions → record outcomes/follow-up → review milestone progress → update plan with history/approval.

Owner decisions required: who qualifies; application/assessment stages; plan duration; included consultations; booking frequency/caps; cancellations/no-shows; approval roles; review cycle; artist-visible information; which milestone failures pause/alter access.

Acceptance tests: ineligible artist cannot book restricted service; approved artist can book within policy; capacity conflicts prevented; plan-rule changes don't erase prior versions; milestone completion requires evidence where defined; artist portal visibility limited to approved content.

### 7.4 Stem requests, delivery deadlines, and inactive-member rules

Workflow: request submitted → eligibility/service policy checked → approved/quoted → due date calculated from approved commitment → engineer assigned → files uploaded to private storage → format/name/QC checklist completed → authorized delivery link created → client notified → receipt/feedback logged → link expires/revoked per policy.

Owner decisions required: what stem exports are included; price if not; formats/sample-rate/bit-depth; normal/expedited deadline; limits per project; revision/correction policy; file retention; inactive-member definition; notification schedule; post-cancellation access; whether raw project files are included.

Acceptance tests: unauthorized user cannot request/download another client's stems; private link expires/revoked; incomplete QC blocks final delivery where required; inactive-member behavior follows policy; file metadata/version/audit remain after link expiry.

### 7.5 Mixing and mastering, revisions, quality control, and final delivery

Workflow: create work order from session/project → confirm source materials/technical requirements → record engineer/due date → produce versioned mix/master → present preview under scoped access → record client revision request as new item → check approved revision limit/scope → execute/version changes → run technical QC → require internal approval where policy says → produce final delivery with metadata/receipt.

Owner decisions required: what counts as one revision; included count; out-of-scope definition; who may request; deadline/turnaround; loudness/format/metadata standards; QC approver; approval threshold; delivery formats; archive/retention; ownership/rights; dispute/correction policy.

Acceptance tests: every version traceable; prior versions not overwritten; over-limit requests flagged for a business decision; final delivery cannot be released before required QC/approval; delivery access obeys client/project policy; client sees only the released version.

### 7.6 Artist milestones, release approvals, distribution metadata, and reporting

Workflow: create release project from approved template → assign deliverables/dates → collect required metadata → validate required fields → collect rights/ownership evidence and approvals → log distribution submission reference/status → track campaign/content activities → produce artist-facing progress report from authorized data.

Owner decisions required: mandatory metadata per channel; who verifies rights/credits; identifier fields used; release lead times; approval roles; who may approve artwork/masters; post-submission change process; artist-report audience/visibility; separate distributor API existence.

Acceptance tests: incomplete required metadata cannot be marked ready; rights approval traceable; unapproved master/artwork cannot be marked final; each status update has an actor/source; artist reports don't expose other artists or internal notes.

### 7.7 Radio 107.5 continuous schedule, rotation, broadcast incidents, and Radio Drops

Workflow: maintain schedule covering all defined broadcast hours → validate no unintended gaps/conflicts → prepare automated rotation queue per approved rules → validate every asset and its rights/airing rules → run Radio Drop test playback on the relevant playout path → publish/schedule rotation → monitor reported stream/playout health if an authorized source exists → create incident on expected-broadcast failure → notify on-call → record fallback/silence/backup action → record recovery time and post-incident review.

Owner decisions required: exact broadcast schedule/time zone; rotation weights/separation rules; emergency playlist; monitoring source/API; outage definition; escalation/on-call responsibility; incident response target; Radio Drop format/loudness/duration/expiry; test procedure; sponsor/ad separation; rights restrictions; Airtime Pro API read/write scope.

Acceptance tests: all schedule periods covered; conflict/gap detected; invalid/expired asset blocked; Radio Drop tested and result saved; simulated playout failure creates a visible incident/alert; repeated incident webhook deduplicated; manual fallback recorded. Do not claim continuous broadcast monitoring unless the station's real monitoring system is connected.

### 7.8 Live event production budgets and execution

Workflow: enquiry captured → client/scope qualified → draft proposal/estimate created → event confirmed → venue/technical rider recorded → crew/equipment allocated with conflict checks → budget baselined → run-of-show tasks assigned by time/owner → event-day status/incidents captured → actual costs/changes reconciled → post-event report/profitability calculated from approved definitions.

Owner decisions required: budget categories; approval thresholds; deposits/payment schedule; quote validity; change-order authority; crew rates/shift rules; equipment ownership/rental cost; contingency; cancellation policy; incident classification; profit formula; tax/accounting source; which roles see margins.

Acceptance tests: confirmed event has required assignments/schedule; double-booked crew/equipment rejected/flagged; changes retain prior estimate/baseline; actual costs not confused with estimates; post-event margin matches defined arithmetic/source transactions; private vendor/staff/financial details not exposed to clients.

### 7.9 Digital Media franchises, weekly targets, acquisitions, approvals, and calendar

Workflow: create content idea under a franchise → identify source/acquisition path → record permission/rights status → plan output/due date against weekly target → assign researcher/editor/producer → create scripts/assets/versions → collect editorial/brand approvals → schedule channel/time → publish via authorized integration or record manual publication → save URL/performance snapshot → compare actual weekly output to target.

Owner decisions required: official franchise names/descriptions; weekly quantity targets; target platforms; publication schedule/time zones; editorial/brand approvers; rights/consent rules for acquired material; reuse/licensing terms; asset retention; performance definitions; whether APIs permit automated publishing/analytics.

Acceptance tests: content cannot be marked ready without required source/rights checks; approval changes audited; scheduled items show conflicts/missed dates; published items link to a real URL or explicitly say manual; target-vs-actual report uses the approved period and only released records.

## 8. Financial management: exact boundaries and source of truth

A Square payment, an invoice, a deposit, a refund, a manual expense and recognized revenue are different facts — never add them together as if they meant the same thing. Decide first whether DISCO OS is (a) an operational finance layer tracking estimates/references/status while another accounting system stays authoritative, or (b) a finance/accounting product with approved accounting rules and controls. The safer starting assumption is (a).

Before building profit-and-loss or revenue dashboards, define: currency per document/org base currency/exchange-rate source; invoice numbering/legal entity/tax rules/period boundaries; the distinct categories (estimates, accepted quotes, invoices, deposits, partial payments, unpaid balances, refunds, chargebacks, expenses, vendor bills, recognized revenue); whether Square or an accounting system is authoritative; who may view/create/adjust/void/export/approve each record; thresholds/dual-approval rules; immutable audit detail (actor/time/old-new/reason/source/external ID/approval); profit formula and included/excluded costs; tax/accounting jurisdiction and required review.

Each dashboard number must link to its records and state period, currency, inclusion rules, and whether it is estimated, paid, refunded, reconciled, or recognized.

## 9. Integration specifications, not generic "connect this service" requests

For each integration, write a one-page contract first: business purpose; source of truth; objects and direction; authorization; mapping; event behaviour (create/update/cancel/refund/delete, ordering, duplicates, signature validation); reliability (timeout/rate-limit/retry/idempotency/dead-letter/manual recovery); security (secret location, data minimized, access role, retention, redaction); observability (last success/failure, run history, error detail, alert owner); acceptance (allowed/denied/sandbox/duplicate/cancel-update/recovery cases); disconnect (revoke, pause, retain/delete per policy).

Specific notes: **Square** — use the official Node SDK server-side, preserve Square IDs, match by stable external ID first (contact matching only as reviewed fallback), handle create/modify/cancel/refund/retry separately, verify webhook signatures and dedupe, display failures with safe replay. **Gmail/Google** — decide scope (read/draft/send/labels) before connecting, request the smallest OAuth scope, start with drafts/limited metadata; the API client package doesn't decide consent or policy. **Airtime Pro** — verify real API availability/permissions/rate limits/objects first; document exactly what's readable/writable; fall back to controlled CSV/manual workflow if unavailable, and never claim broadcast-failure detection without a working health data source. **Websites** — may stay on current hosts; add a registry (owner/domain/host/CMS link/forms/health/analytics/last verification) rather than claiming DISCO can edit/deploy them without separately confirmed access.

## 10. Background jobs and event processing

A background job runs after a web request ends (reminders, webhook processing, reports, retries). A visual automation canvas does not run jobs by itself — a separate runtime must execute the workflow and track its state.

Minimum job system design: job registry (type, input shape, owner module, permission, retry rule, version); durable queue; execution record (job ID, org, source event, schedule, attempts, outcome, safe error summary); idempotency key; retry/backoff (transient only, not permanent failures); dead-letter state; pause/resume/replay with audit; schedules with time zones (test DST); access control on private payloads; alerts on queue age/repeated failure/backlog/gaps/dead-letter growth; payload minimization (references, not copies of secrets).

Needed eventually for: reminders, booking/payment sync, webhook intake, recurring follow-ups, division reports, approved outreach email, media processing/exports, AI agent schedules, membership renewals/entitlement checks.

## 11. Design system and user experience rules

One DISCO visual system, not per-module styling. Define before building many pages: brand colours/typography/icon style/spacing/radius/shadows/light-dark behavior; component states (normal/hover/focus/disabled/loading/success/warning/error); responsive navigation; org switcher/role-aware dashboards/global search/notifications/approvals; standard page anatomy (title/breadcrumb/primary action/filters/content/side detail/activity history); standard table features (search/filter/saved views/sort/paginate/bulk-confirm/export-authorization/empty states); standard form behavior (plain labels, required-field rules, inline validation, save/cancel, unsaved-change warning, success/failure message); accessible focus order/keyboard nav/contrast/screen-reader labels/touch targets; responsive complex-view behavior.

shadcn/ui, Radix UI Primitives, TanStack Table and cmdk can supply mechanics; they do not define DISCO's brand, data rights, or query logic — that stays DISCO-specific work.

## 12. Traceability matrix and feature register

Maintain `docs/FEATURE_REGISTER.md` as the live ledger. Every row needs: requirement ID/wording; module/owner; user/role; start condition/workflow; data records/fields; permission/approval; integration/source of truth; metrics; acceptance criteria; tests (success/denial/failure/duplicate/recovery); release phase/status; evidence (links to code/test/deployment/decision/docs).

A page, button, table, or successful mock request cannot be marked "released" by itself.

## 13. The complete checklist translated to system requirements

The 35 platform areas map to modules, shared data, tests, and release stages: (1) executive dashboard, (2) multi-company, (3) CRM, (4) sales/leads, (5) projects, (6) tasks/workflows, (7) divisions, (8) AI workforce, (9) AI assistant, (10) automation centre, (11) calendar, (12) communication, (13) email/outreach, (14) finance/accounting, (15) Square, (16) websites, (17) documents/files, (18) media library, (19) equipment/inventory, (20) employees/teams, (21) meetings/approvals, (22) marketing, (23) reports/BI, (24) notifications, (25) customer portal, (26) knowledge/SOPs, (27) integrations/API management, (28) admin/settings, (29) security/access, (30) search/command bar, (31) mobile workspace, (32) platform-wide functions, (33) connected system, (34) navigation, (35) build priorities. Each needs its own necessary system and completion evidence and a phase — see `docs/BUILD_PLAN.md` and `docs/FEATURE_REGISTER.md` for this repository's current mapping of these areas.

## 14. Security, privacy, and recovery acceptance plan

Create a threat model before production data is introduced: cross-company leaks; stolen accounts; overpowered staff/AI accounts; public file links; leaked keys; forged/replayed webhooks; malicious uploads; spam; accidental bulk export; unsafe AI instructions; billing mistakes; lost/corrupted data.

Required controls: MFA for privileged users where supported, with a defined recovery path; session length/inactivity/sign-out/reset/offboarding policy; RLS on every tenant-owned table, tested as several roles including no membership; server-side authorization on mutations/integrations (never trust a browser-supplied org ID alone); restricted upload type/size/path with a malware/validation policy decided before broad uploads; rate limits on sign-in, public forms, exports, webhooks, AI requests; retention/deletion/legal-hold/backup-deletion/audit-log-retention policy decided before collecting sensitive data; webhook signatures/timestamp-replay/idempotency/redacted logging; auditable admin/role/financial/export/sensitive actions; jurisdiction-appropriate privacy/data-processing requirements; a written incident-response procedure.

Agree RPO (how much recent data loss is tolerable) and RTO (how long downtime is tolerable) before relying on the platform. Supabase Free has no automatic backups and may pause after inactivity; paid-plan backups have limited retention and are not sufficient until restoration is actually tested and rehearsed with duration/gap/owner/follow-up recorded.

## 15. Feature definition of done

Not done because a page exists, a button responds, a table was created, a sample record appears, a mock API succeeds, or Claude says so. Done only when: the correct user can complete the intended outcome; required records/relationships save with correct org/division/client links; an unauthorized user cannot read or change the data via page, API, or direct query; business rules/approvals are enforced server/database-side, not only in the display; every important state change has a history record and responsible actor/source; loading/empty/invalid/denied/timeout/partial-failure/recovery states make sense; integrations use sandbox/test accounts with duplicate/cancellation/failure/retry tests where applicable; accessibility and desktop/tablet/mobile behavior meet the agreed standard; CI commands pass with retained/linked output distinguishing passed/failed/skipped/not-run; preview deployment, migration and rollback/recovery behavior are documented; the live feature register links to implementation, decisions, tests, docs and release evidence.

## 16. Development phases and order

No three-day cap — finish the whole system without sacrificing correct business logic or security, in vertical slices (screen + database change + permissions + rules + tests + docs + deployment per slice). Phase 0 repository/account audit (no production changes, no invented data) → Phase 1 identity/multi-company/security/design-system foundation → Phase 2 shared work foundation (CRM/projects/tasks/calendar/notifications) → Phase 3 studio workflows (membership/Crash Test/booking/stems/mix-master/QC/delivery, after policy is settled) → Phase 4 artist development → Phase 5 radio and digital media → Phase 6 live events and financial operations → Phase 7 integrations/background jobs/client portal → Phase 8 AI/automation/reporting/media scale. Phases may overlap only when independent and not conflicting on shared schema/access/product decisions.

## 17. Testing strategy and useful repositories

Combine test types while building, not after: business rules (Vitest), UI behavior (React Testing Library), API simulation (MSW), database/RLS (pgTAP-style or direct simulated-role SQL), full browser journeys (Playwright), provider sandbox behavior, deployed behavior (Vercel Preview), runtime errors (Sentry, optional). CI should run the project's real lint/type/build/relevant tests on every pull request; run critical RLS and browser tests before release; never use production payment credentials in ordinary tests; document any skipped test with owner/reason/expiry rather than silently skipping.

## 18. Cost and license planning

Confirm current terms before turning on production billing — provider pricing changes over time. Budget separately for: Claude Code plan/usage; GitHub plan/Actions; Vercel commercial plan/seats/usage; Supabase paid plan/compute/storage/egress/backups; AI provider usage; Square/Google/Airtime Pro provider plans; storage/media egress/retention; background job/monitoring/email services. Record exact component/version/source/license/changes/notices in `THIRD_PARTY_NOTICES.md`; review AGPL/commercial-split licensed repositories (e.g. a CRM reference under AGPLv3, an automation reference with mixed licensing) at the file level before reusing any of their code.

## 19. How to use public repositories without importing the wrong system

A public repository can be a package, starter, component library, or full product — use it according to type, and say explicitly whether something is an installed package, a copied component, a design reference, or a separate service. Prefer small packages/components over full products; if a package is incompatible, preserve the interface contract and replace the implementation rather than depending on an abandoned codebase.

## 20. Claude Code project instructions

See this repository's `CLAUDE.md`, adapted from this section for the actual state of this codebase.

## 21. Copy-ready Claude Code cloud prompts

The guide provides six reusable prompt templates: (1) complete repository/account audit before implementation; (2) build one approved feature slice; (3) add an external service connection; (4) build a background job; (5) add an AI or automation action; (6) release verification. Use their structure — confirm the approved rule/scope first, implement one complete vertical slice, use sandbox/synthetic data, run real checks, report actual results — rather than re-deriving a workflow from scratch each time.

## 22. Operating and release checklist

Before a production release, verify: repo↔Vercel project is correct; Preview branches can't reach production secrets and the production branch is protected; the Vercel plan fits intended (commercial) use; Supabase dev/production projects are separate; production secrets live only in provider settings for the right environment; migrations were applied and tested in development with a verified backup/restore plan; every tenant table/action/route/bucket/export/portal link has positive and negative permission tests; the preview matches the requirement and design system on desktop and mobile; financial figures reconcile to specified sources/period/currency/formula; integrations have real sandbox results, signature checks and visible retry; jobs have monitoring/retry limits/dead-letter/pause-replay ownership; no page claims an unavailable integration or unfinished feature is active; a full post-release smoke test has been run; incident response, account recovery, rollback and restore steps are written and assigned.

## 23. Current decision register for the owner

Kept in full in this repository as `docs/DECISIONS_NEEDED.md`, which must not be silently resolved by invention:

- Exact organizations and legal/business boundaries.
- Employee/contractor/client/artist role names and access.
- Unlimited Membership benefits, limits, rollover, renewal, cancellation and inactivity.
- Crash Test service definition and booking rules.
- Artist Development Plan eligibility, booking limits and milestones.
- Stem inclusion, format, deadlines, access and inactive member rules.
- Mix/master revision limits, technical specifications, QC and final approval.
- Artist release requirements, metadata, rights checks, approvals and distribution path.
- Radio schedule, rotation, failure escalation, Radio Drop specification and monitoring source.
- Event budget formulas, crew rates, riders, equipment and approval thresholds.
- Digital media franchise list, weekly targets, platform, rights and approvers.
- Financial source of truth, currency, tax, periods, invoice rules and revenue recognition.
- Airtime Pro API capabilities and Square locations/services.
- Data retention, deletion, privacy, legal jurisdiction and recovery targets.
