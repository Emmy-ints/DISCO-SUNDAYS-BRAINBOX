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
 * organization for the shared test user and made them its owner.
 */
async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill(testUser.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("a task's due date shows on the calendar, and month navigation moves it out of view", async ({
  page,
}) => {
  await signIn(page);

  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Name").fill("Calendar Test Project");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/([0-9a-f-]+)$/);
  const projectId = page.url().match(/\/dashboard\/projects\/([0-9a-f-]+)$/)![1];

  // Due today, so it's always inside the default (current-month) view
  // regardless of which day of the month the suite happens to run on.
  const todayIso = new Date().toISOString().slice(0, 10);

  await page.goto(`/dashboard/projects/${projectId}/tasks/new`);
  await page.getByLabel("Title").fill("Calendar Test Task");
  await page.getByLabel("Due date").fill(todayIso);
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]+\/tasks\/[0-9a-f-]+$/);

  await page.goto("/dashboard/calendar");
  await expect(page.getByRole("link", { name: "Calendar Test Task" })).toBeVisible();

  // Next month: the task's day isn't in this grid at all.
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page.getByRole("link", { name: "Calendar Test Task" })).toHaveCount(0);

  // Back to today's month via the "Today" shortcut.
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("link", { name: "Calendar Test Task" })).toBeVisible();

  // Clean up: delete the project (cascades the task).
  await page.goto("/dashboard/projects");
  await page.getByRole("link", { name: "Calendar Test Project" }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects$/);
});
