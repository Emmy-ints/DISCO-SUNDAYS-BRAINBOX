import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createE2eAdminClient } from "./service-role-client";
import { generateTotp } from "./totp";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");
const testUser = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as {
  id: string;
  email: string;
  password: string;
};

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill(testUser.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/**
 * `/dashboard/team` is the UI for `memberships_insert`/`_update`/`_delete`
 * RLS (already existed and was already RLS-verified — see
 * docs/FEATURE_REGISTER.md's "Manage memberships" row, previously "no UI
 * yet"). Those policies are `has_org_role_with_mfa`-gated exactly like
 * `divisions_update` (see tests/e2e/divisions.spec.ts and
 * src/app/(dashboard)/dashboard/team/actions.ts), so this test follows the
 * same negative/positive shape: confirm the write is blocked and explained
 * at `aal1`, then enroll a throwaway factor to reach `aal2` and confirm
 * adding/editing/suspending/removing a team member all succeed.
 *
 * As with divisions.spec.ts, the enrollment step hits the same
 * pre-existing, sandbox-only proxy quirk documented in docs/TESTING.md, so
 * in this sandbox the positive-case UI assertions below don't run; see
 * docs/TESTING.md for how the positive case was instead verified live,
 * directly against the dev project's RLS with a simulated aal2 claim.
 *
 * Adding a member invites a brand-new throwaway user (no account with this
 * email exists yet), so cleanup deletes that `auth.users` row — its
 * `profiles` row and the new `memberships` row both cascade from that
 * delete, no separate cleanup needed for either.
 */
test("Team page blocks membership writes at aal1 and allows them once the session reaches aal2", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  const invitedEmail = `e2e-team-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  let enrolledFactor = false;

  try {
    // --- Negative case: no MFA factor yet, session is aal1. ---
    await page.goto("/dashboard/team");
    await expect(page.getByRole("heading", { name: "Team", exact: true })).toBeVisible();
    await expect(page.getByText(/needs a completed MFA check/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add member" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save roles" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Suspend" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
    // The signed-in owner's own row is still listed, read-only.
    await expect(page.getByText("(you)")).toBeVisible();

    // --- Reach aal2: enroll and verify a throwaway factor. ---
    await page.goto("/dashboard/account/security");
    await page.getByRole("button", { name: "Add authenticator app" }).click();
    await expect(page.getByText(/Setup key:/)).toBeVisible();
    const setupKeyText = await page.getByText(/Setup key:/).innerText();
    const secret = setupKeyText.replace("Setup key:", "").trim();
    await page.getByLabel("6-digit code").fill(generateTotp(secret));
    await page.getByRole("button", { name: "Verify and enable" }).click();
    await expect(page.getByText("Enabled.")).toBeVisible();
    enrolledFactor = true;

    // --- Positive case: now at aal2, membership writes should succeed. ---
    await page.goto("/dashboard/team");
    await expect(page.getByText(/needs a completed MFA check/)).toHaveCount(0);

    await page.getByLabel("Email").fill(invitedEmail);
    await page.getByRole("checkbox", { name: "Staff", exact: true }).check();
    await page.getByRole("button", { name: "Add member" }).click();
    await expect(page.getByText(invitedEmail)).toBeVisible();

    // No direct FK between memberships.user_id and profiles.id for
    // PostgREST to embed (see the identical comment in page.tsx) — look up
    // the invited user's id by email first, then their membership row.
    const { data: invitedProfileAfterAdd } = await admin
      .from("profiles")
      .select("id")
      .eq("email", invitedEmail)
      .single();
    const { data: afterAdd } = await admin
      .from("memberships")
      .select("id, role, status")
      .eq("user_id", invitedProfileAfterAdd!.id)
      .single();
    expect(afterAdd?.role).toEqual(["staff"]);
    expect(afterAdd?.status).toBe("active");
    const newMembershipId = afterAdd!.id;

    const row = page.locator("li", { has: page.getByText(invitedEmail) });
    await row.getByRole("checkbox", { name: "Finance", exact: true }).check();
    await row.getByRole("button", { name: "Save roles" }).click();
    await expect(row.getByRole("checkbox", { name: "Finance", exact: true })).toBeChecked();

    const { data: afterRoleChange } = await admin
      .from("memberships")
      .select("role")
      .eq("id", newMembershipId)
      .single();
    expect(afterRoleChange?.role).toEqual(expect.arrayContaining(["staff", "finance"]));

    await row.getByRole("button", { name: "Suspend" }).click();
    await expect(row.getByText("suspended")).toBeVisible();

    const { data: afterSuspend } = await admin
      .from("memberships")
      .select("status")
      .eq("id", newMembershipId)
      .single();
    expect(afterSuspend?.status).toBe("suspended");

    await row.getByRole("button", { name: "Reactivate" }).click();
    await expect(row.getByText("active", { exact: true })).toBeVisible();

    await row.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText(invitedEmail)).toHaveCount(0);

    const { data: afterRemove } = await admin
      .from("memberships")
      .select("id")
      .eq("id", newMembershipId)
      .maybeSingle();
    expect(afterRemove).toBeNull();
  } finally {
    const { data: invitedProfile } = await admin
      .from("profiles")
      .select("id")
      .eq("email", invitedEmail)
      .maybeSingle();
    if (invitedProfile?.id) {
      await admin.auth.admin.deleteUser(invitedProfile.id);
    }

    if (enrolledFactor) {
      await page.goto("/dashboard/account/security");
      const removeButton = page.getByRole("button", { name: "Remove authenticator app" });
      if ((await removeButton.count()) > 0) {
        await removeButton.click();
        await expect(page.getByText("No authenticator app is set up yet.")).toBeVisible();
      }
    }
  }
});
