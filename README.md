# DISCO OS

The operating platform for Disco Sundays (one organization, six divisions)
and any future businesses the platform's multi-organization support may
later host — recording & audio production, artist development & label
services, publishing & sync licensing (off until activated), radio &
media, live events, and digital media/content/technology. EmmaForYou is
explicitly not part of this platform's scope.

**Status: Phase 1 foundation + MFA.** Sign-up/sign-in, multi-organization
membership with Row Level Security, the six divisions (seeded per
organization, Publishing & Sync Licensing disabled by default), and
optional, per-org/per-role-configurable MFA (see `docs/MFA.md`) exist. No
division workflow (studio bookings, CRM, radio scheduling, events, finance,
etc.) is built yet — those require business-policy decisions first. See
`docs/DECISIONS_NEEDED.md` and `docs/FEATURE_REGISTER.md`.

## Stack

- **Next.js 16** (App Router, TypeScript) — deployed on **Vercel**
- **Supabase** — Auth, Postgres (with Row Level Security), Storage
- **Tailwind CSS v4** + hand-rolled Radix-based UI primitives (no shadcn CLI
  dependency, since its registry host isn't reachable from every build
  environment — see `docs/ARCHITECTURE.md`)

## Local development

```bash
npm install
cp .env.example .env.local   # fill in your Supabase project URL + anon key
npm run dev
```

No secret values are required for local development — the anon/publishable
key is safe to expose to the browser; all access control is enforced by
Postgres Row Level Security, not by keeping that key secret. The one
exception is `SUPABASE_SERVICE_ROLE_KEY` (server-only, never
`NEXT_PUBLIC_`): needed for the MFA recovery flow's force-remove-lost-factor
step (`src/lib/supabase/admin.ts`) and for E2E tests — see `docs/MFA.md`
and `docs/TESTING.md`.

## Scripts

| Command             | Purpose                      |
| -------------------- | ----------------------------- |
| `npm run dev`          | Start the dev server (Turbopack) |
| `npm run build`        | Production build                |
| `npm start`            | Run the production build        |
| `npm run lint`         | ESLint                          |
| `npm run typecheck`    | Typecheck                       |
| `npm test`             | Unit tests (Vitest)             |
| `npm run test:e2e`     | Browser E2E tests (Playwright) — needs `SUPABASE_SERVICE_ROLE_KEY` locally, see `docs/TESTING.md` |

Lint, typecheck, unit tests, and the production build run in CI on every push
(`.github/workflows/ci.yml`). The E2E suite is not in CI — it exercises the
real dev Supabase project and needs a secret CI isn't configured with.

## Database

Schema changes are delivered as versioned SQL migrations in
`supabase/migrations/`, applied to a development Supabase project first and
verified with RLS tests (see `docs/TESTING.md`) before they reach
production. Never apply a migration directly against a production project
without that verification step.

## Documentation

- [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md) — phase roadmap and current status
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — stack, layout, request flow
- [`docs/ERD.md`](docs/ERD.md) — entity relationships
- [`docs/PERMISSION_MATRIX.md`](docs/PERMISSION_MATRIX.md) — who can do what
- [`docs/FEATURE_REGISTER.md`](docs/FEATURE_REGISTER.md) — requirement-by-requirement status
- [`docs/DECISIONS_NEEDED.md`](docs/DECISIONS_NEEDED.md) — open business-policy decisions blocking later phases
- [`docs/TESTING.md`](docs/TESTING.md) — how changes are verified, including RLS
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — third-party licenses
