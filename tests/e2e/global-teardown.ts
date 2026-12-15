import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");

/**
 * Deletes the throwaway test user and anything it created, so no E2E run
 * ever leaves rows behind in the dev project — same rule as the manual RLS
 * testing in docs/TESTING.md. Deleting the owned organizations first lets
 * their cascades (memberships, divisions, audit_log) clean themselves up
 * before the user row itself is removed.
 */
export default async function globalTeardown() {
  if (!fs.existsSync(FIXTURE_PATH)) return;

  const { id } = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8")) as { id: string };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const admin = createClient(url, serviceRoleKey);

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
}
