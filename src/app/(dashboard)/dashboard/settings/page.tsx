import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { canManageOrg } from "@/lib/permissions/roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { deleteOrganizationAction, renameOrganizationAction } from "./actions";

/**
 * `/dashboard/settings` is the UI for `organizations_update`/`_delete`
 * RLS — both already existed and were already RLS-verified
 * (docs/FEATURE_REGISTER.md's "Organization deletion" row, previously
 * "no UI yet"). Rename is `owner`/`org_admin`; delete is `owner` only.
 * Both are `has_org_role_with_mfa`-gated exactly like `divisions_update`
 * and the team page's membership writes — see those pages' actions.ts.
 */
export default async function SettingsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  const supabase = await createClient();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  const canManageRole = canManageOrg(active.role);
  const mfaRequiredForRole = active.organization.mfa_required_roles.some((role) =>
    active.role.includes(role),
  );
  const mfaSatisfied = aal?.currentLevel === "aal2";
  const canWrite = canManageRole && (!mfaRequiredForRole || mfaSatisfied);
  const mfaBlocked = canManageRole && !canWrite;
  const canDelete = canWrite && active.role.includes("owner");

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      {mfaBlocked ? (
        <p className="text-sm text-muted-foreground">
          Your role needs a completed MFA check to rename or delete this organization.{" "}
          <Link href="/dashboard/account/security" className="underline">
            Set up or verify an authenticator app
          </Link>
          , then come back here.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Organization name</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <form action={renameOrganizationAction} className="flex items-end gap-2">
              <div className="flex-1">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" defaultValue={active.organization.name} required />
              </div>
              <Button type="submit" variant="outline" size="sm">
                Save
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">
              Only owners and organization admins can rename the organization.
            </p>
          )}
        </CardContent>
      </Card>

      {active.role.includes("owner") ? (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-base text-destructive">Danger zone</CardTitle>
          </CardHeader>
          <CardContent>
            {canDelete ? (
              <form action={deleteOrganizationAction} className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  Deleting this organization permanently removes every member, division,
                  contact, project, task, comment, notification, and synced booking/payment
                  record it owns. This cannot be undone. Type{" "}
                  <strong>{active.organization.name}</strong> below to confirm.
                </p>
                <div>
                  <Label htmlFor="confirm_name" className="text-xs text-muted-foreground">
                    Organization name
                  </Label>
                  <Input id="confirm_name" name="confirm_name" required />
                </div>
                <Button type="submit" variant="destructive" size="sm" className="self-start">
                  Delete this organization
                </Button>
              </form>
            ) : (
              <p className="text-sm text-muted-foreground">
                Your role needs a completed MFA check to delete this organization.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
