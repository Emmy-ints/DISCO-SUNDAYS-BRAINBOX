import { describe, expect, it } from "vitest";
import {
  CREATOR_MEMBERSHIP_PRICE_CENTS,
  getCreatorMembershipStatus,
  getMembershipStatus,
  MEMBERSHIP_ACTIVE_WINDOW_DAYS,
  MEMBERSHIP_PRICE_CENTS,
  type MembershipPayment,
} from "./membership";

const NOW = new Date("2026-12-16T00:00:00Z");

function payment(overrides: Partial<MembershipPayment>): MembershipPayment {
  return {
    amount_cents: MEMBERSHIP_PRICE_CENTS,
    currency: "USD",
    status: "COMPLETED",
    created_at: NOW.toISOString(),
    ...overrides,
  };
}

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

describe("getMembershipStatus", () => {
  it("is active with a recent $200 USD completed payment", () => {
    const status = getMembershipStatus([payment({ created_at: daysAgo(5) })], NOW);
    expect(status.active).toBe(true);
    expect(status.lastPaymentDate).toBe(daysAgo(5));
  });

  it("is lapsed once the most recent payment is older than the active window", () => {
    const status = getMembershipStatus(
      [payment({ created_at: daysAgo(MEMBERSHIP_ACTIVE_WINDOW_DAYS + 1) })],
      NOW,
    );
    expect(status.active).toBe(false);
    expect(status.lastPaymentDate).toBe(daysAgo(MEMBERSHIP_ACTIVE_WINDOW_DAYS + 1));
  });

  it("is active exactly at the edge of the active window", () => {
    const status = getMembershipStatus(
      [payment({ created_at: daysAgo(MEMBERSHIP_ACTIVE_WINDOW_DAYS) })],
      NOW,
    );
    expect(status.active).toBe(true);
  });

  it("has no membership when there are no payments at all", () => {
    const status = getMembershipStatus([], NOW);
    expect(status.active).toBe(false);
    expect(status.lastPaymentDate).toBeNull();
  });

  it("ignores a payment for the wrong amount", () => {
    const status = getMembershipStatus(
      [payment({ amount_cents: 7_500, created_at: daysAgo(1) })],
      NOW,
    );
    expect(status.active).toBe(false);
    expect(status.lastPaymentDate).toBeNull();
  });

  it("ignores a payment in the wrong currency", () => {
    const status = getMembershipStatus(
      [payment({ currency: "CAD", created_at: daysAgo(1) })],
      NOW,
    );
    expect(status.active).toBe(false);
    expect(status.lastPaymentDate).toBeNull();
  });

  it("ignores a payment that isn't COMPLETED", () => {
    const status = getMembershipStatus(
      [payment({ status: "FAILED", created_at: daysAgo(1) })],
      NOW,
    );
    expect(status.active).toBe(false);
    expect(status.lastPaymentDate).toBeNull();
  });

  it("picks the most recent completed membership payment among several", () => {
    const status = getMembershipStatus(
      [
        payment({ created_at: daysAgo(60) }),
        payment({ created_at: daysAgo(3) }),
        payment({ created_at: daysAgo(90) }),
      ],
      NOW,
    );
    expect(status.active).toBe(true);
    expect(status.lastPaymentDate).toBe(daysAgo(3));
  });

  it("ignores a non-membership payment even if it's the most recent one", () => {
    const status = getMembershipStatus(
      [
        payment({ created_at: daysAgo(10) }),
        payment({ amount_cents: 5_000, created_at: daysAgo(1) }),
      ],
      NOW,
    );
    expect(status.active).toBe(true);
    expect(status.lastPaymentDate).toBe(daysAgo(10));
  });
});

describe("getCreatorMembershipStatus", () => {
  it("is active with a recent $250 USD completed payment", () => {
    const status = getCreatorMembershipStatus(
      [payment({ amount_cents: CREATOR_MEMBERSHIP_PRICE_CENTS, created_at: daysAgo(5) })],
      NOW,
    );
    expect(status.active).toBe(true);
    expect(status.lastPaymentDate).toBe(daysAgo(5));
  });

  it("ignores a $200 Unlimited Membership payment — different tier, different price", () => {
    const status = getCreatorMembershipStatus(
      [payment({ amount_cents: MEMBERSHIP_PRICE_CENTS, created_at: daysAgo(1) })],
      NOW,
    );
    expect(status.active).toBe(false);
    expect(status.lastPaymentDate).toBeNull();
  });

  it("is lapsed once the most recent $250 payment is older than the active window", () => {
    const status = getCreatorMembershipStatus(
      [
        payment({
          amount_cents: CREATOR_MEMBERSHIP_PRICE_CENTS,
          created_at: daysAgo(MEMBERSHIP_ACTIVE_WINDOW_DAYS + 1),
        }),
      ],
      NOW,
    );
    expect(status.active).toBe(false);
  });
});
