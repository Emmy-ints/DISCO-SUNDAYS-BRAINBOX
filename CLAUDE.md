# DISCO OS instructions

## Product

DISCO OS is a business platform, with multi-organization support, built
for Disco Sundays — one organization with six divisions sharing core
people, contacts, projects, tasks, files, calendar, permissions and
activity history. EmmaForYou is explicitly not part of this platform's
scope (see `docs/DECISIONS_NEEDED.md` #1).
**Publishing & Sync Licensing stays OFF/ON HOLD** (seeded `enabled = false`
on every organization) until the business explicitly activates it — never
flip that default.

## Stack and workflow

Next.js (App Router, TypeScript) on Vercel; Supabase for Auth, Postgres
(RLS-protected) and Storage. Work from this GitHub repository in Claude Code
cloud sessions — do not build a parallel local-hosting workflow. Implement
one complete vertical slice (UI + server logic + migration + RLS + tests)
per change, not a page with no backing data model or a schema with no UI.

## Before schema or workflow changes

Update `docs/FEATURE_REGISTER.md` and `docs/DECISIONS_NEEDED.md`. Do not
invent business policy: pricing, membership entitlements, studio capacity
rules, approval authority, broadcast schedules, financial treatment, and
similar specifics must come from the business, not be guessed. Where a
decision is missing, add a configurable placeholder and log the decision
item rather than hard-coding an assumption.

## Database

- Every schema change is a versioned file in `supabase/migrations/`,
  applied to the development Supabase project (id in `docs/ARCHITECTURE.md`)
  via the Supabase MCP tools, never hand-run once and left undocumented.
- After any schema change, regenerate `src/lib/supabase/types.ts` from the
  live project and commit it in the same change.
- Every new table needs Row Level Security enabled and policies for each
  verb it actually uses — no table should ship without it.
- Verify RLS by simulated-role SQL (see `docs/TESTING.md`), not by
  inspection alone: a positive case (the right person can) and a negative
  case (the wrong person cannot) for every new policy, run and shown to
  pass, with any test data cleaned up afterward.

## Secrets

Never put a value into `NEXT_PUBLIC_*` that isn't safe for a browser to see.
The Supabase service-role key is server-only and not used anywhere in this
app yet — if a future feature seems to need it, treat that as a signal to
find an RLS-respecting approach first, or stop and ask.

## Completion

A feature is not done because a page renders. It is done when: the right
user can complete the journey end to end; an unauthorized user is denied
(tested, not assumed); every important state change is recorded in
`audit_log`; loading/empty/error/denied states are handled; `npm run lint`,
`npx tsc --noEmit`, `npm run build` and relevant tests pass; and
`docs/FEATURE_REGISTER.md` reflects the real status.
