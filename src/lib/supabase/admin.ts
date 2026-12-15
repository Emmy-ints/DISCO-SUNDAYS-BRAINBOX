import { createClient } from "@supabase/supabase-js";
import { ProxyAgent } from "undici";
import type { Database } from "@/lib/supabase/types";

/**
 * Node's built-in fetch doesn't honor HTTPS_PROXY/https_proxy the way curl
 * does. A normal deployment has no such proxy, so this is a no-op there —
 * it exists only for a sandbox that routes outbound HTTPS through one (as
 * this project's cloud dev session does; see docs/TESTING.md), and it's
 * scoped to just this client's fetches, not a process-wide dispatcher: the
 * rest of the app's Supabase traffic (ordinary user sessions, via
 * src/lib/supabase/server.ts and client.ts) must reach Supabase directly,
 * unaffected by whatever this one proxy is configured to inject.
 */
function createFetch(): typeof fetch {
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!proxyUrl) return fetch;

  const dispatcher = new ProxyAgent(proxyUrl);
  return ((input, init) => fetch(input, { ...init, dispatcher } as RequestInit)) as typeof fetch;
}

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

  // apikey is sent as the anon key, deliberately separate from
  // Authorization: some outbound-network setups (e.g. a credential proxy
  // that injects the real secret into only the Authorization header) treat
  // a non-literal apikey as invalid outright, so a well-formed anon key
  // there and the actual secret only in Authorization works everywhere.
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${serviceRoleKey}` }, fetch: createFetch() },
    },
  );
}
