import type { MembershipRole } from "@/lib/permissions/roles";

function hasAnyRole(roles: MembershipRole[] | undefined, allowed: MembershipRole[]): boolean {
  return !!roles && roles.some((role) => allowed.includes(role));
}

/**
 * Mirrors supabase/migrations/20261222090000_release_programme_calendar.sql
 * — same "internal work data" role split as contacts/projects/tasks
 * (every role except `client`/`artist` can read/write, only
 * `owner`/`org_admin` can delete), plus a new, narrower "approve"
 * permission not shared by any existing feature: only
 * `owner`/`org_admin`/`division_manager` may move an item out of
 * `awaiting_approval`, enforced at the database layer by
 * `enforce_release_item_approval()`, not by RLS alone. A default, not
 * confirmed business policy — see docs/DECISIONS_NEEDED.md.
 */
export const RELEASE_READ_WRITE_ROLES: MembershipRole[] = [
  "owner",
  "org_admin",
  "division_manager",
  "staff",
  "finance",
  "contractor",
];
export const RELEASE_DELETE_ROLES: MembershipRole[] = ["owner", "org_admin"];
export const RELEASE_APPROVE_ROLES: MembershipRole[] = ["owner", "org_admin", "division_manager"];

export function canReadWriteReleases(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, RELEASE_READ_WRITE_ROLES);
}

export function canDeleteReleases(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, RELEASE_DELETE_ROLES);
}

export function canApproveReleases(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, RELEASE_APPROVE_ROLES);
}
