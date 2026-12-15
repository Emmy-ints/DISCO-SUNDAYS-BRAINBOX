import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");
const testUser = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as {
  email: string;
  password: string;
};

/**
 * Runs after auth-flow.spec.ts (which creates an organization for the
 * shared test user, making them its owner — full projects/tasks access)
 * and after mfa.spec.ts (alphabetical test-file order, enforced by
 * workers: 1 / fullyParallel: false) — the last mfa.spec.ts test
 * force-unenrolls the user's only factor via recovery, so by the time
 * this file runs the user is back to having none, and sign-in lands on
 * /dashboard directly rather than /mfa/verify.
 */
async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill(testUser.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("create a project and a task, edit both, then delete both", async ({ page }) => {
  await signIn(page);

  await page.goto("/dashboard/projects");
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByText("No projects yet")).toBeVisible();

  // Create a project
  await page.getByRole("link", { name: "New project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/new/);
  await page.getByLabel("Name").fill("Website Relaunch");
  await page.getByLabel("Description").fill("Q1 website project");
  await page.getByRole("button", { name: "Create project" }).click();

  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name: "Website Relaunch", exact: true })).toBeVisible();
  await expect(page.getByText("No tasks yet.")).toBeVisible();

  // Create a task under it
  await page.getByRole("link", { name: "New task" }).click();
  await expect(page).toHaveURL(/\/tasks\/new$/);
  await page.getByLabel("Title").fill("Pick a CMS");
  await page.getByLabel("Description").fill("Evaluate options");
  await page.getByRole("button", { name: "Create task" }).click();

  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name: "Pick a CMS", exact: true })).toBeVisible();
  await expect(page.getByLabel("Status")).toHaveValue("todo");
  await expect(page.getByLabel("Assignee")).toHaveValue("");

  // Edit the task
  await page.getByLabel("Status").selectOption("in_progress");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Status")).toHaveValue("in_progress");

  // Back to the project: the task now shows "In progress"
  await page.getByRole("link", { name: /Back to Website Relaunch/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]+$/);
  await expect(page.getByText("Pick a CMS")).toBeVisible();
  await expect(page.getByText("In progress")).toBeVisible();

  // Edit the project itself
  await page.getByLabel("Status", { exact: true }).selectOption("on_hold");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("on_hold");

  // Delete the task (owner can; see tasks_delete RLS policy)
  await page.getByRole("link", { name: "Pick a CMS" }).click();
  await page.getByRole("button", { name: "Delete task" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]+$/);
  await expect(page.getByText("No tasks yet.")).toBeVisible();

  // Delete the project (owner can; see projects_delete RLS policy)
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects$/);
  await expect(page.getByText("No projects yet")).toBeVisible();
});
