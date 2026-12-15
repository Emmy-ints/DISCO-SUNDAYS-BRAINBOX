import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/types";

export type OrganizationMembership = Tables<"memberships"> & {
  organization: Tables<"organizations">;
};

export type UserContext = {
  user: User;
  profile: Tables<"profiles"> | null;
  memberships: OrganizationMembership[];
};

/**
 * Loads the signed-in user's profile and every organization they belong to.
 * Returns null when signed out. This reads only what RLS already allows
 * the caller to see — it adds no privilege of its own.
 */
export async function getUserContext(): Promise<UserContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("memberships")
      .select("*, organization:organizations(*)")
      .eq("user_id", user.id)
      .eq("status", "active"),
  ]);

  return {
    user,
    profile: profile ?? null,
    memberships: (memberships ?? []) as unknown as OrganizationMembership[],
  };
}
