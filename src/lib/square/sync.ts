import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

type AdminClient = SupabaseClient<Database>;

/**
 * Square's webhook envelope. We only type the fields this app reads —
 * the full Square payload has far more (see `raw`/`payload` columns in
 * supabase/migrations/20261221090000_square_sync.sql, which keep the
 * untouched object for anything not modeled here).
 */
export const squareWebhookEnvelopeSchema = z.object({
  merchant_id: z.string(),
  type: z.string(),
  event_id: z.string(),
  data: z.object({
    type: z.string(),
    id: z.string(),
    object: z.record(z.string(), z.unknown()),
  }),
});

export type SquareWebhookEnvelope = z.infer<typeof squareWebhookEnvelopeSchema>;

const squareMoneySchema = z.object({
  amount: z.number(),
  currency: z.string(),
});

const squareCustomerSchema = z.object({
  id: z.string(),
  given_name: z.string().optional(),
  family_name: z.string().optional(),
  company_name: z.string().optional(),
  email_address: z.string().optional(),
});

const squareAppointmentSegmentSchema = z.object({
  service_variation_id: z.string().optional(),
  team_member_id: z.string().optional(),
  duration_minutes: z.number().optional(),
});

const squareBookingSchema = z.object({
  id: z.string(),
  status: z.string(),
  location_id: z.string().optional(),
  customer_id: z.string().optional(),
  start_at: z.string().optional(),
  appointment_segments: z.array(squareAppointmentSegmentSchema).optional(),
});

const squarePaymentSchema = z.object({
  id: z.string(),
  status: z.string(),
  order_id: z.string().optional(),
  customer_id: z.string().optional(),
  location_id: z.string().optional(),
  amount_money: squareMoneySchema,
});

/** Exported for unit testing — no DB access, just field mapping. */
export function deriveSquareCustomerDisplayName(
  customer: z.infer<typeof squareCustomerSchema>,
): string {
  const personName = [customer.given_name, customer.family_name].filter(Boolean).join(" ").trim();
  return personName || customer.company_name || customer.email_address || customer.id;
}

async function findContactIdBySquareCustomerId(
  supabase: AdminClient,
  organizationId: string,
  squareCustomerId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("contacts")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("square_customer_id", squareCustomerId)
    .maybeSingle();
  return data?.id ?? null;
}

/**
 * Upserts the contact a Square customer maps to. Runs on the service-role
 * admin client, which bypasses RLS entirely (same as every other admin-
 * client use in this app — see src/lib/supabase/admin.ts) — contacts
 * created this way are system-created (`created_by` stays null, same as
 * any other contact created without a signed-in actor).
 */
export async function syncSquareCustomer(
  supabase: AdminClient,
  organizationId: string,
  rawCustomer: unknown,
): Promise<void> {
  const customer = squareCustomerSchema.parse(rawCustomer);
  const displayName = deriveSquareCustomerDisplayName(customer);

  const existingId = await findContactIdBySquareCustomerId(supabase, organizationId, customer.id);

  if (existingId) {
    const { error } = await supabase
      .from("contacts")
      .update({ display_name: displayName })
      .eq("id", existingId);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from("contacts").insert({
    organization_id: organizationId,
    display_name: displayName,
    source: "square_sync",
    square_customer_id: customer.id,
  });
  if (error) throw error;
}

/**
 * Upserts a booking and replaces its segments wholesale. Segments have no
 * independent lifecycle outside their booking (see the migration's header
 * comment), so delete-then-reinsert on every sync is simple and always
 * correct — no diffing needed.
 */
export async function syncSquareBooking(
  supabase: AdminClient,
  organizationId: string,
  rawBooking: unknown,
): Promise<void> {
  const booking = squareBookingSchema.parse(rawBooking);

  const contactId = booking.customer_id
    ? await findContactIdBySquareCustomerId(supabase, organizationId, booking.customer_id)
    : null;

  const { data: upserted, error } = await supabase
    .from("bookings")
    .upsert(
      {
        organization_id: organizationId,
        square_booking_id: booking.id,
        square_location_id: booking.location_id ?? null,
        contact_id: contactId,
        status: booking.status,
        starts_at: booking.start_at ?? null,
        raw: booking,
        synced_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,square_booking_id" },
    )
    .select("id")
    .single();
  if (error) throw error;

  const { error: deleteError } = await supabase
    .from("booking_segments")
    .delete()
    .eq("booking_id", upserted.id);
  if (deleteError) throw deleteError;

  const segments = booking.appointment_segments ?? [];
  if (segments.length === 0) return;

  const { error: insertError } = await supabase.from("booking_segments").insert(
    segments.map((segment) => ({
      booking_id: upserted.id,
      // Overwritten by the booking_segments_set_org trigger regardless
      // of what's passed here (same as contact_methods elsewhere in this
      // app) — supplied only to satisfy the generated Insert type, which
      // can't know a trigger fills this column in.
      organization_id: organizationId,
      square_service_variation_id: segment.service_variation_id ?? null,
      square_team_member_id: segment.team_member_id ?? null,
      duration_minutes: segment.duration_minutes ?? null,
      raw: segment,
    })),
  );
  if (insertError) throw insertError;
}

/**
 * Upserts a payment. `square_booking_id` is deliberately left unset:
 * Square's Payment object does not reliably carry a booking reference
 * (only `order_id`), and this schema has no `orders` table to join
 * through yet — see the migration's comment on `payments.square_booking_id`
 * being a soft reference for whenever that join is built.
 */
export async function syncSquarePayment(
  supabase: AdminClient,
  organizationId: string,
  rawPayment: unknown,
): Promise<void> {
  const payment = squarePaymentSchema.parse(rawPayment);

  const contactId = payment.customer_id
    ? await findContactIdBySquareCustomerId(supabase, organizationId, payment.customer_id)
    : null;

  const { error } = await supabase.from("payments").upsert(
    {
      organization_id: organizationId,
      square_payment_id: payment.id,
      square_order_id: payment.order_id ?? null,
      square_location_id: payment.location_id ?? null,
      contact_id: contactId,
      status: payment.status,
      amount_cents: payment.amount_money.amount,
      currency: payment.amount_money.currency,
      raw: payment,
      synced_at: new Date().toISOString(),
    },
    { onConflict: "organization_id,square_payment_id" },
  );
  if (error) throw error;
}

/**
 * Dispatches a validated webhook envelope to the matching sync function.
 * Decision #26's first slice is customers + bookings + payments only —
 * every other event type (location, catalog, order, refund, ...) is
 * acknowledged and left unhandled; the raw event is still stored in
 * square_webhook_events by the caller either way, so nothing is lost,
 * just not modeled into its own table yet.
 */
export async function processSquareWebhookEvent(
  supabase: AdminClient,
  organizationId: string,
  envelope: SquareWebhookEnvelope,
): Promise<void> {
  switch (envelope.data.type) {
    case "customer":
      await syncSquareCustomer(supabase, organizationId, envelope.data.object.customer);
      return;
    case "booking":
      await syncSquareBooking(supabase, organizationId, envelope.data.object.booking);
      return;
    case "payment":
      await syncSquarePayment(supabase, organizationId, envelope.data.object.payment);
      return;
    default:
      return;
  }
}
