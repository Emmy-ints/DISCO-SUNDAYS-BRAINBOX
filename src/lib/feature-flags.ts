/**
 * New feature flags go here as their own named export — a server-only env
 * var read directly in server components/actions (this app is RSC-first,
 * so nothing client-side needs a NEXT_PUBLIC_ variant). Default is always
 * off/unset so existing deployments are unaffected until explicitly
 * enabled per-environment (e.g. only on a branch's Vercel Preview, never
 * Production without separate authorization).
 */
export function isReleaseCalendarEnabled(): boolean {
  return process.env.FEATURE_RELEASE_PROGRAMME_CALENDAR === "true";
}
