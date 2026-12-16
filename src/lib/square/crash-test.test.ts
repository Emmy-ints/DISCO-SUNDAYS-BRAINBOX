import { describe, expect, it } from "vitest";
import { isCrashTestServiceName } from "@/lib/square/crash-test";

describe("isCrashTestServiceName", () => {
  it("matches Square's real catalog item name", () => {
    expect(isCrashTestServiceName("Disco Sundays Crash Test")).toBe(true);
  });

  it("matches case-insensitively", () => {
    expect(isCrashTestServiceName("crash test")).toBe(true);
    expect(isCrashTestServiceName("CRASH TEST")).toBe(true);
  });

  it("matches as a substring within a longer name", () => {
    expect(isCrashTestServiceName("Disco Sundays Crash Test - Artist Evaluation")).toBe(true);
  });

  it("does not match an unrelated service name", () => {
    expect(isCrashTestServiceName("Mixing Session")).toBe(false);
    expect(isCrashTestServiceName("Disco Sundays Unlimited Membership")).toBe(false);
  });

  it("does not match null", () => {
    expect(isCrashTestServiceName(null)).toBe(false);
  });

  it("does not match an empty string", () => {
    expect(isCrashTestServiceName("")).toBe(false);
  });
});
