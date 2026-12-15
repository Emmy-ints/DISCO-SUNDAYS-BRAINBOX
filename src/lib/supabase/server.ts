import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/supabase/types";

/**
 * Supabase client for use in Server Components, Server Actions and Route
 * Handlers. Reads the signed-in user's session from cookies so every query
 * runs as that user — RLS applies normally. Never import the service-role
 * key here; server-only privileged access belongs in a narrowly scoped
 * admin client used by specific trusted operations only.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component with no response to write to;
            // the middleware below refreshes the session on every request,
            // so this is safe to ignore here.
          }
        },
      },
    },
  );
}
