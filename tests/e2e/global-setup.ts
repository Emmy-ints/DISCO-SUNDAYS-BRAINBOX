import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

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
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "E2E tests need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY " +
        "set locally (the service-role key is never committed — see docs/TESTING.md).",
    );
  }

  const admin = createClient(url, serviceRoleKey);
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
