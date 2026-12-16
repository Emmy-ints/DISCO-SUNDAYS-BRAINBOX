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
 * (see supabase/migrations/20261221090000_square_sync.sql — only the
 * service-role webhook handler writes them), so this test seeds them
 * directly via the admin client to stand in for a real Square sync, the
 * same way notifications.spec.ts seeds a comment as a second user.
 */
test("Crash Test history on the contact page shows only Crash-Test-named bookings", async ({
  page,
}) => {
  const admin = createE2eAdminClient();

  await signIn(page);

  await page.goto("/dashboard/contacts/new");
  await page.getByLabel("Name").fill("Grace Hopper");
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

  const { data: crashTestBooking, error: crashTestError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_booking_id: `e2e-crash-test-${Date.now()}`,
      status: "ACCEPTED",
      starts_at: "2026-01-15T15:00:00Z",
    })
    .select("id")
    .single();
  if (crashTestError || !crashTestBooking) {
    throw new Error(`Failed to insert Crash Test booking: ${crashTestError?.message}`);
  }

  const { data: otherBooking, error: otherError } = await admin
    .from("bookings")
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      square_booking_id: `e2e-other-${Date.now()}`,
      status: "ACCEPTED",
      starts_at: "2026-02-20T15:00:00Z",
    })
    .select("id")
    .single();
  if (otherError || !otherBooking) {
    throw new Error(`Failed to insert other booking: ${otherError?.message}`);
  }

  const { error: segmentsError } = await admin.from("booking_segments").insert([
    {
      booking_id: crashTestBooking.id,
      organization_id: organizationId,
      service_variation_name: "Disco Sundays Crash Test",
    },
    {
      booking_id: otherBooking.id,
      organization_id: organizationId,
      service_variation_name: "Mixing Session",
    },
  ]);
  if (segmentsError) throw new Error(`Failed to insert booking segments: ${segmentsError.message}`);

  try {
    await page.goto(`/dashboard/contacts/${contactId}`);
    const crashTestCard = page.locator(".rounded-lg.border", {
      has: page.getByRole("heading", { name: "Crash Test history" }),
    });
    await expect(crashTestCard).toBeVisible();

    // Scoped to this card specifically — the Mixing Session booking's date
    // legitimately appears elsewhere on the page too, in the Mix/Master
    // sessions card (see mix-master.spec.ts), so a page-wide assertion
    // would be a false positive for "it leaked into Crash Test history."
    await expect(crashTestCard.getByText("1/15/2026")).toBeVisible();
    await expect(crashTestCard.getByText("2/20/2026")).toHaveCount(0);
    await expect(crashTestCard.getByText("No Crash Test booking synced")).toHaveCount(0);
  } finally {
    // Clean up: deleting the bookings cascades their booking_segments.
    await admin.from("bookings").delete().eq("id", crashTestBooking.id);
    await admin.from("bookings").delete().eq("id", otherBooking.id);

    await page.goto(`/dashboard/contacts/${contactId}`);
    await page.getByRole("button", { name: "Delete contact" }).click();
    await expect(page).toHaveURL(/\/dashboard\/contacts$/);
  }
});
