# Testing

## Automated checks (run on every change)

- `npm run typecheck` — typecheck
- `npm run lint` — ESLint
- `npm run build` — production build (also catches server/client boundary
  mistakes Next.js only flags at build time)
- `npm test` — Vitest unit tests

These four run in CI on every push (`.github/workflows/ci.yml`), without
any Supabase secret — the build succeeds with no env vars set because every
route that touches Supabase is request-time dynamic, not build-time static.

## Row Level Security — how it's actually verified, not assumed

A migration that adds or changes RLS is not considered done until it has
been exercised as more than one role in the **live development Supabase
project**, via `mcp__Supabase__execute_sql`, using simulated JWT claims:

```sql
select set_config('request.jwt.claims', json_build_object('sub','<user-uuid>','role','authenticated')::text, false);
set role authenticated;
-- ... assertions as that user ...
reset role;
```

`auth.uid()` reads `request.jwt.claims ->> 'sub'`, so this reproduces
exactly what PostgREST sets up per request, without needing a real
password-based session. Any test user referenced this way must actually
exist in `auth.users` (foreign keys require it) — insert minimal throwaway
rows, run the assertions, then **delete them again** in the same session
(cascades clean up their memberships/orgs/audit rows). Never leave test
rows in a project, dev or production.

For each new policy, verify at minimum:

- The intended role **can** do the allowed thing (positive case).
- A user with no relationship to the record **cannot** read or write it
  (cross-tenant isolation — this is the one that actually matters).
- `anon` (signed out) gets nothing.
- Any privilege-escalation path that looks plausible (e.g. "can a lower
  role grant itself a higher one by inserting/updating its own row?") is
  tried and confirmed blocked.

### What this caught during the Phase 1 foundation build

- `anon`/`authenticated` initially lacked `EXECUTE` on the `SECURITY
  DEFINER` helper functions used inside RLS policies, which turned a
  "no rows" case into a hard Postgres permission error instead — fixed by
  granting `EXECUTE` on `is_org_member`/`has_org_role` to both roles (they
  only ever report facts about the *caller's own* membership, so this is
  safe) while keeping `create_organization` restricted to `authenticated`
  and trigger-only functions ungrantable to anyone.
- Deleting an organization failed outright: the cascade-delete of its
  memberships fired an audit trigger that tried to log against the
  organization that was disappearing in the same statement, violating
  `audit_log`'s own foreign key. Fixed by skipping that specific log entry
  when the parent organization no longer exists (the org deletion itself is
  the meaningful event; see `20261215090200_fix_audit_trigger_on_cascade_delete.sql`).

Both were found by actually attempting the operations above, not by
reading the policy SQL and assuming it was correct — read-only review would
have missed both.

## Browser end-to-end tests (Playwright)

`tests/e2e/` drives the real pages in a real browser against the live
**development** Supabase project — not a mock. It covers: sign-in → the
create-organization prompt → creating an org → seeing it on the dashboard
with the right role label; a wrong-password attempt being rejected; and a
signed-out visit to `/dashboard` redirecting to `/sign-in`.

Run it locally with:

```bash
SUPABASE_SERVICE_ROLE_KEY=<your dev project's service-role key> npm run test:e2e
```

`tests/e2e/global-setup.ts` uses that key, in a Node script that never
ships to the browser, to create one throwaway, pre-confirmed test user via
the Supabase Admin API (`auth.admin.createUser` with `email_confirm:
true`) — deliberately not by driving the real sign-up form, since that
requires an actual email confirmation an automated run can't complete, and
auto-confirming only this one test user leaves the public sign-up flow's
email requirement untouched. `tests/e2e/global-teardown.ts` deletes the
organizations that user created (cascading their memberships/divisions/
audit rows) and then the user itself, every run — same "never leave test
rows in a project" rule as the RLS testing above.

**Why this isn't wired into CI**: it needs `SUPABASE_SERVICE_ROLE_KEY` as a
secret, which no CI pipeline is configured with yet, and every run writes
to the live dev project. Add it to CI only once that secret is deliberately
provisioned there (a decision for whoever administers the Supabase
project), not by generating a key default for it.

## MFA

See `docs/MFA.md` for the design. Testing status, split by layer:

- **RLS/DB layer — verified live**, against the real dev project, the same
  way as the rest of this document (simulated JWT claims, `aal1` vs
  `aal2`): AAL-gated mutation enforcement for organization rename,
  division toggle, and membership insert (blocked at `aal1`, allowed at
  `aal2`); the pre-existing owner-grant sub-check still composes correctly
  under the new gate; per-role/per-org configurability (changing
  `mfa_required_roles` changes behavior for exactly the roles listed, nothing
  else); recovery-code generation, one-time redemption, reuse rejection,
  cross-user isolation, and bogus-code rejection; `anon` degrading to zero
  rows rather than a hard permission error.
- **Browser E2E (`tests/e2e/mfa.spec.ts`) — written, not yet run to
  completion.** It drives the real enrollment UI, computes real TOTP codes
  from the secret Supabase returns (`tests/e2e/totp.ts` — a small
  dependency-free RFC 6238 implementation, not otpauth/a mocked clock), and
  covers: the reminder banner and its dismissal; a wrong code rejected
  during enrollment; a correct code enrolling and revealing recovery codes;
  sign-out/sign-in requiring the `/mfa/verify` challenge, a wrong code
  rejected there too; and recovery by code, including that the same code
  can't be reused afterward.

  **It cannot currently run past `global-setup.ts`'s first step** (creating
  the pre-confirmed test user), because the `SUPABASE_SERVICE_ROLE_KEY`
  configured for this environment is rejected by Supabase — confirmed by
  actually running it:

  ```
  Error: Failed to create E2E test user: Invalid API key
  ```

  This is not a code issue to fix here: it needs the project's real
  service-role secret (Supabase Dashboard → Project Settings → API keys →
  `service_role`, **not** the anon/publishable key), set as this
  environment's saved credential for `ombmewirkwqssvfjehxe.supabase.co`.
  **Do not treat MFA as fully tested — and do not start Phase 2 on the
  strength of this document alone — until this has actually been run and
  passed.** The existing `auth-flow.spec.ts` suite is blocked by the same
  issue (it uses the same `global-setup.ts`), so this isn't new: it was
  true, silently, since Phase 1.

## What "tested" does not mean yet

Session-length/inactivity policy and branded UI are still open per
`docs/DECISIONS_NEEDED.md` and `docs/BUILD_PLAN.md` — nothing to test
there until policy exists to test against.
