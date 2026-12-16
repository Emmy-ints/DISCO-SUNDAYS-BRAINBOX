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
 * square_webhook_events has no insert policy for authenticated users (only
 * the service-role webhook handler writes it — see
 * supabase/migrations/20261221090000_square_sync.sql), so this seeds it
 * directly via the admin client, same pattern as bookings.spec.ts.
 */
test("Webhook events page lists a processed event and an errored event", async ({ page }) => {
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

  const now = Date.now();
  const { data: processedEvent, error: processedError } = await admin
    .from("square_webhook_events")
    .insert({
      square_event_id: `e2e-webhook-processed-${now}`,
      organization_id: organizationId,
      merchant_id: "e2e-merchant",
      event_type: "payment.updated",
      payload: { type: "payment.updated" },
      processed_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (processedError || !processedEvent) {
    throw new Error(`Failed to insert processed event: ${processedError?.message}`);
  }

  const { data: erroredEvent, error: erroredErrorInsert } = await admin
    .from("square_webhook_events")
    .insert({
      square_event_id: `e2e-webhook-errored-${now}`,
      organization_id: organizationId,
      merchant_id: "e2e-merchant",
      event_type: "booking.created",
      payload: { type: "booking.created" },
      processing_error: "E2E test processing error",
    })
    .select("id")
    .single();
  if (erroredErrorInsert || !erroredEvent) {
    throw new Error(`Failed to insert errored event: ${erroredErrorInsert?.message}`);
  }

  try {
    await page.goto("/dashboard/webhook-events");
    await expect(page.getByRole("heading", { name: "Webhook events", exact: true })).toBeVisible();

    await expect(page.getByText("payment.updated")).toBeVisible();
    await expect(page.getByText(/^Processed/)).toBeVisible();

    await expect(page.getByText("booking.created")).toBeVisible();
    await expect(page.getByText("E2E test processing error")).toBeVisible();
  } finally {
    await admin
      .from("square_webhook_events")
      .delete()
      .in("id", [processedEvent.id, erroredEvent.id]);
  }
});
