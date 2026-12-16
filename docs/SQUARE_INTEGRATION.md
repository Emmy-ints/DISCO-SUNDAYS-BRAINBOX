# Square integration

Tracks decision #26 in `docs/DECISIONS_NEEDED.md`. Square is the
business's real, live booking/payment system and stays the system of
record for bookings and payments (decision #13) — DISCO OS mirrors a
subset of it for CRM tracking and reporting, not as a replacement
checkout flow.

## What's built

- **Schema**: `supabase/migrations/20261221090000_square_sync.sql` —
  `contacts.square_customer_id`, `square_locations`, `bookings`,
  `booking_segments`, `payments`, `square_webhook_events`. Read-only
  from the API for every in-app role, including `owner` — see
  `docs/PERMISSION_MATRIX.md` "Square sync". Only a service-role client
  can write these tables, which is what the webhook receiver uses.
- **Webhook receiver**: `src/app/api/webhooks/square/route.ts`,
  `src/lib/square/signature.ts`, `src/lib/square/sync.ts`. Handles
  `customer.*`, `booking.*`, and `payment.*` event types; any other
  type (location, catalog, order, refund, etc.) is stored as a raw
  event but not modeled into its own table yet.

Both are live-RLS/live-end-to-end verified against the dev Supabase
project — see `docs/TESTING.md`.

## Signature verification

Square's Webhooks Notifications v2 scheme: the sender computes
`base64(HMAC-SHA256(signature_key, notification_url + raw_body))` and
sends it in the `x-square-hmacsha256-signature` header. Verification
in `src/lib/square/signature.ts` runs against the **raw, unparsed**
request body text — re-serializing parsed JSON would not reproduce
Square's exact bytes — and `notification_url` must exactly match the
URL configured for the webhook subscription in Square's Developer
Dashboard. Comparison uses `crypto.timingSafeEqual`, which is why the
route handler sets `export const runtime = "nodejs"` (Edge doesn't have
it).

## Required environment variables

Three env vars, none of them pasted in chat — the owner sets these
directly wherever the app runs (locally in `.env.local` for dev/testing,
and separately in Vercel's project settings for production — this
session's connected Square credential is only usable from this cloud
session's own proxy, so it does not carry over to a deployed app):

- `SQUARE_WEBHOOK_SIGNATURE_KEY` — the signing key Square shows for the
  webhook subscription, from Square's Developer Dashboard.
- `SQUARE_WEBHOOK_NOTIFICATION_URL` — the exact URL the webhook
  subscription is configured to call (e.g.
  `https://<deployed-domain>/api/webhooks/square`). Must match
  character-for-character what's configured in Square's dashboard, since
  it's part of the signed string.
- `DISCO_SQUARE_ORGANIZATION_ID` — which DISCO OS organization an
  incoming Square event belongs to. Not a secret, but not guessable
  either — it's the application's single-org/single-merchant mapping
  decision (today there is exactly one org and one Square merchant; see
  the migration's header comment), not a schema-level assumption. If
  unset, the receiver still stores the raw event (with
  `organization_id: null` and a `processing_error`) rather than drop
  it — a human can resolve and reprocess it later, and Square retrying
  wouldn't fix a missing env var anyway.

If `SQUARE_WEBHOOK_SIGNATURE_KEY` or `SQUARE_WEBHOOK_NOTIFICATION_URL`
is missing, the receiver returns `503` and refuses to process anything
— fail closed, never a silent bypass of signature verification.

### Current Vercel wiring status (2026-12-16)

`NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` are wired —
`production` points at `disco-os-production`, `preview`/`development`
at the dev project. `SUPABASE_SERVICE_ROLE_KEY` has been added by the
owner for `production` and the project redeployed — `src/lib/supabase/admin.ts`
can now authenticate in production, so the webhook route and MFA
recovery are both actually functional there. None of the three
Square-specific vars below are set yet in Vercel for any target, and
none of them can be set from this session:

- `SUPABASE_SERVICE_ROLE_KEY` is still unset for `preview`/`development`
  specifically — those targets point at the *dev* Supabase project, a
  different project with its own, different service-role key (the
  production key that's now set won't authenticate against it). Until
  the dev project's key is added for those targets, the webhook route
  will throw there (production is unaffected).
- `DISCO_SQUARE_ORGANIZATION_ID` can't be set correctly yet regardless
  of secrecy: the production project still has zero rows in
  `organizations` (the dev project only has throwaway test orgs from
  earlier E2E runs). The owner needs to sign up and create the real
  organization first.
- `SQUARE_WEBHOOK_SIGNATURE_KEY`/`SQUARE_WEBHOOK_NOTIFICATION_URL` need
  a real webhook subscription configured in Square's Developer
  Dashboard, which itself needs a public production URL — there is no
  live production deployment of this Vercel project yet.

## Idempotency

Square guarantees at-least-once delivery — the same event can be
redelivered. `square_webhook_events.square_event_id` has a unique
constraint; a duplicate insert (`23505`) is treated as "already
processed" and the handler returns `{ok:true, duplicate:true}` without
reprocessing.

## Sync logic

- **`customer`**: upserts a `contacts` row keyed on
  `square_customer_id` (partial unique index, scoped per org). Inserted
  contacts get `source: "square_sync"`; `created_by` stays null
  (system-created, no signed-in actor).
- **`booking`**: resolves `contact_id` via the customer lookup
  (nullable if the customer hasn't synced yet), upserts `bookings` on
  `(organization_id, square_booking_id)`, then **deletes and
  reinserts** all of that booking's `booking_segments` from the current
  payload — segments have no independent lifecycle outside their
  parent booking, so this isn't diffed.
- **`payment`**: resolves `contact_id` the same way, upserts `payments`
  on `(organization_id, square_payment_id)`. `square_booking_id` is
  deliberately left unset — Square's Payment object only carries
  `order_id`, not a booking id, and there's no `orders` table to join
  through yet.

## Known gaps (not guessed, not built)

- No backfill of pre-existing Square history — only events that arrive
  after the webhook subscription is configured will sync.
- No services/catalog taxonomy — `booking_segments.service_variation_name`
  is passthrough text from Square, not mapped to a DISCO service record.
- `bookings.division_id` is left null — no automatic resolution from a
  Square location/service to a DISCO division yet.
- `payments.square_booking_id` is left null — see "Sync logic" above.
- The actual webhook subscription has not yet been configured in
  Square's Developer Dashboard (needs a public URL, which needs a
  production deployment).
- How the deployed app authenticates **outbound** Square API calls
  (separate from this inbound webhook receiver) is undecided.
- Shopify and social media integrations (decision #26's later scope)
  are not started.
