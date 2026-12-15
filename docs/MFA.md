# Multi-factor authentication (MFA)

## What this implements, and the one judgment call it makes

The request that drove this feature arrived as two paragraphs that pull in
different directions:

- Paragraph 1: implement MFA end to end (enroll, verify, sign in, recover,
  manage in account settings) and **require MFA for owners and
  administrators**.
- Paragraph 2: MFA is **optional**, skippable during onboarding ("Set up
  later"), reminded-but-dismissible, and enforcement is merely
  **configurable** — "so an owner can later require it for selected
  accounts or sensitive actions" — explicitly **"without blocking
  sign-in."**

Those can't both mean "MFA is mandatory at sign-in for owners/admins." The
design below resolves the tension by making the *default* configuration
satisfy paragraph 1 (owners and `org_admin`s are required, out of the box)
while the *mechanism* satisfies paragraph 2 (it's a per-organization,
per-role setting any owner can change, and it never blocks sign-in itself —
only specific sensitive mutations once signed in). If this isn't the
intended reading, `organizations.mfa_required_roles` is the one row to
change — see "Enforcement model" below.

## Enforcement model

- Every organization has an `mfa_required_roles` column
  (`membership_role[]`), defaulting to `{owner, org_admin}`.
- A session's **Authenticator Assurance Level** (AAL) is read from the JWT
  (`auth.jwt() ->> 'aal'`) via `session_aal()`. It's `aal1` for a normal
  password session, `aal2` once an MFA challenge has been completed.
- `has_org_role_with_mfa(org_id, roles)` is a drop-in replacement for the
  existing `has_org_role()` check: it returns true only if the caller's
  role both passes the normal role check **and** either isn't in that
  org's `mfa_required_roles`, or the session is at `aal2`.
- That function gates **mutations only** — renaming/deleting an
  organization, managing memberships (including the owner-grant sub-check),
  and toggling divisions. It does **not** gate reads, and it does **not**
  gate sign-in or creating one's first organization. This is what makes
  "require MFA for owners" and "don't block sign-in" both true at once: a
  required role can still sign in and look around at `aal1`; the moment
  they try to do something sensitive, RLS itself demands `aal2`.
- Because the check is per-role and per-organization (not global), an
  owner can expand or shrink the required-role set for their own
  organization from Account Security, and different organizations in the
  same install can have different policies.

See `supabase/migrations/20261215100000_mfa.sql` for the schema and
policies, and the "RLS verification" section of `docs/TESTING.md` for how
this was actually exercised (not just read) against the live dev project.

## User-facing flows

- **Enrollment** (`/dashboard/account/security`): scan a QR code (or enter
  the setup key manually) in an authenticator app, enter the 6-digit code
  to verify, then a one-time screen shows 10 recovery codes. Codes are
  never stored in plaintext — only a bcrypt hash of each
  (`mfa_recovery_codes.code_hash`, via `pgcrypto`).
- **Reminder / "set up later"**: a dismissible banner appears on every
  dashboard page for a signed-in user with no verified factor. Dismissing
  it ("Remind me later") sets `profiles.mfa_reminder_snoozed_until` 14 days
  out (`MFA_REMINDER_SNOOZE_DAYS` in `src/lib/mfa/constants.ts`); it
  reappears once that passes. There is no separate "onboarding" step with
  its own skip button — the banner *is* that prompt, shown from the first
  dashboard visit, so "set up later" and "dismiss a reminder" are the same
  action rather than two different code paths to keep in sync.
- **Sign-in challenge** (`/mfa/verify`): after a successful password
  sign-in, the client checks `getAuthenticatorAssuranceLevel()`. If the
  account has a verified factor (`nextLevel === 'aal2'` while
  `currentLevel === 'aal1'`), the user is sent to `/mfa/verify` to enter a
  code before landing on the dashboard. A user with no factor skips this
  entirely — sign-in is never blocked by MFA being unset.
- **Managing/removing a factor**: removing a verified factor
  (`supabase.auth.mfa.unenroll`) itself requires `aal2` — Supabase enforces
  this natively. The UI surfaces the resulting error with a pointer to sign
  out/in again or use recovery, rather than a generic failure.
- **Recovery** (`/mfa/recover`): for a signed-in user (AAL1 is enough —
  this is deliberately *not* gated behind the factor it's meant to
  replace) who has lost their authenticator. They submit one recovery
  code; `redeem_mfa_recovery_code` checks it against their own hashed codes
  only, atomically marks it used (race-safe — a code can't be redeemed
  twice, even under concurrent attempts), and only on success does the
  server action reach for the **service-role** Admin API
  (`src/lib/supabase/admin.ts`) to force-delete every MFA factor on the
  account. This is the one place the app uses the service-role key, and
  the reason it's needed: Supabase requires `aal2` to self-unenroll a
  verified factor through the normal API — the exact protection recovery
  has to be able to bypass, under proof of a recovery code, not a password
  alone. Recovery codes are cleared afterward; the user re-enrolls and
  gets a fresh set.
- **Security event log**: enrollment, un-enrollment (manual or via
  recovery), and failed verification attempts are appended to
  `user_security_events` (`log_mfa_event`, allow-listed event names only).
  Readable by the user themselves; not currently surfaced in the UI beyond
  that it exists for future "recent activity" screens or support
  investigations.

## What the business owner needs to set up

1. **TOTP must be enabled** in the Supabase project (Dashboard →
   Authentication → Sign In / Providers → Multi-Factor Authentication).
   This project's setting wasn't independently confirmable through the
   available tooling before building this — if enrollment fails with a
   "disabled"/"not enabled" error, this is the fix.
2. **`SUPABASE_SERVICE_ROLE_KEY`** must be set as a **server-only**
   environment variable (never `NEXT_PUBLIC_`) wherever this app runs
   (Vercel project settings, and locally in `.env.local` for development).
   `src/lib/supabase/admin.ts` throws a clear error naming this variable if
   it's missing, rather than silently degrading. This is required for the
   recovery flow to actually remove a lost factor — without it, a user who
   redeems a valid recovery code still can't get back into a protected
   action, because the old factor is never force-removed.
3. If rotating this key for any reason (e.g. it was ever pasted somewhere
   it shouldn't have been), update it in Vercel and locally — nothing else
   in the codebase caches or derives from it.

## Testing status — read this before treating MFA as "done"

Per explicit instruction, this feature is not to be marked complete on
code review alone. As of this writing:

- **Verified live, against the real dev Supabase project** (RLS/DB layer
  — see `docs/TESTING.md`): AAL-gated mutation enforcement (blocked at
  aal1, allowed at aal2) for organization rename, division toggle, and
  membership insert; the owner-grant sub-check still composes correctly
  under the new gate; per-role/per-org configurability (changing
  `mfa_required_roles` changes behavior for exactly the roles listed);
  recovery-code generation, one-time redemption, reuse rejection,
  cross-user isolation rejection, and bogus-code rejection; `anon` access
  degrading to zero rows rather than a hard permission error.
- **Not yet verified**: a real, interactive enroll → verify → sign-in →
  recovery browser flow (the "real flows" the original request asked for
  beyond the database layer), and the recovery action's force-unenroll
  step against the actual Admin API. Both need a working
  `SUPABASE_SERVICE_ROLE_KEY` — one to create a pre-confirmed throwaway
  test user (real sign-up requires email confirmation, which this dev
  project's mailer rate-limits well below what a test run needs), the
  other to exercise the same Admin-API call `recoverMfaAction` makes in
  production. The key saved in this environment is currently being
  **rejected by Supabase itself** (not a propagation delay — confirmed via
  the network proxy's own diagnostic header), so this is blocked on the
  business owner supplying the project's actual service-role secret (see
  "What the business owner needs to set up" above), not on anything
  further to build. **MFA should not be reported as fully tested until
  this is resolved and the flows in `tests/e2e/mfa.spec.ts` have actually
  run and passed.**
