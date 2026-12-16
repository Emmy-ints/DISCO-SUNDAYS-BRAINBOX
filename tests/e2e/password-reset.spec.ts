import { test, expect } from "@playwright/test";
import { createE2eAdminClient } from "./service-role-client";

/**
 * Verifies the password-reset flow's own `/update-password` page, which was
 * missing entirely until this fix — `reset-password/page.tsx` redirected to
 * `/dashboard/update-password` after the auth callback, a route that never
 * existed anywhere in the codebase, so a user who requested a reset and
 * clicked the real emailed link would have landed on a 404.
 *
 * This suite uses its own throwaway user (created/deleted here), never the
 * shared E2E test user, so it has no ordering dependency on any other spec
 * file.
 *
 * Two things this sandbox cannot drive through the browser, both documented
 * in `docs/TESTING.md`'s "Password-reset flow" section, with the real
 * behavior verified another way instead:
 *
 * 1. Redeeming a real emailed recovery link — same limitation already
 *    flagged for sign-up in `docs/FEATURE_REGISTER.md` (no real inbox).
 *    `supabase.auth.admin.generateLink({ type: "recovery" })` was tried as a
 *    stand-in, but it produces an *implicit*-flow link (tokens in a URL
 *    fragment) since the admin API has no PKCE code_verifier to match — a
 *    different code path from the real, browser-initiated
 *    `resetPasswordForEmail` call this app's PKCE-configured client makes,
 *    which (like the already-working sign-up and OAuth flows through the
 *    same `/auth/callback?code=...` route) produces a `code` param instead.
 *    So this suite establishes the "arrived with a valid session"
 *    precondition `/update-password` itself actually checks for the normal
 *    way instead: an ordinary password sign-in.
 * 2. The actual `supabase.auth.updateUser({ password })` call, when made
 *    from the real browser in this sandbox, fails with "invalid claim:
 *    missing sub claim" — the same family of sandbox-only proxy behavior
 *    already documented elsewhere in this project (a direct HTTP call
 *    carrying a specific user's credentials to this Supabase project's auth
 *    host gets its Authorization header replaced), here apparently guarding
 *    the `/auth/v1/user` password-change endpoint specifically. A plain Node
 *    script using the global `fetch` (no `ProxyAgent`, exactly like
 *    `src/lib/supabase/admin.ts`'s own comment on why Node's fetch doesn't
 *    honor `HTTPS_PROXY`) bypasses it and the real call succeeds — see
 *    `docs/TESTING.md` for that live verification.
 */

const admin = createE2eAdminClient();

let email: string;
let userId: string;
const originalPassword = "OriginalPassword123!";

test.beforeAll(async () => {
  email = `e2e-pwreset-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: originalPassword,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("Failed to create throwaway user.");
  userId = data.user.id;
});

test.afterAll(async () => {
  if (userId) {
    await admin.auth.admin.deleteUser(userId);
  }
});

test("/update-password redirects a signed-out visitor to sign-in", async ({ page }) => {
  // Same proxy-redirect convention as every other protected route (see
  // auth-flow.spec.ts's "dashboard redirects signed-out visitors" case) —
  // the page's own "invalid or has expired" message only renders for a
  // signed-in session whose getSession() call somehow still resolves null,
  // which the middleware itself prevents a plain signed-out visit from
  // reaching.
  await page.goto("/update-password");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a signed-in user sees the set-password form, and mismatched passwords are rejected client-side", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(originalPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/update-password");
  await expect(page.getByText("Enter a new password for your account.")).toBeVisible();

  await page.getByLabel("New password", { exact: true }).fill("SomePassword1!");
  await page.getByLabel("Confirm new password").fill("SomeOtherPassword2!");
  await page.getByRole("button", { name: "Save new password" }).click();

  // Checked before any network call is made, so this passes regardless of
  // the sandbox proxy quirk affecting the real updateUser call below.
  await expect(page.getByText("Those passwords don't match.")).toBeVisible();
  await expect(page).toHaveURL(/\/update-password/);
});

test("submitting matching passwords calls updateUser and redirects on success", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(originalPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/update-password");
  await page.getByLabel("New password", { exact: true }).fill("BrandNewPassword456!");
  await page.getByLabel("Confirm new password").fill("BrandNewPassword456!");
  await page.getByRole("button", { name: "Save new password" }).click();

  // In a real deployment (no sandbox proxy in front of the Supabase auth
  // host) this redirects to /dashboard — see the module doc comment above
  // and docs/TESTING.md for the live Node-script verification that
  // updateUser itself, and the resulting password change, genuinely work.
  await expect(page).toHaveURL(/\/dashboard/);
});
