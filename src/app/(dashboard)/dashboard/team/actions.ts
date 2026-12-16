"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserContext, type UserContext } from "@/lib/permissions/context";
import { canManageOrg, type MembershipRole } from "@/lib/permissions/roles";

const BLOCKED_MESSAGE =
  "That change was blocked: your role needs a completed MFA check to manage team " +
  "members. Set up or verify an authenticator app on the Security page, then try again.";

async function requireOrgManager(): Promise<UserContext> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  if (!context.activeMembership) redirect("/dashboard");
  if (!canManageOrg(context.activeMembership.role)) {
    throw new Error("Your role doesn't have access to manage team members.");
  }
  return context;
}

function requiredString(formData: FormData, key: string): string {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

function requiredRoles(formData: FormData): MembershipRole[] {
  const roles = formData.getAll("role") as MembershipRole[];
  if (roles.length === 0) throw new Error("Select at least one role.");
  return roles;
}

/**
 * `memberships_insert`/`_update`/`_delete` RLS (supabase/migrations/
 * 20261215100000_mfa.sql) all check `has_org_role_with_mfa`, the same
 * MFA-aware gate `divisions_update` uses (see that page's actions.ts for
 * the full story of the bug that uncovered this). Every action below
 * checks the returned row count for exactly that reason: a blocked write
 * comes back as `{ data: [], error: null }`, not an error. The page
 * itself also hides these forms when it detects `aal1` for a role that
 * requires `aal2` — this check is the backstop if that detection were
 * ever wrong or stale.
 */
function assertWrote<T>(data: T[] | null): void {
  if (!data || data.length === 0) throw new Error(BLOCKED_MESSAGE);
}

/**
 * No membership `invited` → `active` acceptance flow is built yet — a new
 * member becomes `active` immediately when an owner/org_admin adds them,
 * same as every other "implemented as a default" item in
 * docs/DECISIONS_NEEDED.md. `invited`/`suspended` remain real statuses
 * (suspending a member below sets `suspended`; nothing currently sets
 * `invited`), left as a future extension point if the business wants a
 * real pending-acceptance step.
 */
export async function addMemberAction(formData: FormData) {
  const context = await requireOrgManager();
  const email = requiredString(formData, "email").toLowerCase();
  const roles = requiredRoles(formData);

  const admin = createAdminClient();
  const { data: existingProfile, error: lookupError } = await admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) throw new Error(lookupError.message);

  let userId = existingProfile?.id;
  if (!userId) {
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email);
    if (inviteError) throw new Error(inviteError.message);
    userId = invited.user.id;
  }

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("memberships")
    .insert({
      organization_id: context.activeMembership!.organization_id,
      user_id: userId,
      role: roles,
      status: "active",
      invited_by: context.user.id,
    })
    .select("id");
  if (error) {
    if (error.code === "23505") throw new Error("That person is already a member of this organization.");
    throw new Error(error.message);
  }
  assertWrote(data);

  revalidatePath("/dashboard/team");
}

export async function updateMemberRolesAction(formData: FormData) {
  const context = await requireOrgManager();
  const membershipId = requiredString(formData, "membership_id");
  const roles = requiredRoles(formData);

  if (membershipId === context.activeMembership!.id) {
    throw new Error("You can't change your own roles here.");
  }

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("memberships")
    .update({ role: roles })
    .eq("id", membershipId)
    .select("id");
  if (error) throw new Error(error.message);
  assertWrote(data);

  revalidatePath("/dashboard/team");
}

async function setMemberStatus(formData: FormData, context: UserContext, status: "active" | "suspended") {
  const membershipId = requiredString(formData, "membership_id");
  if (membershipId === context.activeMembership!.id) {
    throw new Error("You can't change your own status here.");
  }

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("memberships")
    .update({ status })
    .eq("id", membershipId)
    .select("id");
  if (error) throw new Error(error.message);
  assertWrote(data);

  revalidatePath("/dashboard/team");
}

export async function suspendMemberAction(formData: FormData) {
  const context = await requireOrgManager();
  await setMemberStatus(formData, context, "suspended");
}

export async function reactivateMemberAction(formData: FormData) {
  const context = await requireOrgManager();
  await setMemberStatus(formData, context, "active");
}

export async function removeMemberAction(formData: FormData) {
  const context = await requireOrgManager();
  const membershipId = requiredString(formData, "membership_id");
  if (membershipId === context.activeMembership!.id) {
    throw new Error("You can't remove yourself here.");
  }

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("memberships")
    .delete()
    .eq("id", membershipId)
    .select("id");
  if (error) throw new Error(error.message);
  assertWrote(data);

  revalidatePath("/dashboard/team");
}
