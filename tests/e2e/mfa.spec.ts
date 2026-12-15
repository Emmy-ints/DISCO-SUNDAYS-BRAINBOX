import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { generateTotp } from "./totp";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");
const testUser = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as {
  email: string;
  password: string;
};

const SECRET_FIXTURE_PATH = path.join(__dirname, ".auth", "mfa-secret.json");

function saveSecret(secret: string) {
  fs.writeFileSync(SECRET_FIXTURE_PATH, JSON.stringify({ secret }));
}

function loadSecret(): string {
  return (JSON.parse(fs.readFileSync(SECRET_FIXTURE_PATH, "utf-8")) as { secret: string }).secret;
}

/**
 * Drives the real MFA UI against the live dev Supabase project — no
 * mocked auth, no stubbed TOTP. `generateTotp` (tests/e2e/totp.ts) stands
 * in for the user's authenticator app: it computes the same 6-digit code
 * from the secret Supabase hands back during enrollment, which is saved to
 * SECRET_FIXTURE_PATH so later tests in this file can compute fresh codes
 * too (the secret is shown only once, at enrollment time, by design).
 *
 * Runs after auth-flow.spec.ts in the same test-user lineage (this suite
 * is not parallel — see playwright.config.ts), so the user already owns
 * one organization by the time these run. Tests in this file run in
 * sequence and depend on each other's state (enrollment before sign-in
 * challenge before recovery), hence `describe.serial`.
 */
test.describe.serial("MFA", () => {
  let recoveryCodes: string[] = [];

  test("reminder banner appears with no factor enrolled, and can be dismissed", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await expect(page.getByText("Add an authenticator app to protect your account.")).toBeVisible();

    await page.getByRole("button", { name: "Remind me later" }).click();
    await expect(
      page.getByText("Add an authenticator app to protect your account."),
    ).not.toBeVisible();

    await page.reload();
    await expect(
      page.getByText("Add an authenticator app to protect your account."),
    ).not.toBeVisible();
  });

  test("entering a wrong code during enrollment is rejected", async ({ page }) => {
    await page.goto("/dashboard/account/security");
    await page.getByRole("button", { name: "Add authenticator app" }).click();

    await expect(page.getByText(/Setup key:/)).toBeVisible();
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Verify and enable" }).click();

    await expect(page.getByText(/Incorrect code/)).toBeVisible();
  });

  test("enrolling with the correct code succeeds and shows recovery codes", async ({ page }) => {
    await page.goto("/dashboard/account/security");

    const alreadyEnrolling = await page
      .getByText(/Setup key:/)
      .isVisible()
      .catch(() => false);
    if (!alreadyEnrolling) {
      await page.getByRole("button", { name: "Add authenticator app" }).click();
      await expect(page.getByText(/Setup key:/)).toBeVisible();
    }

    const setupKeyText = await page.getByText(/Setup key:/).innerText();
    const secret = setupKeyText.replace("Setup key:", "").trim();
    saveSecret(secret);

    await page.getByLabel("6-digit code").fill(generateTotp(secret));
    await page.getByRole("button", { name: "Verify and enable" }).click();

    await expect(page.getByText("Enabled.")).toBeVisible();

    const codesBlock = page.locator("div.font-mono");
    await expect(codesBlock).toBeVisible();
    const text = await codesBlock.innerText();
    recoveryCodes = text.split(/\s+/).filter((c) => /^[0-9a-f]{5}-[0-9a-f]{5}$/i.test(c));
    expect(recoveryCodes.length).toBe(10);

    fs.writeFileSync(
      path.join(__dirname, ".auth", "recovery-codes.json"),
      JSON.stringify(recoveryCodes),
    );
  });

  test("signing back in requires the MFA code, and a wrong code is rejected before the right one succeeds", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);

    await page.getByLabel("Email").fill(testUser.email);
    await page.getByLabel("Password").fill(testUser.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/mfa\/verify/);

    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(/Incorrect code/)).toBeVisible();

    const secret = loadSecret();
    await page.getByLabel("6-digit code").fill(generateTotp(secret));
    await page.getByRole("button", { name: "Verify" }).click();

    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("a recovery code regains account access when the factor is unavailable", async ({
    page,
  }) => {
    const recoveryCodesPath = path.join(__dirname, ".auth", "recovery-codes.json");
    recoveryCodes = JSON.parse(fs.readFileSync(recoveryCodesPath, "utf-8")) as string[];

    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByLabel("Email").fill(testUser.email);
    await page.getByLabel("Password").fill(testUser.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/mfa\/verify/);

    await page.getByText("Lost access to your authenticator app?").click();
    await expect(page).toHaveURL(/\/mfa\/recover/);

    const code = recoveryCodes[0];
    await page.getByLabel("Recovery code").fill(code);
    await page.getByRole("button", { name: "Recover access" }).click();

    await expect(page).toHaveURL(/\/dashboard\/account\/security/);
    await expect(page.getByText("No authenticator app is set up yet.")).toBeVisible();

    // Reusing the same code again must now fail.
    await page.goto("/mfa/recover");
    await page.getByLabel("Recovery code").fill(code);
    await page.getByRole("button", { name: "Recover access" }).click();
    await expect(
      page.getByText("That recovery code is invalid or has already been used."),
    ).toBeVisible();
  });
});
