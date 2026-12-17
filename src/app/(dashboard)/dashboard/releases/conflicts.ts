import { createClient } from "@/lib/supabase/server";
import { localDateKey } from "./timezone";

export type ConflictWarning = {
  kind: "release_item" | "booking";
  id: string;
  label: string;
};

/**
 * Same-calendar-day conflict check only — see
 * docs/DECISIONS_NEEDED.md and docs/BUILD_PLAN.md for why: `bookings` has
 * no end-time at the top level (only per-segment `duration_minutes`, see
 * supabase/migrations/20261221090000_square_sync.sql), so true minute-level
 * overlap detection isn't reliably possible yet, and there is no
 * radio-programming-specific schedule table anywhere in this app, so this
 * cannot check against radio programming beyond what's already in
 * release_programme_items itself. This is reported here and in the UI as
 * a known limitation, never claimed as complete overlap detection.
 *
 * Never writes anything — purely advisory, shown as a non-blocking
 * warning before the caller confirms a create/update.
 */
export async function findReleaseItemConflicts(params: {
  organizationId: string;
  plannedAtIso: string;
  timeZone: string;
  excludeItemId?: string;
}): Promise<ConflictWarning[]> {
  const { organizationId, plannedAtIso, timeZone, excludeItemId } = params;
  const targetDay = localDateKey(plannedAtIso, timeZone);

  // Narrow with a +/-2 day UTC window first (any IANA zone's local day for
  // a UTC instant falls within 1 day of it), then compare each row's own
  // local day exactly in JS — Postgres can't do the per-row dynamic
  // `at time zone time_zone` comparison through a plain PostgREST filter.
  const center = new Date(plannedAtIso).getTime();
  const windowStart = new Date(center - 2 * 86_400_000).toISOString();
  const windowEnd = new Date(center + 2 * 86_400_000).toISOString();

  const supabase = await createClient();
  const [{ data: items, error: itemsError }, { data: bookings, error: bookingsError }] =
    await Promise.all([
      supabase
        .from("release_programme_items")
        .select("id, title, planned_at, time_zone")
        .eq("organization_id", organizationId)
        .neq("status", "cancelled")
        .not("planned_at", "is", null)
        .gte("planned_at", windowStart)
        .lte("planned_at", windowEnd),
      supabase
        .from("bookings")
        .select("id, starts_at, square_booking_id")
        .eq("organization_id", organizationId)
        .not("starts_at", "is", null)
        .gte("starts_at", windowStart)
        .lte("starts_at", windowEnd),
    ]);

  if (itemsError) throw new Error(itemsError.message);
  if (bookingsError) throw new Error(bookingsError.message);

  const conflicts: ConflictWarning[] = [];

  for (const item of items ?? []) {
    if (!item.planned_at || item.id === excludeItemId) continue;
    if (localDateKey(item.planned_at, item.time_zone) === targetDay) {
      conflicts.push({ kind: "release_item", id: item.id, label: item.title });
    }
  }

  for (const booking of bookings ?? []) {
    if (!booking.starts_at) continue;
    // Bookings carry no time_zone of their own — compared using the
    // release item's own zone, the most meaningful frame available here.
    if (localDateKey(booking.starts_at, timeZone) === targetDay) {
      conflicts.push({
        kind: "booking",
        id: booking.id,
        label: `Studio booking (${booking.square_booking_id})`,
      });
    }
  }

  return conflicts;
}
