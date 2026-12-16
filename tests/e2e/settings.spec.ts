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
 * `/dashboard/settings` is the UI for `organizations_update`/`_delete`
 * RLS — both already existed and were already RLS-verified
 * (docs/FEATURE_REGISTER.md's "Organization deletion" row, previously
 * "no UI yet"). Both are `has_org_role_with_mfa`-gated exactly like
 * `divisions_update` and the team page's membership writes, so this test
 * follows the same negative/positive shape for the rename case.
 *
 * Deliberately does **not** exercise the delete form through the UI, even
 * in the positive (`aal2`) case: this spec runs against the shared E2E
 * test user's real, mutating organization, which every other spec file
 * depends on existing (tests run in one worker, alphabetically, per
 * playwright.config.ts) — actually deleting it here would corrupt every
 * later test, not clean up after itself. The delete action's positive
 * case is instead verified directly against RLS via SQL on a throwaway
 * org created solely for that check — see docs/TESTING.md.
 *
 * As with divisions.spec.ts/team.spec.ts, the enrollment step hits the
 * same pre-existing, sandbox-only proxy quirk documented in
 * docs/TESTING.md, so in this sandbox the positive-case UI assertions
 * below don't run.
 */
test("Settings page blocks organization writes at aal1 and allows a rename once the session reaches aal2", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("organization_id")
    .eq("user_id", testUser.id)
    .single();
  if (membershipError || !membership) {
    throw new Error(`Failed to look up organization: ${membershipError?.message}`);
  }

  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("name")
    .eq("id", membership.organization_id)
    .single();
  if (orgError || !org) throw new Error(`Failed to look up organization: ${orgError?.message}`);
  const originalName = org.name;

  let enrolledFactor = false;

  try {
    // --- Negative case: no MFA factor yet, session is aal1. ---
    await page.goto("/dashboard/settings");
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await expect(page.getByText(/needs a completed MFA check to rename or delete/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Danger zone" })).toBeVisible();
    await expect(
      page.getByText(/needs a completed MFA check to delete this organization/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete this organization" })).toHaveCount(0);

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

    // --- Positive case: now at aal2, renaming should succeed. ---
    await page.goto("/dashboard/settings");
    await expect(page.getByText(/needs a completed MFA check to rename or delete/)).toHaveCount(0);

    await page.getByLabel("Name").fill("E2E Renamed Org");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByLabel("Name")).toHaveValue("E2E Renamed Org");

    const { data: afterRename } = await admin
      .from("organizations")
      .select("name")
      .eq("id", membership.organization_id)
      .single();
    expect(afterRename?.name).toBe("E2E Renamed Org");

    // Delete form is now visible (aal2 + owner) but deliberately never
    // submitted — see the header comment above.
    await expect(page.getByRole("button", { name: "Delete this organization" })).toBeVisible();
  } finally {
    await admin
      .from("organizations")
      .update({ name: originalName })
      .eq("id", membership.organization_id);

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
