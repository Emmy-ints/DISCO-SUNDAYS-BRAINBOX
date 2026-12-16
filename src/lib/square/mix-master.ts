/**
 * Decision #7 (docs/DECISIONS_NEEDED.md): Mixing ($75/1hr) and Mastering
 * ($50/2hr) are two separate, separately bookable services, not one
 * combined "mix/master" service. Matched loosely (case-insensitive
 * substring) against `booking_segments.service_variation_name`, same
 * reasoning as `src/lib/square/crash-test.ts`: that column is passthrough
 * text from Square's own catalog (see the Square sync schema's header
 * comment), and the exact catalog item names aren't confirmed
 * character-for-character.
 */
export type MixMasterServiceType = "mixing" | "mastering";

export function classifyMixMasterServiceName(
  name: string | null,
): MixMasterServiceType | null {
  if (!name) return null;
  if (/mixing/i.test(name)) return "mixing";
  if (/mastering/i.test(name)) return "mastering";
  return null;
}
