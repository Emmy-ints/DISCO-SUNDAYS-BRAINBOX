import { createClient } from "@supabase/supabase-js";
import { ProxyAgent } from "undici";

/**
 * Node's built-in fetch doesn't honor HTTPS_PROXY/https_proxy the way curl
 * does. A normal local Supabase project has no such proxy, so this is a
 * no-op there — it exists only for a sandbox that routes outbound HTTPS
 * through one (as this project's cloud dev session does; see
 * docs/TESTING.md), and it's scoped to just this client's fetches, not a
 * process-wide dispatcher — these setup/teardown scripts are the only
 * thing that should ever see the service-role key; nothing else in the
 * test run (the app server, the browser) should be affected by whatever
 * that proxy is configured to inject for this host.
 */
function createFetch(): typeof fetch {
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!proxyUrl) return fetch;

  const dispatcher = new ProxyAgent(proxyUrl);
  return ((input, init) => fetch(input, { ...init, dispatcher } as RequestInit)) as typeof fetch;
}

/**
 * Admin (service-role) Supabase client for E2E setup/teardown only — never
 * used to drive the app itself, only to create/delete the throwaway test
 * user and clean up what it created.
 */
export function createE2eAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !anonKey || !serviceRoleKey) {
    throw new Error(
      "E2E tests need NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and " +
        "SUPABASE_SERVICE_ROLE_KEY set locally (the service-role key is never " +
        "committed — see docs/TESTING.md).",
    );
  }

  // apikey is sent as the anon key, deliberately separate from
  // Authorization — see src/lib/supabase/admin.ts for why.
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${serviceRoleKey}` }, fetch: createFetch() },
  });
}
