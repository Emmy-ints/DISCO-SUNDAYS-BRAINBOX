import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createE2eAdminClient } from "./service-role-client";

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
 * Both notification triggers (task assignment, new comment) deliberately
 * suppress self-notifications — see notify_task_assignment()/
 * notify_comment_created() in supabase/migrations/20261219090000_notifications.sql
 * — so the single shared E2E test user can never trigger one acting alone.
 * This test creates one throwaway second user via the admin client (never
 * signed into the browser, only used to author a comment as someone other
 * than the test user) to exercise the real trigger and RLS path, then
 * drives the resulting notification entirely through the UI.
 */
test("receives, reads and deletes a notification from someone else's comment", async ({ page }) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  // The test user creates (and so owns/created_by) a project.
  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Name").fill("Notif Test Project");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/([0-9a-f-]+)$/);
  const projectId = page.url().match(/\/dashboard\/projects\/([0-9a-f-]+)$/)![1];

  // A throwaway second user — never signed into the browser — comments on
  // that project directly via the admin client, so the trigger fires with
  // a real author_id/created_by mismatch.
  const secondEmail = `e2e-notif-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const { data: secondUser, error: createError } = await admin.auth.admin.createUser({
    email: secondEmail,
    password: `E2e-${Math.random().toString(36).slice(2, 12)}!`,
    email_confirm: true,
  });
  if (createError || !secondUser.user) {
    throw new Error(`Failed to create second E2E user: ${createError?.message}`);
  }

  const { error: commentError } = await admin.from("comments").insert({
    project_id: projectId,
    author_id: secondUser.user.id,
    body: "Looks good from a teammate!",
  });
  if (commentError) throw new Error(`Failed to insert comment: ${commentError.message}`);

  try {
    // The dashboard nav picks up the unread notification once we land on
    // any dashboard page (the layout queries it on every render).
    await page.goto("/dashboard/projects");
    await expect(page.getByRole("link", { name: /Notifications/ })).toContainText("1");

    await page.goto("/dashboard/notifications");
    await expect(page.getByText(/New comment on "Notif Test Project"/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark read", exact: true })).toBeVisible();

    // Mark it read: the "Mark read" button for that row disappears, and so
    // does the layout's unread badge.
    await page.getByRole("button", { name: "Mark read", exact: true }).click();
    await expect(page.getByRole("button", { name: "Mark read", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();

    // Delete it: back to the empty state.
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("No notifications yet.")).toBeVisible();
  } finally {
    // Clean up: delete the project (cascades the comment, since
    // comments.project_id is on delete cascade), then the second user —
    // in that order, since comments.author_id has no cascade of its own.
    await page.goto("/dashboard/projects");
    await page.getByRole("link", { name: "Notif Test Project" }).click();
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(page).toHaveURL(/\/dashboard\/projects$/);

    await admin.auth.admin.deleteUser(secondUser.user.id);
  }
});

test("mark-all-read clears the unread badge after a task assignment notification", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  // Create an unassigned task, then assign it to the test user directly
  // via the admin client (service-role requests carry no auth.uid(), so
  // the trigger's "don't notify yourself" check can't suppress this).
  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Name").fill("Notif Task Assignment Project");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/([0-9a-f-]+)$/);
  const projectId = page.url().match(/\/dashboard\/projects\/([0-9a-f-]+)$/)![1];

  await page.goto(`/dashboard/projects/${projectId}/tasks/new`);
  await page.getByLabel("Title").fill("Notif Assignment Task");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]+\/tasks\/([0-9a-f-]+)$/);
  const taskId = page.url().match(/\/tasks\/([0-9a-f-]+)$/)![1];

  const { error: assignError } = await admin
    .from("tasks")
    .update({ assignee_id: testUser.id })
    .eq("id", taskId);
  if (assignError) throw new Error(`Failed to assign task: ${assignError.message}`);

  await page.goto("/dashboard/notifications");
  await expect(page.getByText(/You were assigned to "Notif Assignment Task"/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark all read" })).toBeVisible();

  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark read", exact: true })).toHaveCount(0);

  // Clean up: delete the now-read notification and the project (cascades
  // the task).
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No notifications yet.")).toBeVisible();

  await page.goto("/dashboard/projects");
  await page.getByRole("link", { name: "Notif Task Assignment Project" }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects$/);
});
