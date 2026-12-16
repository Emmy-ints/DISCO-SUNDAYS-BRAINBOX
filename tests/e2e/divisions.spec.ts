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
 * Real bug found while building this page (see docs/TESTING.md): the
 * `divisions_update` RLS policy (supabase/migrations/20261215100000_mfa.sql)
 * checks `has_org_role_with_mfa`, which additionally requires the session
 * to be at `aal2` for a role in the org's `mfa_required_roles`
 * (owner/org_admin by default) — a requirement this app had never
 * actually exercised from a live UI before (nothing else yet writes to
 * organizations/memberships/divisions). The shared E2E test user has no
 * MFA factor at this point in the suite (this spec runs before
 * mfa.spec.ts, alphabetically), so this test first confirms the page
 * correctly blocks and explains the write at `aal1` (the negative case),
 * then enrolls+verifies a throwaway factor itself to reach `aal2` and
 * confirms the write now succeeds (the positive case) — then removes
 * that factor again before finishing, so the shared user is back to
 * "no factor enrolled" for mfa.spec.ts's own first test, which depends on
 * exactly that starting state.
 *
 * The enrollment step below hits the same pre-existing, sandbox-only proxy
 * quirk documented in docs/TESTING.md for mfa.spec.ts's own enrollment
 * test (the proxy's host-wide credential injection clobbers the browser's
 * real Authorization header on GoTrue's /auth/v1/factors endpoint) — so in
 * this sandbox specifically, the positive-case assertions below don't run;
 * see docs/TESTING.md for how the positive case was instead verified live,
 * directly against the dev project's RLS with a simulated aal2 claim.
 *
 * Divisions are seeded once at org creation (auth-flow.spec.ts), not
 * throwaway rows created per-test, so the one division this test writes
 * to is restored to its original name/enabled value in a `finally` block
 * rather than deleted.
 */
test("Divisions page blocks writes at aal1 and allows them once the session reaches aal2", async ({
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
  const organizationId = membership.organization_id;

  const { data: division, error: divisionError } = await admin
    .from("divisions")
    .select("id, name, enabled")
    .eq("organization_id", organizationId)
    .eq("key", "radio_media")
    .single();
  if (divisionError || !division) {
    throw new Error(`Failed to look up radio_media division: ${divisionError?.message}`);
  }
  const original = { name: division.name, enabled: division.enabled };

  let enrolledFactor = false;

  try {
    // --- Negative case: no MFA factor yet, session is aal1. ---
    await page.goto("/dashboard/divisions");
    await expect(page.getByRole("heading", { name: "Divisions", exact: true })).toBeVisible();
    await expect(page.getByText(/needs a completed MFA check/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Disable" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Enable" })).toHaveCount(0);
    // All six seeded divisions still listed, read-only.
    await expect(page.getByText("radio_media")).toBeVisible();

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

    // --- Positive case: now at aal2, the write should succeed. ---
    await page.goto("/dashboard/divisions");
    await expect(page.getByText(/needs a completed MFA check/)).toHaveCount(0);

    const nameInput = page.locator(`#name-${division.id}`);
    const row = page.locator("li", { has: nameInput });
    await nameInput.fill("E2E Renamed Division");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(nameInput).toHaveValue("E2E Renamed Division");

    const { data: afterRename } = await admin
      .from("divisions")
      .select("name")
      .eq("id", division.id)
      .single();
    expect(afterRename?.name).toBe("E2E Renamed Division");

    const toggleLabel = original.enabled ? "Disable" : "Enable";
    await row.getByRole("button", { name: toggleLabel }).click();
    await expect(row.getByText(original.enabled ? "Disabled" : "Enabled")).toBeVisible();

    const { data: afterToggle } = await admin
      .from("divisions")
      .select("enabled")
      .eq("id", division.id)
      .single();
    expect(afterToggle?.enabled).toBe(!original.enabled);
  } finally {
    await admin
      .from("divisions")
      .update({ name: original.name, enabled: original.enabled })
      .eq("id", division.id);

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
