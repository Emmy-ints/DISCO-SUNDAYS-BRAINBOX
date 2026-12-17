/**
 * Small, dependency-free timezone helpers for this module only — no
 * date/timezone library (date-fns-tz, luxon, Temporal) is installed
 * anywhere in this app, and adding one for a single feature would be out
 * of proportion. These use the standard Intl.DateTimeFormat round-trip
 * technique instead of a library.
 */

/** A deliberately small, fixed set of common zones — a default, not a
 * confirmed list, see docs/DECISIONS_NEEDED.md. Any valid IANA zone name
 * still works if typed directly, since the underlying column is free text. */
export const COMMON_TIME_ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "UTC",
  "Europe/London",
];

/**
 * Converts a "YYYY-MM-DD" date and "HH:mm" time, understood as wall-clock
 * local time in `timeZone`, into the equivalent UTC instant (ISO string).
 */
export function zonedDateTimeToUtcIso(dateStr: string, timeStr: string, timeZone: string): string {
  const naiveUtc = new Date(`${dateStr}T${timeStr}:00Z`);

  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(naiveUtc);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;

  const asIfUtcInZone = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  const offsetMs = asIfUtcInZone - naiveUtc.getTime();
  return new Date(naiveUtc.getTime() - offsetMs).toISOString();
}

/** The "YYYY-MM-DD" local calendar date a UTC instant falls on in `timeZone`. */
export function localDateKey(isoInstant: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(isoInstant));
}

/** Splits a UTC instant back into local "YYYY-MM-DD" and "HH:mm" for form defaults. */
export function isoToZonedParts(isoInstant: string, timeZone: string): { date: string; time: string } {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts = dtf.formatToParts(new Date(isoInstant));
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` };
}

/**
 * Formats a UTC instant for display in its own timeZone, e.g. "Feb 12, 2027,
 * 7:00 PM EST". Each item can carry a different time_zone, so the
 * abbreviation (`timeZoneName: "short"`) is load-bearing, not decorative —
 * without it, two items shown together with the same wall-clock time could
 * silently be in different zones.
 */
export function formatZoned(isoInstant: string, timeZone: string): string {
  // dateStyle/timeStyle can't be combined with timeZoneName (Intl throws
  // "Invalid option"), so this spells out the equivalent components instead.
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(isoInstant));
}
