/** How long a dismissed reminder stays dismissed before it reappears. */
export const MFA_REMINDER_SNOOZE_DAYS = 14;

/** membership_role values, in the order shown in the org MFA policy editor. */
export const MFA_POLICY_ROLE_ORDER = [
  "owner",
  "org_admin",
  "division_manager",
  "staff",
  "finance",
  "client",
  "contractor",
  "artist",
] as const;
