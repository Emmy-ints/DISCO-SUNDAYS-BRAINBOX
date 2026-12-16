import type { Enums } from "@/lib/supabase/types";

export type MembershipRole = Enums<"membership_role">;

/**
 * Baseline role labels for display only. This is the starting permission
 * matrix from the DISCO OS build guide (Section 6), plus `contractor`/
 * `artist` added per decision #2 — it is a default, not confirmed
 * business policy, and the business may refine or rename these roles
 * per org. See docs/PERMISSION_MATRIX.md.
 */
export const ROLE_LABELS: Record<MembershipRole, string> = {
  owner: "Owner",
  org_admin: "Organization Admin",
  division_manager: "Division Manager",
  staff: "Staff",
  finance: "Finance",
  client: "Client",
  contractor: "Contractor",
  artist: "Artist",
};

/**
 * A membership now holds a non-empty array of roles (decision #2 — one
 * person can hold more than one role at once, e.g. staff + artist), so
 * every permission check below takes `roles: MembershipRole[]` and
 * grants access if *any* held role qualifies (the union of each role's
 * permissions, not an intersection).
 */
export function formatRoles(roles: MembershipRole[] | undefined): string {
  if (!roles || roles.length === 0) return "—";
  return roles.map((role) => ROLE_LABELS[role]).join(", ");
}

function hasAnyRole(roles: MembershipRole[] | undefined, allowed: MembershipRole[]): boolean {
  return !!roles && roles.some((role) => allowed.includes(role));
}

export const ORG_MANAGING_ROLES: MembershipRole[] = ["owner", "org_admin"];

export function canManageOrg(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, ORG_MANAGING_ROLES);
}

/**
 * Shared by every "internal work data" table so far (CRM contacts,
 * projects/tasks, comments) — every role except `client`/`artist` can
 * read/write, only `owner`/`org_admin` can delete. `contractor` was
 * added alongside `staff` (same internal-work access) and `artist` was
 * left out (same as `client` — no internal-work access) per decision #2
 * — a default, not confirmed business policy. Kept as separate named
 * exports per feature (not one shared constant used directly) so that if
 * the business later decides these should diverge, each table's RLS
 * policy and its matching UI check can be updated independently without
 * affecting the other. These are UI conveniences only (hide buttons the
 * caller couldn't use anyway); RLS is what actually enforces this.
 */
const INTERNAL_READ_WRITE_ROLES: MembershipRole[] = [
  "owner",
  "org_admin",
  "division_manager",
  "staff",
  "finance",
  "contractor",
];
const INTERNAL_DELETE_ROLES: MembershipRole[] = ["owner", "org_admin"];

/** Mirrors supabase/migrations/20261216090000_crm_contacts.sql — see docs/DECISIONS_NEEDED.md #21. */
export const CONTACTS_READ_WRITE_ROLES = INTERNAL_READ_WRITE_ROLES;
export const CONTACTS_DELETE_ROLES = INTERNAL_DELETE_ROLES;

export function canReadWriteContacts(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, CONTACTS_READ_WRITE_ROLES);
}

export function canDeleteContacts(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, CONTACTS_DELETE_ROLES);
}

/** Mirrors supabase/migrations/20261217090000_projects_tasks.sql — see docs/DECISIONS_NEEDED.md #22. */
export const PROJECTS_READ_WRITE_ROLES = INTERNAL_READ_WRITE_ROLES;
export const PROJECTS_DELETE_ROLES = INTERNAL_DELETE_ROLES;

export function canReadWriteProjects(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, PROJECTS_READ_WRITE_ROLES);
}

export function canDeleteProjects(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, PROJECTS_DELETE_ROLES);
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

export function canReadWriteComments(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, COMMENTS_READ_WRITE_ROLES);
}

export function canModerateComments(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, COMMENTS_MODERATE_ROLES);
}

/**
 * Mirrors the `payments_select` RLS policy in
 * supabase/migrations/20261221090000_square_sync.sql — narrower than
 * CONTACTS_READ_WRITE_ROLES (no `division_manager`/`staff`/`contractor`):
 * payment amounts are treated as financial data, not general internal-work
 * data. The membership entitlement dashboard (decision #30) is gated on
 * this, not CONTACTS_READ_WRITE_ROLES, since it's derived from payments.
 */
export const PAYMENTS_READ_ROLES: MembershipRole[] = ["owner", "org_admin", "finance"];

export function canReadPayments(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, PAYMENTS_READ_ROLES);
}
