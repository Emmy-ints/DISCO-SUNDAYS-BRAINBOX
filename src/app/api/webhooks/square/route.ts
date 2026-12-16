import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySquareWebhookSignature } from "@/lib/square/signature";
import { processSquareWebhookEvent, squareWebhookEnvelopeSchema } from "@/lib/square/sync";
import type { Json } from "@/lib/supabase/types";

// crypto.timingSafeEqual (used by the signature check) needs the Node.js
// runtime, not the Edge runtime.
export const runtime = "nodejs";

/**
 * Square webhook receiver (decision #26 in docs/DECISIONS_NEEDED.md).
 * See docs/SQUARE_INTEGRATION.md for the full design, required
 * environment variables, and known gaps (no catalog/orders modeling, no
 * location sync, no pre-webhook backfill).
 *
 * Square guarantees at-least-once delivery, never exactly-once, and
 * retries on anything but a 2xx response — every step here is written to
 * tolerate redelivery (the square_event_id unique constraint plus the
 * upserts in src/lib/square/sync.ts).
 */
export async function POST(request: Request) {
  const rawBody = await request.text();

  const signatureKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
  const notificationUrl = process.env.SQUARE_WEBHOOK_NOTIFICATION_URL;

  // Fail closed: without both configured we cannot verify the request
  // actually came from Square, so we refuse it rather than trust it.
  if (!signatureKey || !notificationUrl) {
    console.error(
      "square webhook received but SQUARE_WEBHOOK_SIGNATURE_KEY/SQUARE_WEBHOOK_NOTIFICATION_URL is not configured",
    );
    return NextResponse.json({ error: "webhook receiver not configured" }, { status: 503 });
  }

  const signatureValid = verifySquareWebhookSignature({
    signatureKey,
    notificationUrl,
    rawBody,
    signatureHeader: request.headers.get("x-square-hmacsha256-signature"),
  });

  if (!signatureValid) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const envelope = squareWebhookEnvelopeSchema.safeParse(payload);
  if (!envelope.success) {
    return NextResponse.json({ error: "unrecognized payload shape" }, { status: 400 });
  }

  const supabase = createAdminClient();

  // Today there is exactly one organization and one Square merchant (see
  // the migration's header comment) — this env var is how that mapping
  // is configured, deliberately not hardcoded in the schema or this code.
  const organizationId = process.env.DISCO_SQUARE_ORGANIZATION_ID ?? null;

  const { data: inserted, error: insertError } = await supabase
    .from("square_webhook_events")
    .insert({
      square_event_id: envelope.data.event_id,
      organization_id: organizationId,
      merchant_id: envelope.data.merchant_id,
      event_type: envelope.data.type,
      // Already confirmed to be the object squareWebhookEnvelopeSchema
      // parsed from real JSON text, so it's necessarily JSON-safe —
      // `unknown` here is only because JSON.parse's return type is too
      // loose to say that.
      payload: payload as NonNullable<Json>,
    })
    .select("id")
    .single();

  if (insertError) {
    // 23505 = unique_violation on square_event_id: Square already
    // redelivered this event and we already stored (or are processing)
    // it — acknowledge success so Square stops retrying.
    if (insertError.code === "23505") {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    console.error("failed to log square webhook event", insertError);
    return NextResponse.json({ error: "failed to store event" }, { status: 500 });
  }

  if (!organizationId) {
    await supabase
      .from("square_webhook_events")
      .update({ processing_error: "DISCO_SQUARE_ORGANIZATION_ID is not configured" })
      .eq("id", inserted.id);
    // Still 2xx: the raw event is stored for later reprocessing once the
    // org mapping is configured — retrying now wouldn't fix a missing
    // env var, so there's no reason to make Square keep resending it.
    return NextResponse.json({ ok: true, stored_unprocessed: true });
  }

  try {
    await processSquareWebhookEvent(supabase, organizationId, envelope.data);
    await supabase
      .from("square_webhook_events")
      .update({ processed_at: new Date().toISOString() })
      .eq("id", inserted.id);
  } catch (error) {
    await supabase
      .from("square_webhook_events")
      .update({ processing_error: error instanceof Error ? error.message : String(error) })
      .eq("id", inserted.id);
    console.error("failed to process square webhook event", error);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
