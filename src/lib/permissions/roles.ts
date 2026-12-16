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
 * Shared by every "internal work data" table so far (CRM contacts,
 * projects/tasks) — every role except `client` can read/write, only
 * `owner`/`org_admin` can delete. Kept as separate named exports per
 * feature (not one shared constant used directly) so that if the
 * business later decides these should diverge, each table's RLS policy
 * and its matching UI check can be updated independently without
 * affecting the other. These are UI conveniences only (hide buttons the
 * caller couldn't use anyway); RLS is what actually enforces this.
 */
const INTERNAL_READ_WRITE_ROLES: MembershipRole[] = [
  "owner",
  "org_admin",
  "division_manager",
  "staff",
  "finance",
];
const INTERNAL_DELETE_ROLES: MembershipRole[] = ["owner", "org_admin"];

/** Mirrors supabase/migrations/20261216090000_crm_contacts.sql — see docs/DECISIONS_NEEDED.md #21. */
export const CONTACTS_READ_WRITE_ROLES = INTERNAL_READ_WRITE_ROLES;
export const CONTACTS_DELETE_ROLES = INTERNAL_DELETE_ROLES;

export function canReadWriteContacts(role: MembershipRole | undefined): boolean {
  return !!role && CONTACTS_READ_WRITE_ROLES.includes(role);
}

export function canDeleteContacts(role: MembershipRole | undefined): boolean {
  return !!role && CONTACTS_DELETE_ROLES.includes(role);
}

/** Mirrors supabase/migrations/20261217090000_projects_tasks.sql — see docs/DECISIONS_NEEDED.md #22. */
export const PROJECTS_READ_WRITE_ROLES = INTERNAL_READ_WRITE_ROLES;
export const PROJECTS_DELETE_ROLES = INTERNAL_DELETE_ROLES;

export function canReadWriteProjects(role: MembershipRole | undefined): boolean {
  return !!role && PROJECTS_READ_WRITE_ROLES.includes(role);
}

export function canDeleteProjects(role: MembershipRole | undefined): boolean {
  return !!role && PROJECTS_DELETE_ROLES.includes(role);
}

/**
 * Mirrors supabase/migrations/20261218090000_comments.sql — see
 * docs/DECISIONS_NEEDED.md #23. Read/write reuses the same roles as the
 * commented-on entity; moderation (deleting someone else's comment) is
 * owner/org_admin-only, which happens to be the same role list as
 * CONTACTS_DELETE_ROLES/PROJECTS_DELETE_ROLES today but is named
 * separately since the RLS policy itself is a separate rule (an
 * author can always delete their own comment regardless of role).
 */
export const COMMENTS_READ_WRITE_ROLES = INTERNAL_READ_WRITE_ROLES;
export const COMMENTS_MODERATE_ROLES = INTERNAL_DELETE_ROLES;

export function canReadWriteComments(role: MembershipRole | undefined): boolean {
  return !!role && COMMENTS_READ_WRITE_ROLES.includes(role);
}

export function canModerateComments(role: MembershipRole | undefined): boolean {
  return !!role && COMMENTS_MODERATE_ROLES.includes(role);
}
