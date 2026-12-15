import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");
const testUser = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as {
  email: string;
  password: string;
};

/**
 * This file runs after auth-flow.spec.ts (alphabetical test-file order,
 * enforced by workers: 1 / fullyParallel: false in playwright.config.ts),
 * which has already created an organization for the shared test user and
 * made them its owner — owner has full contacts access (see
 * docs/PERMISSION_MATRIX.md), so there's no need to create another
 * organization here; there's also no UI to do so once a user already has
 * one (dashboard only offers the create-org form in the empty-membership
 * state).
 */
async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill(testUser.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("create, edit, and delete a contact, and manage its contact methods", async ({ page }) => {
  await signIn(page);

  await page.goto("/dashboard/contacts");
  await expect(page.getByRole("heading", { name: "Contacts", exact: true })).toBeVisible();
  await expect(page.getByText("No contacts yet")).toBeVisible();

  // Create
  await page.getByRole("link", { name: "New contact" }).click();
  await expect(page).toHaveURL(/\/dashboard\/contacts\/new/);
  await page.getByLabel("Name").fill("Ada Lovelace");
  await page.getByLabel("Company").fill("Analytical Engines Ltd");
  await page.getByLabel("Source").fill("referral");
  await page.getByLabel("Notes").fill("Met at the Phase 2 kickoff.");
  await page.getByRole("button", { name: "Create contact" }).click();

  await expect(page).toHaveURL(/\/dashboard\/contacts\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name: "Ada Lovelace" })).toBeVisible();
  await expect(page.getByLabel("Company")).toHaveValue("Analytical Engines Ltd");

  // Add a contact method
  await expect(page.getByText("No contact methods yet.")).toBeVisible();
  await page.getByLabel("Type").selectOption("email");
  await page.getByLabel("Value").fill("ada@example.com");
  await page.getByLabel("Primary").check();
  await page.getByRole("button", { name: "Add contact method" }).click();

  await expect(page.getByText("email:")).toBeVisible();
  await expect(page.getByText("ada@example.com")).toBeVisible();
  await expect(page.getByText("(primary)")).toBeVisible();

  // Edit the contact
  await page.getByLabel("Company").fill("Updated Analytical Engines Ltd");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Company")).toHaveValue("Updated Analytical Engines Ltd");

  // Remove the contact method
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No contact methods yet.")).toBeVisible();

  // Delete the contact (owner can; see contacts_delete RLS policy)
  await page.getByRole("button", { name: "Delete contact" }).click();
  await expect(page).toHaveURL(/\/dashboard\/contacts$/);
  await expect(page.getByText("No contacts yet")).toBeVisible();
});
