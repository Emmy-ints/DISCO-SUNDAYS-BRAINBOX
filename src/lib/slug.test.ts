import { describe, expect, it } from "vitest";
import { slugify } from "./slug";

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("Disco Sundays")).toMatch(/^disco-sundays-[a-z0-9]{6}$/);
  });

  it("strips characters that aren't letters or digits", () => {
    expect(slugify("Emma, For You!! ")).toMatch(/^emma-for-you-[a-z0-9]{6}$/);
  });

  it("falls back to 'org' when nothing alphanumeric remains", () => {
    expect(slugify("!!!")).toMatch(/^org-[a-z0-9]{6}$/);
  });

  it("produces a different suffix on each call, so two same-named orgs don't collide", () => {
    expect(slugify("Disco Sundays")).not.toBe(slugify("Disco Sundays"));
  });
});
