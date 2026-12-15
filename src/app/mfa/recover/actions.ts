"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type RecoverMfaResult = { ok: true } | { ok: false; error: string };

/**
 * Lets a signed-in user who has lost their authenticator factor regain
 * access, using a one-time recovery code instead of the factor itself.
 *
 * 1. redeem_mfa_recovery_code runs as the caller (via their own session,
 *    AAL1 is enough) and only returns true if the code matches one of
 *    *this* user's own unused codes — it never trusts a user id from the
 *    client.
 * 2. Only once that has succeeded do we reach for the admin client, to
 *    force-remove every MFA factor on the account. This needs admin access
 *    because Supabase requires AAL2 to self-unenroll a verified factor
 *    through the normal API — the exact protection this flow has to be
 *    able to bypass, under proof of a recovery code, not a password alone.
 * 3. The user's remaining recovery codes are cleared too, since they were
 *    only ever valid for the factor just removed. They re-enroll and
 *    generate a fresh set from account settings.
 */
export async function recoverMfaAction(formData: FormData): Promise<RecoverMfaResult> {
  const code = String(formData.get("code") ?? "").trim();
  if (!code) {
    return { ok: false, error: "Enter a recovery code." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "You must be signed in to recover MFA access." };
  }

  const { data: redeemed, error: redeemError } = await supabase.rpc(
    "redeem_mfa_recovery_code",
    { p_code: code },
  );

  if (redeemError) {
    return { ok: false, error: redeemError.message };
  }

  if (!redeemed) {
    return { ok: false, error: "That recovery code is invalid or has already been used." };
  }

  const admin = createAdminClient();

  const { data: factorsData, error: listError } = await admin.auth.admin.mfa.listFactors({
    userId: user.id,
  });

  if (listError) {
    return {
      ok: false,
      error:
        "Your recovery code was accepted, but removing your old authenticator failed. " +
        `Contact support. (${listError.message})`,
    };
  }

  for (const factor of factorsData.factors) {
    const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({
      id: factor.id,
      userId: user.id,
    });
    if (deleteError) {
      return {
        ok: false,
        error:
          "Your recovery code was accepted, but removing your old authenticator failed. " +
          `Contact support. (${deleteError.message})`,
      };
    }
  }

  await supabase.rpc("clear_mfa_recovery_codes");
  await supabase.rpc("log_mfa_event", {
    p_event: "mfa.unenrolled",
    p_metadata: { reason: "recovery" },
  });

  return { ok: true };
}
