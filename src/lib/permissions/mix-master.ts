import type { MembershipRole } from "@/lib/permissions/roles";

function hasAnyRole(roles: MembershipRole[] | undefined, allowed: MembershipRole[]): boolean {
  return !!roles && roles.some((role) => allowed.includes(role));
}

/**
 * Decision #7 (docs/DECISIONS_NEEDED.md), owner-confirmed (2026-12-17):
 * owner/org_admin/division_manager have authority to mark a Mix/Master
 * session delivered/complete (QC sign-off) — same role set as
 * RELEASE_APPROVE_ROLES/TASK_APPROVE_ROLES, enforced at the database
 * layer by mix_master_qc's RLS (20261223090000_mix_master_qc.sql), not
 * by this check alone.
 */
export const MIX_MASTER_QC_ROLES: MembershipRole[] = ["owner", "org_admin", "division_manager"];

export function canMarkMixMasterDelivered(roles: MembershipRole[] | undefined): boolean {
  return hasAnyRole(roles, MIX_MASTER_QC_ROLES);
}
