import { describe, expect, it } from "vitest";
import {
  canManageOrg,
  canReadWriteContacts,
  formatRoles,
  ROLE_LABELS,
} from "./roles";

describe("canManageOrg", () => {
  it("allows owner and org_admin", () => {
    expect(canManageOrg(["owner"])).toBe(true);
    expect(canManageOrg(["org_admin"])).toBe(true);
  });

  it("denies every other single role, including undefined (no membership)", () => {
    expect(canManageOrg(["division_manager"])).toBe(false);
    expect(canManageOrg(["staff"])).toBe(false);
    expect(canManageOrg(["finance"])).toBe(false);
    expect(canManageOrg(["client"])).toBe(false);
    expect(canManageOrg(["contractor"])).toBe(false);
    expect(canManageOrg(["artist"])).toBe(false);
    expect(canManageOrg(undefined)).toBe(false);
    expect(canManageOrg([])).toBe(false);
  });

  it("allows a multi-role membership if any role qualifies", () => {
    expect(canManageOrg(["client", "owner"])).toBe(true);
    expect(canManageOrg(["staff", "client"])).toBe(false);
  });
});

describe("canReadWriteContacts (contractor/artist defaults)", () => {
  it("treats contractor as staff-equivalent (internal access)", () => {
    expect(canReadWriteContacts(["contractor"])).toBe(true);
  });

  it("treats artist as client-equivalent (no internal access) unless combined with another role", () => {
    expect(canReadWriteContacts(["artist"])).toBe(false);
    expect(canReadWriteContacts(["artist", "staff"])).toBe(true);
  });
});

describe("ROLE_LABELS", () => {
  it("has a label for every membership_role value", () => {
    const roles = [
      "owner",
      "org_admin",
      "division_manager",
      "staff",
      "finance",
      "client",
      "contractor",
      "artist",
    ] as const;
    for (const role of roles) {
      expect(ROLE_LABELS[role]).toBeTruthy();
    }
  });
});

describe("formatRoles", () => {
  it("joins multiple role labels", () => {
    expect(formatRoles(["staff", "artist"])).toBe("Staff, Artist");
  });

  it("returns an em dash placeholder for no roles", () => {
    expect(formatRoles(undefined)).toBe("—");
    expect(formatRoles([])).toBe("—");
  });
});
