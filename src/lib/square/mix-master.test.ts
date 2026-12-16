import { describe, expect, it } from "vitest";
import { classifyMixMasterServiceName } from "./mix-master";

describe("classifyMixMasterServiceName", () => {
  it("classifies a mixing service name", () => {
    expect(classifyMixMasterServiceName("Mixing Session")).toBe("mixing");
  });

  it("classifies a mastering service name", () => {
    expect(classifyMixMasterServiceName("Mastering Session")).toBe("mastering");
  });

  it("matches case-insensitively", () => {
    expect(classifyMixMasterServiceName("MIXING")).toBe("mixing");
    expect(classifyMixMasterServiceName("mastering")).toBe("mastering");
  });

  it("matches as a substring within a longer catalog name", () => {
    expect(classifyMixMasterServiceName("Disco Sundays Mixing - 1 Hour")).toBe("mixing");
    expect(classifyMixMasterServiceName("Disco Sundays Mastering - 2 Hour")).toBe("mastering");
  });

  it("does not match an unrelated service name", () => {
    expect(classifyMixMasterServiceName("Disco Sundays Crash Test")).toBeNull();
    expect(classifyMixMasterServiceName("Disco Sundays Unlimited Membership")).toBeNull();
  });

  it("does not match null or an empty string", () => {
    expect(classifyMixMasterServiceName(null)).toBeNull();
    expect(classifyMixMasterServiceName("")).toBeNull();
  });

  it("prefers mixing when a name somehow contains both words", () => {
    expect(classifyMixMasterServiceName("Mixing and Mastering Bundle")).toBe("mixing");
  });
});
