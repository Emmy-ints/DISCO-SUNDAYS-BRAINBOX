import fs from "node:fs";
import path from "node:path";
import { createE2eAdminClient } from "./service-role-client";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");

/**
 * Deletes the throwaway test user and anything it created, so no E2E run
 * ever leaves rows behind in the dev project — same rule as the manual RLS
 * testing in docs/TESTING.md. Deleting the owned organizations first lets
 * their cascades (memberships, divisions, audit_log) clean themselves up
 * before the user row itself is removed. The user's MFA factors and
 * recovery codes are cleaned up automatically by deleting the user itself.
 */
export default async function globalTeardown() {
  if (!fs.existsSync(FIXTURE_PATH)) return;

  const { id } = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as { id: string };
  const admin = createE2eAdminClient();

  const { data: memberships } = await admin
    .from("memberships")
    .select("organization_id")
    .eq("user_id", id);

  const orgIds = [...new Set((memberships ?? []).map((m) => m.organization_id))];
  if (orgIds.length > 0) {
    await admin.from("organizations").delete().in("id", orgIds);
  }

  await admin.auth.admin.deleteUser(id);
  fs.rmSync(FIXTURE_PATH);

  const secretFixture = path.join(__dirname, ".auth", "mfa-secret.json");
  const codesFixture = path.join(__dirname, ".auth", "recovery-codes.json");
  if (fs.existsSync(secretFixture)) fs.rmSync(secretFixture);
  if (fs.existsSync(codesFixture)) fs.rmSync(codesFixture);
}
