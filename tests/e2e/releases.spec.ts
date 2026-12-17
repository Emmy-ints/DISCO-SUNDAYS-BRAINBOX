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

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/**
 * Release & Programme Calendar (additive Phase 3+ module, behind
 * FEATURE_RELEASE_PROGRAMME_CALENDAR — must be "true" for this spec's
 * assertions to find anything, see playwright.config.ts's webServer and
 * .env.local). `release_programme_items` RLS has no MFA/aal gate (unlike
 * divisions/team/settings), so this spec is plain role-based, not
 * aal1/aal2 — the owner role used to sign in here already satisfies
 * `release_items_insert`/`_update`/`_delete` and `RELEASE_APPROVE_ROLES`.
 *
 * Covers, in one flow against the shared test org (owned by `testUser`,
 * created in auth-flow.spec.ts): authorized create/edit/approve, timezone
 * display correctness, list filtering, main-calendar integration with no
 * duplicate entries, an unauthorized-role denial (a throwaway `client`
 * member of the *same* org), and a cross-org denial (a throwaway owner of
 * a *different* org) — see docs/TESTING.md for the live-SQL RLS
 * verification this also received directly against the dev project
 * (cross-tenant isolation, role-based insert/select/delete denial, the
 * database-level approval-gate trigger, and the notification fan-out),
 * which is where the bulk of the negative-case proof already lives; this
 * spec's job is confirming the real browser path reaches the same result,
 * not re-proving RLS from scratch.
 */
