# Architecture

## Stack

- **Next.js 16** (App Router, TypeScript, Turbopack), deployed on **Vercel**.
- **Supabase** project `ombmewirkwqssvfjehxe` (org `uwsgesgilmaemxaoifza`,
  region `eu-central-2`) for Auth, Postgres, and (later) Storage. This is
  the **development** project; a separate production project must be
  created before go-live (see `docs/DECISIONS_NEEDED.md`).
- **Tailwind CSS v4**, CSS-variable design tokens in `src/app/globals.css`
  (placeholder palette — swap for DISCO's real brand once decided).
- Hand-rolled UI primitives in `src/components/ui/` built on Radix UI
  primitives + `class-variance-authority`, in the same spirit as shadcn/ui.
  The shadcn CLI itself was not used because it fetches component source
  from `ui.shadcn.com` at generation time, which is not guaranteed
  reachable from every build/dev environment this project runs in; the
  resulting components are visually and structurally equivalent.

## Request flow (auth)

1. `src/middleware.ts` runs on every request, refreshes the Supabase
   session from cookies via `src/lib/supabase/middleware.ts`, and redirects
   signed-out users away from anything outside `/sign-in`, `/sign-up`,
   `/reset-password`, `/auth/callback`.
2. Server Components and Server Actions read the session via
   `src/lib/supabase/server.ts` (cookie-based, respects RLS as the signed-in
   user — never the service-role key).
3. Client Components that need Supabase directly (forms) use
   `src/lib/supabase/client.ts` (anon key, also RLS-governed).
4. `src/lib/permissions/context.ts#getUserContext` is the one place that
   loads "who is signed in, and what orgs/roles do they have" — pages
   should use it rather than querying `memberships` ad hoc, so permission
   logic stays in one place as it grows.

The real access boundary is Postgres **Row Level Security**, not this
request flow — a direct REST/RPC call to Supabase is governed by the same
policies as the app.

## Database

See `docs/ERD.md` for the entity diagram and `supabase/migrations/` for the
exact, versioned schema. Summary of what exists after Phase 1:

- `organizations`, `profiles`, `memberships` (role + status), `divisions`
  (seeded per org; `publishing_sync_licensing` starts `enabled = false`),
  `audit_log` (append-only, no update/delete policy for any role).
- `public.create_organization(name, slug)` — the only way to create an
  organization; atomically creates the org, an `owner` membership for the
  caller, and the six seeded divisions. Direct `INSERT` into `organizations`
  is blocked by RLS.
- `public.is_org_member(org_id)` / `public.has_org_role(org_id, roles[])` —
  `SECURITY DEFINER` helpers used inside RLS policies (to avoid infinite
  recursion through `memberships`' own policies) and safe to call directly
  from the client for simple checks.

## Folder layout

```
src/
  app/
    (auth)/sign-in, sign-up, reset-password   — public auth pages
    auth/callback/route.ts                     — OAuth/email-link callback
    (dashboard)/                               — signed-in app shell
      layout.tsx, actions.ts, dashboard/page.tsx
  components/ui/        — hand-rolled primitives (button, input, label, card)
  lib/
    supabase/            — client.ts, server.ts, middleware.ts, types.ts
    permissions/         — roles.ts, context.ts
  middleware.ts
supabase/migrations/     — versioned SQL, applied via Supabase MCP tools
docs/                    — this folder
```

Later phases add division-specific route groups (e.g. `(studio)/`,
`(radio)/`) and their own `lib/` modules as each is specified — see
`docs/BUILD_PLAN.md`.
