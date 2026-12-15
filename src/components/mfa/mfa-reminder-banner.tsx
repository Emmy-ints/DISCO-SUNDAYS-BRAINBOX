"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { snoozeMfaReminderAction } from "@/app/(dashboard)/dashboard/account/security/actions";
import { Button } from "@/components/ui/button";

/**
 * A dismissible nudge to set up MFA, shown to a user with no verified
 * authenticator factor who hasn't recently snoozed the reminder. This is
 * what lets onboarding offer "Set up later" without blocking sign-in —
 * dismissing here and skipping during onboarding are the same action.
 */
export function MfaReminderBanner({
  reminderSnoozedUntil,
}: {
  reminderSnoozedUntil: string | null;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (reminderSnoozedUntil && new Date(reminderSnoozedUntil) > new Date()) {
      return;
    }

    let cancelled = false;
    async function check() {
      const supabase = createClient();
      const { data } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      const hasVerified = data?.totp.some((f) => f.status === "verified") ?? false;
      setVisible(!hasVerified);
    }
    check();
    return () => {
      cancelled = true;
    };
  }, [reminderSnoozedUntil]);

  async function handleDismiss() {
    setVisible(false);
    await snoozeMfaReminderAction();
  }

  if (!visible) return null;

  return (
    <div className="flex items-center justify-between gap-4 border-b bg-amber-50 px-6 py-2.5 text-sm dark:bg-amber-950/40">
      <span>
        Add an authenticator app to protect your account.{" "}
        <Link href="/dashboard/account/security" className="font-medium underline">
          Set up MFA
        </Link>
      </span>
      <Button variant="ghost" size="sm" onClick={handleDismiss}>
        Remind me later
      </Button>
    </div>
  );
}