test("release & programme calendar: create, approve, calendar integration, timezone display, and access denials", async ({
  page,
  browser,
}) => {
  const admin = createE2eAdminClient();

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("organization_id")
    .eq("user_id", testUser.id)
    .limit(1)
    .single();
  if (membershipError || !membership) {
    throw new Error(`Could not find testUser's organization: ${membershipError?.message}`);
  }
  const orgId = membership.organization_id;

  const clientEmail = `e2e-release-client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const otherOwnerEmail = `e2e-release-otherorg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = `E2e-${Math.random().toString(36).slice(2, 12)}!`;

  let itemId: string | null = null;
  let clientUserId: string | null = null;
  let otherOwnerUserId: string | null = null;
  let otherOrgId: string | null = null;

  try {
    // --- Positive case: owner creates an item. ---
    await signIn(page, testUser.email, testUser.password);

    await page.goto("/dashboard/releases/new");
    await page.getByLabel("Title").fill("E2E Test Release");
    await page.getByLabel("Category").selectOption("music_release");
    await page.getByLabel("Planned date").fill("2027-02-20");
    await page.getByLabel("Planned time").fill("19:00");
    await page.getByLabel("Time zone").selectOption("America/Los_Angeles");
    await page.getByRole("button", { name: "Create item" }).click();

    await expect(page).toHaveURL(/\/dashboard\/releases\/[0-9a-f-]+$/);
    itemId = page.url().match(/\/dashboard\/releases\/([0-9a-f-]+)$/)![1];
    await expect(page.getByRole("heading", { name: "E2E Test Release" })).toBeVisible();

    // --- Timezone round-trip correctness on the detail page: the stored
    // UTC instant for Feb 20, 2027, 7pm America/Los_Angeles must display
    // back as that same local date/time in that zone, not the server's or
    // browser's own local time/zone. ---
    await expect(page.getByLabel("Planned date")).toHaveValue("2027-02-20");
    await expect(page.getByLabel("Planned time")).toHaveValue("19:00");

    // --- List + filters: visible unfiltered and when filtered to its own
    // type, absent when filtered to a different type. The list's formatted
    // display (formatZoned) is a second, independent check of the same
    // timezone correctness, this time rendered as the zone's abbreviation. ---
    await page.goto("/dashboard/releases");
    await expect(page.getByRole("link", { name: /E2E Test Release/ })).toBeVisible();
    await expect(page.getByText(/Feb 20, 2027.*7:00.*PM.*PST/)).toBeVisible();
    await page.goto("/dashboard/releases?type=music_release");
    await expect(page.getByRole("link", { name: /E2E Test Release/ })).toBeVisible();
    await page.goto("/dashboard/releases?type=video_premiere");
    await expect(page.getByRole("link", { name: /E2E Test Release/ })).toHaveCount(0);

    // --- Main calendar integration: shows on the item's own local day,
    // with no duplicate entry, and respects month navigation like tasks do. ---
    await page.goto("/dashboard/calendar?month=2027-02");
    await expect(page.getByRole("link", { name: "E2E Test Release" })).toHaveCount(1);
    await page.goto("/dashboard/calendar?month=2027-03");
    await expect(page.getByRole("link", { name: "E2E Test Release" })).toHaveCount(0);

    // --- Status workflow + approval gate (owner holds an approve role,
    // so this transition is expected to succeed; the *denial* of this same
    // transition for a non-approve role was verified live via SQL against
    // this same migration — see docs/TESTING.md). ---
    await page.goto(`/dashboard/releases/${itemId}`);
    await page.getByLabel("Status").selectOption("awaiting_approval");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/releases/${itemId}$`));
    await expect(page.getByLabel("Status")).toHaveValue("awaiting_approval");

    await page.getByLabel("Status").selectOption("scheduled");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByLabel("Status")).toHaveValue("scheduled");
    await expect(page.getByText(/Approved/)).toBeVisible();

    // --- Unauthorized role, same organization: a `client` member (no
    // internal-work access, same as every other feature in this app) sees
    // the access-denied message, not the calendar. ---
    const { data: clientUser, error: clientUserError } = await admin.auth.admin.createUser({
      email: clientEmail,
      password,
      email_confirm: true,
    });
    if (clientUserError || !clientUser.user) {
      throw new Error(`Failed to create throwaway client user: ${clientUserError?.message}`);
    }
    clientUserId = clientUser.user.id;
    const { error: clientMembershipError } = await admin
      .from("memberships")
      .insert({ organization_id: orgId, user_id: clientUserId, role: ["client"], status: "active" });
    if (clientMembershipError) throw new Error(clientMembershipError.message);

    const clientContext = await browser.newContext();
    const clientPage = await clientContext.newPage();
    await signIn(clientPage, clientEmail, password);
    await clientPage.goto("/dashboard/releases");
    await expect(clientPage.getByText(/doesn't have access to the release/)).toBeVisible();
    await clientPage.goto(`/dashboard/releases/${itemId}`);
    await expect(clientPage).toHaveURL(/\/dashboard\/releases$/);
    await clientContext.close();

    // --- Cross-org denial: an owner of a completely different
    // organization gets a plain 404 for this item's URL, not a redirect
    // that reveals it exists. ---
    const { data: otherOwner, error: otherOwnerError } = await admin.auth.admin.createUser({
      email: otherOwnerEmail,
      password,
      email_confirm: true,
    });
    if (otherOwnerError || !otherOwner.user) {
      throw new Error(`Failed to create throwaway other-org owner: ${otherOwnerError?.message}`);
    }
    otherOwnerUserId = otherOwner.user.id;
    const { data: otherOrg, error: otherOrgError } = await admin
      .from("organizations")
      .insert({ name: "E2E Other Org", slug: `e2e-other-org-${Date.now()}` })
      .select("id")
      .single();
    if (otherOrgError || !otherOrg) throw new Error(`Failed to create throwaway org: ${otherOrgError?.message}`);
    otherOrgId = otherOrg.id;
    const { error: otherMembershipError } = await admin
      .from("memberships")
      .insert({ organization_id: otherOrgId, user_id: otherOwnerUserId, role: ["owner"], status: "active" });
    if (otherMembershipError) throw new Error(otherMembershipError.message);

    const otherOrgContext = await browser.newContext();
    const otherOrgPage = await otherOrgContext.newPage();
    await signIn(otherOrgPage, otherOwnerEmail, password);
    const response = await otherOrgPage.goto(`/dashboard/releases/${itemId}`);
    expect(response?.status()).toBe(404);
    await otherOrgContext.close();
  } finally {
    // Cleanup, in dependency order (none of these cascade from auth.users
    // deletion — same non-cascade reasoning documented throughout
    // docs/TESTING.md for every other throwaway-org/user check).
    if (itemId) await admin.from("release_programme_items").delete().eq("id", itemId);
    if (otherOrgId) await admin.from("organizations").delete().eq("id", otherOrgId);
    if (clientUserId) await admin.auth.admin.deleteUser(clientUserId);
    if (otherOwnerUserId) await admin.auth.admin.deleteUser(otherOwnerUserId);
  }
});
