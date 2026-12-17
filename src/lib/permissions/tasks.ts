import type { MembershipRole } from "@/lib/permissions/roles";

function hasAnyRole(roles: MembershipRole[] | undefined, allowed: MembershipRole[]): boolean {
  return !!roles && roles.some((role) => allowed.includes(role));
}

/**
 * Mirrors supabase/migrations/20261222100000_deadlines_milestones.sql —
 * only `owner`/`org_admin`/`division_manager` may approve a task whose
 * `approval_required` is true as it transitions to `done`, enforced at
 * the database layer by `enforce_task_approval()`, not by RLS alone
 * (same shape as `canApproveReleases`/`enforce_release_item_approval()`).
 */
export const TASK_APPROVE_ROLES: MembershipRole[] = ["owner", "org_admin", "division_manager"];

export function canApproveTasks(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, TASK_APPROVE_ROLES);
}
