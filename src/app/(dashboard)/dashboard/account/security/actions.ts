"use server";

import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";
import type { MembershipRole } from "@/lib/permissions/roles";
import { MFA_REMINDER_SNOOZE_DAYS } from "@/lib/mfa/constants";

/**
 * Generates a fresh set of recovery codes for the signed-in user, replacing
 * any unused codes they already had. The plaintext codes are returned once
 * here, for the UI to show the user exactly once — the database only ever
 * stores a bcrypt hash of each (see generate_mfa_recovery_codes).
 */
export async function generateRecoveryCodesAction(): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_mfa_recovery_codes");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getRecoveryCodeCountsAction(): Promise<{
  total: number;
  remaining: number;
}> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_mfa_recovery_code_counts");
  if (error) throw new Error(error.message);
  return data?.[0] ?? { total: 0, remaining: 0 };
}

export async function logMfaEventAction(
  event: "mfa.enrolled" | "mfa.unenrolled" | "mfa.verify_failed",
  metadata: Json = {},
): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("log_mfa_event", { p_event: event, p_metadata: metadata });
}

/**
 * Dismisses the MFA reminder banner for MFA_REMINDER_SNOOZE_DAYS. Paired
 * with getUserContext's profile.mfa_reminder_snoozed_until read, this is
 * what lets users skip enrollment during onboarding and be reminded again
 * later, rather than being blocked.
 */
export async function snoozeMfaReminderAction(): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in.");

  const snoozedUntil = new Date(
    Date.now() + MFA_REMINDER_SNOOZE_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { error } = await supabase
    .from("profiles")
    .update({ mfa_reminder_snoozed_until: snoozedUntil })
    .eq("id", user.id);

  if (error) throw new Error(error.message);
}

/**
 * Updates which roles require MFA (AAL2) for protected actions in one
 * organization. Gated by the organizations_update RLS policy itself
 * (has_org_role_with_mfa) — only an owner/org_admin already at AAL2 can
 * call this successfully, so there is no separate check needed here.
 */
export async function updateMfaPolicyAction(formData: FormData): Promise<void> {
  const orgId = String(formData.get("orgId") ?? "").trim();
  if (!orgId) throw new Error("Organization id is required.");

  const roles = formData.getAll("roles").map(String) as MembershipRole[];

  const supabase = await createClient();
  const { error } = await supabase
    .from("organizations")
    .update({ mfa_required_roles: roles })
    .eq("id", orgId);

  if (error) throw new Error(error.message);
}
