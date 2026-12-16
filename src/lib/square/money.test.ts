import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

describe("formatMoney", () => {
  it("formats whole-dollar USD cents", () => {
    expect(formatMoney(20_000, "USD")).toBe("$200.00");
  });

  it("formats USD cents with a fractional amount", () => {
    expect(formatMoney(7_500, "USD")).toBe("$75.00");
  });

  it("formats zero", () => {
    expect(formatMoney(0, "USD")).toBe("$0.00");
  });

  it("falls back to a plain number + code for an unrecognized currency", () => {
    expect(formatMoney(5_000, "NOTACODE")).toBe("50.00 NOTACODE");
  });
});
