import { describe, expect, it } from "vitest";
import { zonedDateTimeToUtcIso, localDateKey, isoToZonedParts, formatZoned } from "./timezone";

describe("zonedDateTimeToUtcIso", () => {
  it("converts a New York evening time (EST, UTC-5) to the correct UTC instant", () => {
    // Feb 12, 2027, 7:00 PM in America/New_York (standard time, no DST) is
    // midnight UTC on Feb 13.
    expect(zonedDateTimeToUtcIso("2027-02-12", "19:00", "America/New_York")).toBe(
      "2027-02-13T00:00:00.000Z",
    );
  });

  it("converts a Los Angeles time (PST, UTC-8) to the correct UTC instant", () => {
    expect(zonedDateTimeToUtcIso("2027-02-12", "09:00", "America/Los_Angeles")).toBe(
      "2027-02-12T17:00:00.000Z",
    );
  });

  it("round-trips through UTC with no offset", () => {
    expect(zonedDateTimeToUtcIso("2027-06-01", "12:30", "UTC")).toBe("2027-06-01T12:30:00.000Z");
  });

  it("accounts for summer DST in a zone that observes it", () => {
    // July is daylight time in New York (UTC-4), not standard time (UTC-5).
    expect(zonedDateTimeToUtcIso("2027-07-04", "20:00", "America/New_York")).toBe(
      "2027-07-05T00:00:00.000Z",
    );
  });
});

describe("localDateKey", () => {
  it("can place the same instant on different calendar days in different zones", () => {
    const instant = "2027-02-13T02:00:00.000Z";
    // 2am UTC on Feb 13 is 9pm Feb 12 in New York (EST, UTC-5) but still
    // Feb 13 in UTC itself — this is the core reason same-day conflict
    // detection must bucket by each item's own time_zone, not a shared one.
    expect(localDateKey(instant, "America/New_York")).toBe("2027-02-12");
    expect(localDateKey(instant, "UTC")).toBe("2027-02-13");
  });
});

describe("isoToZonedParts", () => {
  it("splits a UTC instant back into the local wall-clock date and time", () => {
    expect(isoToZonedParts("2027-02-13T00:00:00.000Z", "America/New_York")).toEqual({
      date: "2027-02-12",
      time: "19:00",
    });
  });

  it("round-trips with zonedDateTimeToUtcIso", () => {
    const iso = zonedDateTimeToUtcIso("2027-04-15", "14:45", "America/Chicago");
    expect(isoToZonedParts(iso, "America/Chicago")).toEqual({ date: "2027-04-15", time: "14:45" });
  });
});

describe("formatZoned", () => {
  it("includes the zone abbreviation, not just a bare wall-clock time", () => {
    // Without timeZoneName, two items in different zones showing the same
    // wall-clock time would be visually indistinguishable in a shared list.
    const iso = zonedDateTimeToUtcIso("2027-02-20", "19:00", "America/Los_Angeles");
    expect(formatZoned(iso, "America/Los_Angeles")).toBe("Feb 20, 2027, 7:00 PM PST");
  });

  it("reflects DST in the abbreviation for a zone that observes it", () => {
    const iso = zonedDateTimeToUtcIso("2027-07-04", "20:00", "America/New_York");
    expect(formatZoned(iso, "America/New_York")).toBe("Jul 4, 2027, 8:00 PM EDT");
  });
});
