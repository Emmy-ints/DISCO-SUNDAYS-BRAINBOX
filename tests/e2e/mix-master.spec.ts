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
 * bookings/booking_segments have no insert policy for authenticated users
 * (see supabase/migrations/20261221090000_square_sync.sql), so this seeds
 * them directly via the admin client, same pattern as crash-test.spec.ts.
 */
test("Mix/Master sessions card shows Mixing and Mastering bookings, excluding others", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  await page.goto("/dashboard/contacts/new");
  await page.getByLabel("Name").fill("Mix Master Test Contact");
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

  const { data: mixingBooking, error: mixingError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_booking_id: `e2e-mixing-${Date.now()}`,
      status: "ACCEPTED",
      starts_at: "2026-03-10T15:00:00Z",
    })
    .select("id")
    .single();
  if (mixingError || !mixingBooking) {
    throw new Error(`Failed to insert mixing booking: ${mixingError?.message}`);
  }

  const { data: masteringBooking, error: masteringError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_booking_id: `e2e-mastering-${Date.now()}`,
      status: "ACCEPTED",
      starts_at: "2026-04-05T15:00:00Z",
    })
    .select("id")
    .single();
  if (masteringError || !masteringBooking) {
    throw new Error(`Failed to insert mastering booking: ${masteringError?.message}`);
  }

  const { data: otherBooking, error: otherError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_booking_id: `e2e-other-${Date.now()}`,
      status: "ACCEPTED",
      starts_at: "2026-05-01T15:00:00Z",
    })
    .select("id")
    .single();
  if (otherError || !otherBooking) {
    throw new Error(`Failed to insert other booking: ${otherError?.message}`);
  }

  const { error: segmentsError } = await admin.from("booking_segments").insert([
    {
      booking_id: mixingBooking.id,
      organization_id: organizationId,
      service_variation_name: "Mixing Session",
    },
    {
      booking_id: masteringBooking.id,
      organization_id: organizationId,
      service_variation_name: "Mastering Session",
    },
    {
      booking_id: otherBooking.id,
      organization_id: organizationId,
      service_variation_name: "Disco Sundays Crash Test",
    },
  ]);
  if (segmentsError) throw new Error(`Failed to insert booking segments: ${segmentsError.message}`);

  try {
    await page.goto(`/dashboard/contacts/${contactId}`);
    await expect(page.getByRole("heading", { name: "Mix/Master sessions" })).toBeVisible();

    await expect(page.getByText("mixing — 3/10/2026")).toBeVisible();
    await expect(page.getByText("mastering — 4/5/2026")).toBeVisible();
    await expect(page.getByText("No Mixing or Mastering session synced")).toHaveCount(0);
    // The Crash Test booking's own date shouldn't appear in this card (it's
    // excluded, not misclassified).
    await expect(page.getByText(/^.* — 5\/1\/2026$/)).toHaveCount(0);
  } finally {
    // Clean up: deleting the bookings cascades their booking_segments.
    await admin
      .from("bookings")
      .delete()
      .in("id", [mixingBooking.id, masteringBooking.id, otherBooking.id]);

    await page.goto(`/dashboard/contacts/${contactId}`);
    await page.getByRole("button", { name: "Delete contact" }).click();
    await expect(page).toHaveURL(/\/dashboard\/contacts$/);
  }
});
