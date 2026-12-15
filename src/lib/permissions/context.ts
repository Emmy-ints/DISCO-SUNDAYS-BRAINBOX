import type { User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/types";

export const ACTIVE_ORG_COOKIE = "disco_active_org";

export type OrganizationMembership = Tables<"memberships"> & {
  organization: Tables<"organizations">;
};

export type UserContext = {
  user: User;
  profile: Tables<"profiles"> | null;
  memberships: OrganizationMembership[];
  /** The membership the UI should treat as "current", or null if the user has none. */
  activeMembership: OrganizationMembership | null;
};

/**
 * Loads the signed-in user's profile and every organization they belong to.
 * Returns null when signed out. This reads only what RLS already allows
 * the caller to see — it adds no privilege of its own.
 *
 * `activeMembership` is purely a UI convenience (which org a multi-org user
 * is currently looking at); it is resolved from a cookie that is validated
 * against the caller's own memberships on every read, so a tampered cookie
 * value can at most fall back to the first membership — it can never grant
 * access to an organization the user isn't already a member of.
 */
export async function getUserContext(): Promise<UserContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [{ data: profile }, { data: memberships }, cookieStore] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("memberships")
      .select("*, organization:organizations(*)")
      .eq("user_id", user.id)
      .eq("status", "active"),
    cookies(),
  ]);

  const typedMemberships = (memberships ?? []) as unknown as OrganizationMembership[];
  const requestedOrgId = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
  const activeMembership =
    typedMemberships.find((m) => m.organization_id === requestedOrgId) ??
    typedMemberships[0] ??
    null;

  return {
    user,
    profile: profile ?? null,
    memberships: typedMemberships,
    activeMembership,
  };
}
