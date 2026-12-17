/**
 * Decision #3 (docs/DECISIONS_NEEDED.md): Unlimited Membership is $200/month,
 * billed monthly with no fixed term, no rollover of unused time. Decision #30
 * (owner's chosen approach, since the Square sync has no subscription
 * concept of its own): infer "currently active" from a recent $200 USD
 * payment, not from syncing Square's separate Subscriptions API.
 *
 * ACTIVE_WINDOW_DAYS (35, not exactly 30) is a default, not confirmed
 * policy — it's meant to tolerate a few days of billing-date drift between
 * monthly charges without flagging a still-paying member as lapsed; flag
 * for the owner to confirm or override, same as every other "implemented
 * as a default" row in docs/DECISIONS_NEEDED.md.
 *
 * Creator Membership / Personal Audio Engineer Plan (decision #3's second
 * tier) is owner-confirmed (2026-12-17) at $250/month — the site's $200
 * listing for the same duration is the stale one. Detected the same way,
 * same active window, since no separate terms (daily cap, rollover, etc.)
 * were confirmed for this tier beyond its price — don't assume the
 * Unlimited Membership's 4hr/day cap applies to it too, that's not stated
 * anywhere.
 */
export const MEMBERSHIP_PRICE_CENTS = 20_000;
export const CREATOR_MEMBERSHIP_PRICE_CENTS = 25_000;
export const MEMBERSHIP_CURRENCY = "USD";
export const MEMBERSHIP_ACTIVE_WINDOW_DAYS = 35;

/** Decision #3: 4 hours/day usage cap, no rollover — Unlimited Membership only. */
export const MEMBERSHIP_DAILY_CAP_MINUTES = 4 * 60;

export interface MembershipPayment {
  amount_cents: number;
  currency: string;
  status: string;
  created_at: string;
}

function isCompletedMembershipPayment(payment: MembershipPayment, priceCents: number): boolean {
  return (
    payment.status === "COMPLETED" &&
    payment.amount_cents === priceCents &&
    payment.currency === MEMBERSHIP_CURRENCY
  );
}

export interface MembershipStatus {
  active: boolean;
  lastPaymentDate: string | null;
}

/**
 * `payments.created_at` is this app's sync/row-insert time, not Square's own
 * payment timestamp — `payments.raw` only stores the zod-validated fields
 * (no `.passthrough()`), so Square's own `created_at` isn't captured yet
 * (see decision #26's known gaps). Close enough for a near-real-time
 * webhook sync; would be wrong for a backfill, which isn't built either.
 */
export function getMembershipStatus(
  payments: MembershipPayment[],
  now: Date = new Date(),
  priceCents: number = MEMBERSHIP_PRICE_CENTS,
): MembershipStatus {
  const completed = payments.filter((payment) => isCompletedMembershipPayment(payment, priceCents));
  if (completed.length === 0) return { active: false, lastPaymentDate: null };

  const mostRecent = completed.reduce((latest, payment) =>
    new Date(payment.created_at) > new Date(latest.created_at) ? payment : latest,
  );

  const ageMs = now.getTime() - new Date(mostRecent.created_at).getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);

  return {
    active: ageDays >= 0 && ageDays <= MEMBERSHIP_ACTIVE_WINDOW_DAYS,
    lastPaymentDate: mostRecent.created_at,
  };
}

export function getCreatorMembershipStatus(
  payments: MembershipPayment[],
  now: Date = new Date(),
): MembershipStatus {
  return getMembershipStatus(payments, now, CREATOR_MEMBERSHIP_PRICE_CENTS);
}
