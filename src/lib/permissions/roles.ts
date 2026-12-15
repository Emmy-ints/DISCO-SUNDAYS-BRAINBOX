import type { Enums } from "@/lib/supabase/types";

export type MembershipRole = Enums<"membership_role">;

/**
 * Baseline role labels for display only. This is the starting permission
 * matrix from the DISCO OS build guide (Section 6) — it is a default, not
 * confirmed business policy, and the business may refine or rename these
 * roles per org. See docs/PERMISSION_MATRIX.md.
 */
export const ROLE_LABELS: Record<MembershipRole, string> = {
  owner: "Owner",
  org_admin: "Organization Admin",
  division_manager: "Division Manager",
  staff: "Staff",
  finance: "Finance",
  client: "Client",
};

export const ORG_MANAGING_ROLES: MembershipRole[] = ["owner", "org_admin"];

export function canManageOrg(role: MembershipRole | undefined): boolean {
  return !!role && ORG_MANAGING_ROLES.includes(role);
}
