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
 * payments/bookings/booking_segments have no insert policy for
 * authenticated users (see supabase/migrations/20261221090000_square_sync.sql
 * — only the service-role webhook handler writes them), so this seeds them
 * directly via the admin client, the same pattern as crash-test.spec.ts and
 * notifications.spec.ts.
 */
test("Members page shows an active member's usage and excludes a non-member", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  await page.goto("/dashboard/contacts/new");
  await page.getByLabel("Name").fill("Membership Test Member");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page).toHaveURL(/\/dashboard\/contacts\/([0-9a-f-]+)$/);
  const memberContactId = page.url().match(/\/dashboard\/contacts\/([0-9a-f-]+)$/)![1];

  await page.goto("/dashboard/contacts/new");
  await page.getByLabel("Name").fill("Non Member Contact");
  await page.getByRole("button", { name: "Create contact" }).click();
  await expect(page).toHaveURL(/\/dashboard\/contacts\/([0-9a-f-]+)$/);
  const nonMemberContactId = page.url().match(/\/dashboard\/contacts\/([0-9a-f-]+)$/)![1];

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("organization_id")
    .eq("user_id", testUser.id)
    .single();
  if (membershipError || !membership) {
    throw new Error(`Failed to look up organization: ${membershipError?.message}`);
  }
  const organizationId = membership.organization_id;

  const { error: memberPaymentError } = await admin.from("payments").insert({
    organization_id: organizationId,
    contact_id: memberContactId,
    square_payment_id: `e2e-membership-${Date.now()}`,
    status: "COMPLETED",
    amount_cents: 20_000,
    currency: "USD",
  });
  if (memberPaymentError) {
    throw new Error(`Failed to insert membership payment: ${memberPaymentError.message}`);
  }

  const { error: nonMemberPaymentError } = await admin.from("payments").insert({
    organization_id: organizationId,
    contact_id: nonMemberContactId,
    square_payment_id: `e2e-non-membership-${Date.now()}`,
    status: "COMPLETED",
    amount_cents: 7_500,
    currency: "USD",
  });
  if (nonMemberPaymentError) {
    throw new Error(`Failed to insert non-membership payment: ${nonMemberPaymentError.message}`);
  }

  const { data: todaysBooking, error: bookingError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: memberContactId,
      square_booking_id: `e2e-membership-booking-${Date.now()}`,
      status: "ACCEPTED",
      starts_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (bookingError || !todaysBooking) {
    throw new Error(`Failed to insert today's booking: ${bookingError?.message}`);
  }

  const { error: segmentError } = await admin.from("booking_segments").insert({
    booking_id: todaysBooking.id,
    organization_id: organizationId,
    duration_minutes: 90,
  });
  if (segmentError) throw new Error(`Failed to insert booking segment: ${segmentError.message}`);

  try {
    await page.goto("/dashboard/members");
    await expect(page.getByRole("heading", { name: "Active Unlimited Members" })).toBeVisible();

    await expect(page.getByRole("link", { name: "Membership Test Member" })).toBeVisible();
    await expect(page.getByText("Today: 90 / 240 min")).toBeVisible();

    await expect(page.getByText("Non Member Contact")).toHaveCount(0);
  } finally {
    // Clean up: deleting the booking cascades its booking_segments.
    await admin.from("bookings").delete().eq("id", todaysBooking.id);
    await admin
      .from("payments")
      .delete()
      .in("contact_id", [memberContactId, nonMemberContactId]);

    await page.goto(`/dashboard/contacts/${memberContactId}`);
    await page.getByRole("button", { name: "Delete contact" }).click();
    await expect(page).toHaveURL(/\/dashboard\/contacts$/);

    await page.goto(`/dashboard/contacts/${nonMemberContactId}`);
    await page.getByRole("button", { name: "Delete contact" }).click();
    await expect(page).toHaveURL(/\/dashboard\/contacts$/);
  }
});
