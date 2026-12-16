import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canManageOrg } from "@/lib/permissions/roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { renameDivisionAction, toggleDivisionAction } from "./actions";

/**
 * Decision #1 (docs/DECISIONS_NEEDED.md): Disco Sundays is one organization
 * with six divisions, seeded at org creation
 * (supabase/migrations/20261215090000_foundation.sql's `create_organization`
 * function). Any org member can view which divisions are enabled
 * (`divisions_select` RLS). Only `owner`/`org_admin` can rename or toggle
 * them, via `divisions_update` RLS — which, per
 * supabase/migrations/20261215100000_mfa.sql, checks
 * `has_org_role_with_mfa`, not plain `has_org_role`: for a role in the
 * org's `mfa_required_roles` (owner/org_admin by default — docs/MFA.md),
 * the write is only allowed once the session is at `aal2`. No new schema/
 * RLS/permission helper — this is the first UI to actually exercise that
 * existing, already-live-RLS-verified MFA gate (nothing else yet writes to
 * organizations/memberships/divisions).
 */
export default async function DivisionsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  const supabase = await createClient();
  const [{ data: divisions, error: divisionsError }, { data: aal }] = await Promise.all([
    supabase
      .from("divisions")
      .select("id, key, name, enabled")
      .eq("organization_id", active.organization_id)
      .order("key"),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (divisionsError) throw new Error(divisionsError.message);

  const canManageRole = canManageOrg(active.role);
  const mfaRequiredForRole = active.organization.mfa_required_roles.some((role) =>
    active.role.includes(role),
  );
  const mfaSatisfied = aal?.currentLevel === "aal2";
  // Mirrors has_org_role_with_mfa exactly: role check passes, and either
  // the role isn't one of this org's mfa_required_roles, or the session
  // is already at aal2. If this ever drifts from the RLS function, the
  // server actions still fall back to a zero-rows-updated error.
  const canWrite = canManageRole && (!mfaRequiredForRole || mfaSatisfied);
  const mfaBlocked = canManageRole && !canWrite;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Divisions</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      {mfaBlocked ? (
        <p className="text-sm text-muted-foreground">
          Your role needs a completed MFA check to rename or enable/disable a division.{" "}
          <Link href="/dashboard/account/security" className="underline">
            Set up or verify an authenticator app
          </Link>
          , then come back here.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {canWrite ? "Rename or enable/disable a division" : "Divisions in this organization"}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y">
            {(divisions ?? []).map((division) => (
              <li key={division.id} className="flex flex-col gap-2 px-6 py-4">
                {canWrite ? (
                  <form action={renameDivisionAction} className="flex items-end gap-2">
                    <input type="hidden" name="division_id" value={division.id} />
                    <div className="flex-1">
                      <Label htmlFor={`name-${division.id}`} className="text-xs text-muted-foreground">
                        {division.key}
                      </Label>
                      <Input id={`name-${division.id}`} name="name" defaultValue={division.name} />
                    </div>
                    <Button type="submit" variant="outline" size="sm">
                      Save
                    </Button>
                  </form>
                ) : (
                  <div>
                    <p className="font-medium">{division.name}</p>
                    <p className="text-xs text-muted-foreground">{division.key}</p>
                  </div>
                )}

                <div className="flex items-center justify-between text-sm">
                  <span className={division.enabled ? "text-muted-foreground" : "text-destructive"}>
                    {division.enabled ? "Enabled" : "Disabled"}
                  </span>
                  {canWrite ? (
                    <form action={toggleDivisionAction}>
                      <input type="hidden" name="division_id" value={division.id} />
                      <input type="hidden" name="enabled" value={division.enabled ? "off" : "on"} />
                      <Button type="submit" variant="ghost" size="sm">
                        {division.enabled ? "Disable" : "Enable"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
