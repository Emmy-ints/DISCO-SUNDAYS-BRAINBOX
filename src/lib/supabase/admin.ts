import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

/**
 * SERVER-ONLY. Holds the service-role key and bypasses RLS and AAL checks
 * entirely. Never import this from a Client Component, and never reuse it
 * for an ordinary user request — every other operation in this app goes
 * through the signed-in user's own RLS-governed session (see
 * src/lib/supabase/server.ts).
 *
 * The one legitimate use here: after a user has redeemed a valid MFA
 * recovery code via their own session (see redeem_mfa_recovery_code in
 * the MFA migration, which checks auth.uid() itself — no admin access
 * needed for that step), this client force-removes their lost factor
 * through the Auth Admin API. That step needs admin access because
 * Supabase requires AAL2 to unenroll a verified factor through the normal
 * user-facing API — the exact protection a lost-factor recovery flow has
 * to be able to bypass, under proof of a recovery code, not a password
 * alone. See docs/MFA.md.
 */
export function createAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not set. It must be a server-only " +
        "environment variable (never NEXT_PUBLIC_) — see docs/MFA.md for " +
        "where to set it.",
    );
  }

  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
