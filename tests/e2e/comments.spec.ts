import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");
const testUser = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as {
  email: string;
  password: string;
};

/**
 * Runs after auth-flow.spec.ts (alphabetical test-file order, enforced by
 * workers: 1 / fullyParallel: false), which has already created an
 * organization for the shared test user and made them its owner. Runs
 * before mfa.spec.ts/projects.spec.ts alphabetically, but doesn't depend
 * on MFA state: comments and the activity feed are never aal2-gated (only
 * org rename/delete, membership mutations, and division toggle are — see
 * docs/PERMISSION_MATRIX.md's "MFA step-up" section).
 */
async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill(testUser.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("comment on a project, edit/delete it, and see its trail in the activity feed", async ({
  page,
}) => {
  await signIn(page);

  // Create a project to comment on
  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Name").fill("Comments Test Project");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]+$/);

  await expect(page.getByText("No comments yet.")).toBeVisible();

  // Add a comment
  await page.getByPlaceholder("Write a comment…").fill("First comment on this project");
  await page.getByRole("button", { name: "Add comment" }).click();

  // The author's own comment renders as an inline editable textarea, not
  // plain text — assert on its value, not getByText.
  const commentBody = page.locator('textarea[name="body"]').first();
  await expect(commentBody).toHaveValue("First comment on this project");
  await expect(page.getByText("No comments yet.")).toHaveCount(0);

  // Edit it
  await commentBody.fill("Edited comment on this project");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator('textarea[name="body"]').first()).toHaveValue(
    "Edited comment on this project",
  );
  await expect(page.getByText("(edited)")).toBeVisible();

  // Delete it (author can always delete their own comment) — exact match,
  // since "Delete project" below would otherwise also match by substring.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No comments yet.")).toBeVisible();

  // Activity feed (owner/org_admin only, mirroring audit_log RLS) shows
  // the project's own creation. Entries are generic ("created a
  // project", no entity name) and permanent (deleting a project doesn't
  // remove its audit history), so once another spec file in this suite
  // has also ever created a project, more than one such entry can exist
  // — assert on the first rather than assuming uniqueness.
  await page.goto("/dashboard/activity");
  await expect(page.getByRole("heading", { name: "Activity", exact: true })).toBeVisible();
  await expect(page.getByText(/created a project/).first()).toBeVisible();

  // Clean up: delete the project
  await page.goto("/dashboard/projects");
  await page.getByRole("link", { name: "Comments Test Project" }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects$/);
});
