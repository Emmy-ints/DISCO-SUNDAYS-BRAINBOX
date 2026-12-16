"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  generateRecoveryCodesAction,
  getRecoveryCodeCountsAction,
  logMfaEventAction,
  updateMfaPolicyAction,
} from "@/app/(dashboard)/dashboard/account/security/actions";
import { ROLE_LABELS } from "@/lib/permissions/roles";
import type { MembershipRole } from "@/lib/permissions/roles";
import { MFA_POLICY_ROLE_ORDER } from "@/lib/mfa/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type ManagedOrganization = {
  id: string;
  name: string;
  role: MembershipRole[];
  mfaRequiredRoles: MembershipRole[];
};

type FactorState = "loading" | "unenrolled" | "enrolling" | "verified";

export function MfaSecurityPanel({
  recoveryCodeCounts: initialRecoveryCodeCounts,
  managedOrganizations,
}: {
  recoveryCodeCounts: { total: number; remaining: number };
  managedOrganizations: ManagedOrganization[];
}) {
  const [state, setState] = useState<FactorState>("loading");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryCodeCounts, setRecoveryCodeCounts] = useState(initialRecoveryCodeCounts);

  useEffect(() => {
    let cancelled = false;

    async function refreshFactors() {
      const supabase = createClient();
      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (listError) {
        setError(listError.message);
        setState("unenrolled");
        return;
      }
      const verified = data.totp.find((f) => f.status === "verified");
      setState(verified ? "verified" : "unenrolled");
      setFactorId(verified?.id ?? null);
    }

    refreshFactors();
    return () => {
      cancelled = true;
    };
  }, []);

  async function startEnroll() {
    setError(null);
    setLoading(true);
    const supabase = createClient();

    // A previous enrollment attempt that was abandoned before verification
    // (wrong code, closed tab, etc.) leaves an "unverified" totp factor
    // behind, and Supabase enforces a unique friendly name per user even
    // across unverified factors — listFactors() doesn't surface them to
    // find and clean up, so instead every attempt gets its own name to
    // avoid colliding with one left over from an earlier attempt.
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `totp-${Date.now()}`,
    });

    if (enrollError || !data) {
      setError(enrollError?.message ?? "Could not start enrollment.");
      setLoading(false);
      return;
    }

    setFactorId(data.id);
    setQrCode(data.totp.qr_code);
    setSecret(data.totp.secret);
    setState("enrolling");
    setLoading(false);
  }

  async function cancelEnroll() {
    if (factorId) {
      const supabase = createClient();
      await supabase.auth.mfa.unenroll({ factorId });
    }
    setFactorId(null);
    setQrCode(null);
    setSecret(null);
    setCode("");
    setError(null);
    setState("unenrolled");
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!factorId) return;
    setLoading(true);
    setError(null);

    const supabase = createClient();
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId,
    });
    if (challengeError || !challenge) {
      setError(challengeError?.message ?? "Could not start verification.");
      setLoading(false);
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code,
    });

    if (verifyError) {
      await logMfaEventAction("mfa.verify_failed", { context: "enroll" });
      setError("Incorrect code. Check your authenticator app and try again.");
      setCode("");
      setLoading(false);
      return;
    }

    await logMfaEventAction("mfa.enrolled");
    const codes = await generateRecoveryCodesAction();
    setRecoveryCodes(codes);
    setRecoveryCodeCounts({ total: codes.length, remaining: codes.length });
    setQrCode(null);
    setSecret(null);
    setCode("");
    setState("verified");
    setLoading(false);
  }

  async function handleRemove() {
    if (!factorId) return;
    setRemoveError(null);
    setLoading(true);
    const supabase = createClient();
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });

    if (unenrollError) {
      setRemoveError(
        "Removing your authenticator needs a fresh MFA check. Sign out and back in, then try " +
          "again, or use account recovery if you've lost access to it.",
      );
      setLoading(false);
      return;
    }

    await logMfaEventAction("mfa.unenrolled", { reason: "manual" });
    await supabase.rpc("clear_mfa_recovery_codes");
    setRecoveryCodeCounts({ total: 0, remaining: 0 });
    setFactorId(null);
    setLoading(false);
    setState("unenrolled");
  }

  async function handleRegenerateCodes() {
    setLoading(true);
    const codes = await generateRecoveryCodesAction();
    setRecoveryCodes(codes);
    const counts = await getRecoveryCodeCountsAction();
    setRecoveryCodeCounts(counts);
    setLoading(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Authenticator app</CardTitle>
          <CardDescription>
            Use an app like Google Authenticator, Authy or 1Password to generate 6-digit codes
            when you sign in or perform a sensitive action.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {state === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}

          {state === "unenrolled" && (
            <>
              <p className="text-sm">No authenticator app is set up yet.</p>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <Button onClick={startEnroll} disabled={loading} className="self-start">
                Add authenticator app
              </Button>
            </>
          )}

          {state === "enrolling" && (
            <form onSubmit={handleVerify} className="flex flex-col gap-4">
              <p className="text-sm">
                Scan this QR code with your authenticator app, or enter the setup key manually.
              </p>
              {qrCode ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrCode}
                  alt="QR code for authenticator app setup"
                  width={200}
                  height={200}
                  className="self-start rounded-md border"
                />
              ) : null}
              {secret ? (
                <p className="font-mono text-xs break-all text-muted-foreground">
                  Setup key: {secret}
                </p>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="enroll-code">6-digit code</Label>
                <Input
                  id="enroll-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
              </div>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <div className="flex gap-2">
                <Button type="submit" disabled={loading || code.length !== 6}>
                  Verify and enable
                </Button>
                <Button type="button" variant="ghost" onClick={cancelEnroll} disabled={loading}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {state === "verified" && (
            <>
              <p className="text-sm">
                <span className="font-medium text-green-700 dark:text-green-500">Enabled.</span>{" "}
                Your account is protected by an authenticator app.
              </p>
              {removeError ? <p className="text-sm text-destructive">{removeError}</p> : null}
              <Button
                variant="destructive"
                size="sm"
                onClick={handleRemove}
                disabled={loading}
                className="self-start"
              >
                Remove authenticator app
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      {state === "verified" && (
        <Card>
          <CardHeader>
            <CardTitle>Recovery codes</CardTitle>
            <CardDescription>
              Use a recovery code to get back into your account if you lose access to your
              authenticator app. Each code works once. Store them somewhere safe — a password
              manager, not a note on your desktop.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {recoveryCodes ? (
              <div className="grid grid-cols-2 gap-1 rounded-md border bg-muted/40 p-3 font-mono text-sm">
                {recoveryCodes.map((rc) => (
                  <span key={rc}>{rc}</span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {recoveryCodeCounts.remaining} of {recoveryCodeCounts.total} recovery codes
                remaining.
              </p>
            )}
            {recoveryCodes ? (
              <p className="text-sm text-muted-foreground">
                These codes won&apos;t be shown again. Regenerating creates a new set and
                invalidates these.
              </p>
            ) : null}
          </CardContent>
          <CardFooter>
            <Button variant="outline" size="sm" onClick={handleRegenerateCodes} disabled={loading}>
              {recoveryCodes ? "Regenerate codes" : "View / regenerate recovery codes"}
            </Button>
          </CardFooter>
        </Card>
      )}

      {managedOrganizations.map((org) => (
        <OrgMfaPolicyCard key={org.id} organization={org} />
      ))}
    </div>
  );
}

function OrgMfaPolicyCard({ organization }: { organization: ManagedOrganization }) {
  const [selected, setSelected] = useState<Set<MembershipRole>>(
    new Set(organization.mfaRequiredRoles),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function toggleRole(role: MembershipRole) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(role)) {
        next.delete(role);
      } else {
        next.add(role);
      }
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.set("orgId", organization.id);
      for (const role of selected) {
        formData.append("roles", role);
      }
      await updateMfaPolicyAction(formData);
      setMessage("Saved.");
    } catch (err) {
      setMessage(
        err instanceof Error
          ? `Could not save: ${err.message}. You may need to complete an MFA check first.`
          : "Could not save.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>MFA requirement — {organization.name}</CardTitle>
        <CardDescription>
          Choose which roles must complete MFA before they can perform sensitive actions
          (renaming the organization, managing members, changing divisions) in this organization.
          Reads and viewing data are never blocked by this setting.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          {MFA_POLICY_ROLE_ORDER.map((role) => (
            <label key={role} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.has(role)}
                onChange={() => toggleRole(role)}
                className="h-4 w-4 rounded border-input"
              />
              {ROLE_LABELS[role]}
            </label>
          ))}
        </div>
      </CardContent>
      <CardFooter className="flex items-center gap-3">
        <Button size="sm" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
      </CardFooter>
    </Card>
  );
}
