import { describe, expect, it } from "vitest";
import { deriveSquareCustomerDisplayName } from "./sync";

describe("deriveSquareCustomerDisplayName", () => {
  it("prefers given + family name", () => {
    expect(
      deriveSquareCustomerDisplayName({
        id: "CUST1",
        given_name: "Jane",
        family_name: "Doe",
        company_name: "Acme",
        email_address: "jane@example.com",
      }),
    ).toBe("Jane Doe");
  });

  it("falls back to company name when no person name is present", () => {
    expect(
      deriveSquareCustomerDisplayName({
        id: "CUST1",
        company_name: "Acme Studios",
        email_address: "jane@example.com",
      }),
    ).toBe("Acme Studios");
  });

  it("falls back to email when no name or company is present", () => {
    expect(
      deriveSquareCustomerDisplayName({ id: "CUST1", email_address: "jane@example.com" }),
    ).toBe("jane@example.com");
  });

  it("falls back to the Square customer id as a last resort", () => {
    expect(deriveSquareCustomerDisplayName({ id: "CUST1" })).toBe("CUST1");
  });

  it("trims a lone given or family name with no partner", () => {
    expect(deriveSquareCustomerDisplayName({ id: "CUST1", given_name: "Jane" })).toBe("Jane");
  });
});
