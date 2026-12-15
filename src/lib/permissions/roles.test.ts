import { describe, expect, it } from "vitest";
import { canManageOrg, ROLE_LABELS } from "./roles";

describe("canManageOrg", () => {
  it("allows owner and org_admin", () => {
    expect(canManageOrg("owner")).toBe(true);
    expect(canManageOrg("org_admin")).toBe(true);
  });

  it("denies every other role, including undefined (no membership)", () => {
    expect(canManageOrg("division_manager")).toBe(false);
    expect(canManageOrg("staff")).toBe(false);
    expect(canManageOrg("finance")).toBe(false);
    expect(canManageOrg("client")).toBe(false);
    expect(canManageOrg(undefined)).toBe(false);
  });
});

describe("ROLE_LABELS", () => {
  it("has a label for every membership_role value", () => {
    const roles = ["owner", "org_admin", "division_manager", "staff", "finance", "client"] as const;
    for (const role of roles) {
      expect(ROLE_LABELS[role]).toBeTruthy();
    }
  });
});
