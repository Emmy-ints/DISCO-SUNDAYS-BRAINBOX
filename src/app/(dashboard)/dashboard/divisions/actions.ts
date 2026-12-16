"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";
import { canManageOrg } from "@/lib/permissions/roles";

async function requireOrgManager(): Promise<void> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  if (!context.activeMembership) redirect("/dashboard");
  if (!canManageOrg(context.activeMembership.role)) {
    throw new Error("Your role doesn't have access to manage divisions.");
  }
}

function requiredString(formData: FormData, key: string): string {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

/**
 * `divisions_update` RLS (supabase/migrations/20261215100000_mfa.sql)
 * checks `has_org_role_with_mfa`, not plain `has_org_role`: for a role in
 * the org's `mfa_required_roles` (owner/org_admin by default —
 * docs/MFA.md), the write is only allowed at `aal2`. `canManageOrg` above
 * mirrors the role check only, not the MFA requirement, so an owner/
 * org_admin who hasn't completed MFA can still reach this action — RLS
 * then silently matches **zero rows** (no PostgREST error) rather than
 * throwing, so a zero-rows update must itself be treated as "blocked",
 * not "nothing to update". The page itself also hides these forms when it
 * detects this case (see page.tsx) — this check is what still protects a
 * direct form POST if the page's own detection were ever wrong or stale.
 */
export async function renameDivisionAction(formData: FormData) {
  await requireOrgManager();
  const divisionId = requiredString(formData, "division_id");
  const name = requiredString(formData, "name");

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("divisions")
    .update({ name })
    .eq("id", divisionId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error(
      "That change was blocked: your role needs a completed MFA check to edit divisions. " +
        "Set up or verify an authenticator app on the Security page, then try again.",
    );
  }

  revalidatePath("/dashboard/divisions");
}

export async function toggleDivisionAction(formData: FormData) {
  await requireOrgManager();
  const divisionId = requiredString(formData, "division_id");
  const enabled = formData.get("enabled") === "on";

  const supabase = await createClient();
  const { error, data } = await supabase
    .from("divisions")
    .update({ enabled })
    .eq("id", divisionId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error(
      "That change was blocked: your role needs a completed MFA check to edit divisions. " +
        "Set up or verify an authenticator app on the Security page, then try again.",
    );
  }

  revalidatePath("/dashboard/divisions");
}
