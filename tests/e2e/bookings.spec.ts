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
 * bookings/booking_segments/square_locations have no insert policy for
 * authenticated users (see supabase/migrations/20261221090000_square_sync.sql
 * — only the service-role webhook handler writes them), so this seeds them
 * directly via the admin client, same pattern as crash-test.spec.ts.
 */
test("Bookings page lists a synced booking with its contact, location, and service", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  await page.goto("/dashboard/contacts/new");
  await page.getByLabel("Name").fill("Bookings Page Test Contact");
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

  const squareLocationId = `e2e-location-${Date.now()}`;
  const { error: locationError } = await admin.from("square_locations").insert({
    organization_id: organizationId,
    square_location_id: squareLocationId,
    name: "E2E Test Studio",
    status: "ACTIVE",
  });
  if (locationError) throw new Error(`Failed to insert location: ${locationError.message}`);

  const { data: booking, error: bookingError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_booking_id: `e2e-bookings-page-${Date.now()}`,
      square_location_id: squareLocationId,
      status: "ACCEPTED",
      starts_at: "2026-06-15T15:00:00Z",
    })
    .select("id")
    .single();
  if (bookingError || !booking) {
    throw new Error(`Failed to insert booking: ${bookingError?.message}`);
  }

  const { error: segmentError } = await admin.from("booking_segments").insert({
    booking_id: booking.id,
    organization_id: organizationId,
    service_variation_name: "Mixing Session",
  });
  if (segmentError) throw new Error(`Failed to insert booking segment: ${segmentError.message}`);

  try {
    await page.goto("/dashboard/bookings");
    await expect(page.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();

    await expect(page.getByRole("link", { name: "Bookings Page Test Contact" })).toBeVisible();
    await expect(page.getByText(/E2E Test Studio/)).toBeVisible();
    await expect(page.getByText(/Mixing Session/)).toBeVisible();
  } finally {
    // Clean up: deleting the booking cascades its booking_segments.
    await admin.from("bookings").delete().eq("id", booking.id);
    await admin
      .from("square_locations")
      .delete()
      .eq("organization_id", organizationId)
      .eq("square_location_id", squareLocationId);

    await page.goto(`/dashboard/contacts/${contactId}`);
    await page.getByRole("button", { name: "Delete contact" }).click();
    await expect(page).toHaveURL(/\/dashboard\/contacts$/);
  }
});
