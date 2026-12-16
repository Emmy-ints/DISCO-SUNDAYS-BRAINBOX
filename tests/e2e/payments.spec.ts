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
 * payments has no insert policy for authenticated users (see
 * supabase/migrations/20261221090000_square_sync.sql), so this seeds one
 * directly via the admin client, same pattern as members.spec.ts.
 */
test("Payments page lists a synced payment with its contact and formatted amount", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  await page.goto("/dashboard/contacts/new");
  await page.getByLabel("Name").fill("Payments Page Test Contact");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page).toHaveURL(/\/dashboard\/contacts\/([0-9a-f-]+)$/);
  const contactId = page.url().match(/\/dashboard\/contacts\/([0-9a-f-]+)$/)![1];

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("organization_id")
    .eq("user_id", testUser.id)
    .single();
  if (membershipError || !membership) {
    throw new Error(`Failed to look up organization: ${membershipError?.message}`);
  }
  const organizationId = membership.organization_id;

  const { data: payment, error: paymentError } = await admin
    .from("payments")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_payment_id: `e2e-payments-page-${Date.now()}`,
      status: "COMPLETED",
      amount_cents: 7_500,
      currency: "USD",
    })
    .select("id")
    .single();
  if (paymentError || !payment) {
    throw new Error(`Failed to insert payment: ${paymentError?.message}`);
  }

  try {
    await page.goto("/dashboard/payments");
    await expect(page.getByRole("heading", { name: "Payments", exact: true })).toBeVisible();

    await expect(page.getByRole("link", { name: "Payments Page Test Contact" })).toBeVisible();
    await expect(page.getByText("$75.00")).toBeVisible();
    await expect(page.getByText("COMPLETED")).toBeVisible();
  } finally {
    await admin.from("payments").delete().eq("id", payment.id);

    await page.goto(`/dashboard/contacts/${contactId}`);
    await page.getByRole("button", { name: "Delete contact" }).click();
    await expect(page).toHaveURL(/\/dashboard\/contacts$/);
  }
});
