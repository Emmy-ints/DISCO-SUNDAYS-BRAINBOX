"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext, type UserContext } from "@/lib/permissions/context";
import { canManageOrg } from "@/lib/permissions/roles";

const BLOCKED_MESSAGE =
  "That change was blocked: your role needs a completed MFA check to manage " +
  "organization settings. Set up or verify an authenticator app on the Security " +
  "page, then try again.";

async function requireOrgManager(): Promise<UserContext> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  if (!context.activeMembership) redirect("/dashboard");
  if (!canManageOrg(context.activeMembership.role)) {
    throw new Error("Your role doesn't have access to manage organization settings.");
  }
  return context;
}

function requiredString(formData: FormData, key: string): string {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

/**
 * `organizations_update`/`_delete` RLS (supabase/migrations/
 * 20261215100000_mfa.sql) are `has_org_role_with_mfa`-gated exactly like
 * `divisions_update` and `memberships_insert`/`_update`/`_delete` — see
 * those pages' actions.ts for the full story. The page's own `canWrite`
 * mirrors the gate; this check is the backstop if that detection is ever
 * wrong or stale.
 */
export async function renameOrganizationAction(formData: FormData) {
  const context = await requireOrgManager();
  const name = requiredString(formData, "name");

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("organizations")
    .update({ name })
    .eq("id", context.activeMembership!.organization_id)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error(BLOCKED_MESSAGE);

  revalidatePath("/dashboard/settings");
}

/**
 * `organizations_delete` is `owner`-only (not `org_admin`) — checked here
 * too, not just by `requireOrgManager`/RLS, so an org_admin gets this
 * page's own clear error rather than a generic blocked-write message.
 * Cascades memberships/divisions/audit_log (and everything else that
 * references `organization_id`) — the single most destructive action in
 * this app, so unlike every other delete here (a plain button), this one
 * also requires typing the organization's exact current name to confirm,
 * checked server-side, not just disabling the button client-side.
 */
export async function deleteOrganizationAction(formData: FormData) {
  const context = await requireOrgManager();
  if (!context.activeMembership!.role.includes("owner")) {
    throw new Error("Only the organization's owner can delete it.");
  }

  const confirmation = requiredString(formData, "confirm_name");
  if (confirmation !== context.activeMembership!.organization.name) {
    throw new Error("That doesn't match the organization's name. Nothing was deleted.");
  }

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("organizations")
    .delete()
    .eq("id", context.activeMembership!.organization_id)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error(BLOCKED_MESSAGE);

  redirect("/dashboard");
}
