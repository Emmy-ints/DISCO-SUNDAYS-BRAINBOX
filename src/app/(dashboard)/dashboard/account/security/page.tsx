import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { canManageOrg } from "@/lib/permissions/roles";
import { getRecoveryCodeCountsAction } from "./actions";
import { MfaSecurityPanel } from "@/components/mfa/mfa-security-panel";

export default async function AccountSecurityPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const recoveryCodeCounts = await getRecoveryCodeCountsAction();

  const managedOrganizations = context.memberships
    .filter((m) => canManageOrg(m.role))
    .map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      role: m.role,
      mfaRequiredRoles: m.organization.mfa_required_roles,
    }));

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account security</h1>
        <p className="text-sm text-muted-foreground">
          Manage multi-factor authentication for your account.
        </p>
      </div>
      <MfaSecurityPanel
        recoveryCodeCounts={recoveryCodeCounts}
        managedOrganizations={managedOrganizations}
      />
    </div>
  );
}
