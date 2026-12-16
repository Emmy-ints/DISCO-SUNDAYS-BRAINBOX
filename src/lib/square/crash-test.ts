/**
 * Square's own catalog item name for the Crash Test service is passed
 * through verbatim into booking_segments.service_variation_name (see
 * supabase/migrations/20261221090000_square_sync.sql — there is no
 * DISCO-owned service taxonomy to match against instead). Matched
 * loosely (case-insensitive substring), not an exact string: the exact
 * Square catalog item name hasn't been confirmed character-for-character,
 * and catalog item names can be edited in Square's dashboard without
 * this app knowing.
 */
export function isCrashTestServiceName(name: string | null): boolean {
  return !!name && /crash test/i.test(name);
}
