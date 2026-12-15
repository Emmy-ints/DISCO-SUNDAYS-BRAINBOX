/**
 * Turns a display name into a URL-safe, (practically) unique slug. The
 * random suffix is a cheap collision-avoidance measure for Phase 1's
 * single global `organizations.slug` uniqueness constraint — revisit if
 * organizations ever need a human-predictable slug.
 */
export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "org"}-${Math.random().toString(36).slice(2, 8)}`;
}
