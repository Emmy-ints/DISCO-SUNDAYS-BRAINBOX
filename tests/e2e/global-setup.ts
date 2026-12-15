import fs from "node:fs";
import path from "node:path";
import { createE2eAdminClient } from "./service-role-client";

const FIXTURE_PATH = path.join(__dirname, ".auth", "test-user.json");

/**
 * Creates one throwaway, pre-confirmed Supabase Auth user for the E2E
 * suite to sign in as. This needs SUPABASE_SERVICE_ROLE_KEY — the
 * service-role key is never committed and only ever used here, in a Node
 * setup script that never ships to the browser (see docs/TESTING.md).
 *
 * Deliberately does NOT drive the real sign-up form: that requires email
 * confirmation, which an automated run can't complete. Only this specific
 * test user is auto-confirmed; the public sign-up flow's email requirement
 * is untouched.
 */
export default async function globalSetup() {
  const admin = createE2eAdminClient();
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = `E2e-${Math.random().toString(36).slice(2, 12)}!`;

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error || !data.user) {
    throw new Error(`Failed to create E2E test user: ${error?.message}`);
  }

  fs.mkdirSync(path.dirname(FIXTURE_PATH), { recursive: true });
  fs.writeFileSync(
    FIXTURE_PATH,
    JSON.stringify({ id: data.user.id, email, password }, null, 2),
  );
}
