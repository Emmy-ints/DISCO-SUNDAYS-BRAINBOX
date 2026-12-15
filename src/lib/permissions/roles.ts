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

/**
 * Mirrors the RLS policies in supabase/migrations/20261216090000_crm_contacts.sql
 * — these are UI conveniences only (hide buttons the caller couldn't use
 * anyway); RLS is what actually enforces this, not these checks. See
 * docs/DECISIONS_NEEDED.md #21.
 */
export const CONTACTS_READ_WRITE_ROLES: MembershipRole[] = [
  "owner",
  "org_admin",
  "division_manager",
  "staff",
  "finance",
];
export const CONTACTS_DELETE_ROLES: MembershipRole[] = ["owner", "org_admin"];

export function canReadWriteContacts(role: MembershipRole | undefined): boolean {
  return !!role && CONTACTS_READ_WRITE_ROLES.includes(role);
}

export function canDeleteContacts(role: MembershipRole | undefined): boolean {
  return !!role && CONTACTS_DELETE_ROLES.includes(role);
}
