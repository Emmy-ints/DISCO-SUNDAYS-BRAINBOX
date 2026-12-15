import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");
const testUser = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as {
  email: string;
  password: string;
};

test("sign-in redirects to the create-organization prompt, and creating one shows it on the dashboard", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill(testUser.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("Create your organization")).toBeVisible();

  const orgName = `E2E Test Org ${Date.now()}`;
  await page.getByLabel("Organization name").fill(orgName);
  await page.getByRole("button", { name: "Create organization" }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: orgName })).toBeVisible();
  await expect(page.getByText("You are Owner here.")).toBeVisible();
});

test("sign-in rejects a wrong password", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(testUser.email);
  await page.getByLabel("Password").fill("definitely-wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByText(/invalid/i)).toBeVisible();
});

test("the dashboard redirects signed-out visitors to sign-in", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
});
