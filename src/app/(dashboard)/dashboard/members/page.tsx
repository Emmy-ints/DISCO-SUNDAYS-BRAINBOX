import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadPayments } from "@/lib/permissions/roles";
import {
  getCreatorMembershipStatus,
  getMembershipStatus,
  MEMBERSHIP_ACTIVE_WINDOW_DAYS,
  MEMBERSHIP_DAILY_CAP_MINUTES,
  type MembershipPayment,
} from "@/lib/square/membership";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Decision #30 (docs/DECISIONS_NEEDED.md): Unlimited Membership has no
 * subscription record of its own in the Square sync (decision #26) — this
 * page infers who's currently an active member from their payment history,
 * and shows today's booked minutes against the 4hr/day cap (decision #3).
 * Both are read-only derived views over the existing synced data, not a
 * membership record this app owns or enforces — same spirit as the Crash
 * Test history card on the contact page.
 */
export default async function MembersPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  if (!canReadPayments(active.role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-sm text-muted-foreground">
          Your role in {active.organization.name} doesn&apos;t have access to membership/payment
          data.
        </p>
      </div>
    );
  }

  const supabase = await createClient();

  const { data: payments, error: paymentsError } = await supabase
    .from("payments")
    .select("contact_id, amount_cents, currency, status, created_at")
    .eq("organization_id", active.organization_id)
    .not("contact_id", "is", null);
  if (paymentsError) throw new Error(paymentsError.message);

  const paymentsByContact = new Map<string, MembershipPayment[]>();
  for (const payment of payments ?? []) {
    const contactId = payment.contact_id;
    if (!contactId) continue;
    const list = paymentsByContact.get(contactId) ?? [];
    list.push(payment);
    paymentsByContact.set(contactId, list);
  }

  const activeMemberIds: { contactId: string; lastPaymentDate: string | null }[] = [];
  const activeCreatorMemberIds: { contactId: string; lastPaymentDate: string | null }[] = [];
  for (const [contactId, contactPayments] of paymentsByContact) {
    const status = getMembershipStatus(contactPayments);
    if (status.active) {
      activeMemberIds.push({ contactId, lastPaymentDate: status.lastPaymentDate });
    }
    const creatorStatus = getCreatorMembershipStatus(contactPayments);
    if (creatorStatus.active) {
      activeCreatorMemberIds.push({ contactId, lastPaymentDate: creatorStatus.lastPaymentDate });
    }
  }

  const contactIds = activeMemberIds.map((member) => member.contactId);
  const creatorContactIds = activeCreatorMemberIds.map((member) => member.contactId);
  const allMemberContactIds = Array.from(new Set([...contactIds, ...creatorContactIds]));

  const { data: contacts, error: contactsError } = allMemberContactIds.length
    ? await supabase.from("contacts").select("id, display_name").in("id", allMemberContactIds)
    : { data: [] as { id: string; display_name: string }[], error: null };
  if (contactsError) throw new Error(contactsError.message);
  const contactById = new Map((contacts ?? []).map((contact) => [contact.id, contact]));

  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

  const { data: todaysBookings, error: bookingsError } = contactIds.length
    ? await supabase
        .from("bookings")
        .select("contact_id, booking_segments(duration_minutes)")
        .eq("organization_id", active.organization_id)
        .in("contact_id", contactIds)
        .gte("starts_at", startOfToday.toISOString())
        .lt("starts_at", startOfTomorrow.toISOString())
    : { data: [] as { contact_id: string | null; booking_segments: { duration_minutes: number | null }[] }[], error: null };
  if (bookingsError) throw new Error(bookingsError.message);

  const usageMinutesByContact = new Map<string, number>();
  for (const booking of todaysBookings ?? []) {
    if (!booking.contact_id) continue;
    const minutes = booking.booking_segments.reduce(
      (sum, segment) => sum + (segment.duration_minutes ?? 0),
      0,
    );
    usageMinutesByContact.set(
      booking.contact_id,
      (usageMinutesByContact.get(booking.contact_id) ?? 0) + minutes,
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Unlimited Members</CardTitle>
          <p className="text-xs text-muted-foreground">
            Inferred from a $200 USD payment within the last {MEMBERSHIP_ACTIVE_WINDOW_DAYS} days
            (decision #30) — Square has no subscription record synced yet, so this isn&apos;t an
            official membership list, just a read-only signal from payment history.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {activeMemberIds.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {activeMemberIds.map(({ contactId, lastPaymentDate }) => {
                const contact = contactById.get(contactId);
                const usageMinutes = usageMinutesByContact.get(contactId) ?? 0;
                const overCap = usageMinutes > MEMBERSHIP_DAILY_CAP_MINUTES;
                return (
                  <li
                    key={contactId}
                    className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                  >
                    <Link href={`/dashboard/contacts/${contactId}`} className="font-medium hover:underline">
                      {contact?.display_name ?? "Unknown contact"}
                    </Link>
                    <span className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span>
                        Last payment:{" "}
                        {lastPaymentDate ? new Date(lastPaymentDate).toLocaleDateString() : "—"}
                      </span>
                      <span className={overCap ? "font-medium text-destructive" : undefined}>
                        Today: {usageMinutes} / {MEMBERSHIP_DAILY_CAP_MINUTES} min
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No active Unlimited Members detected from synced payment history.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Creator Members</CardTitle>
          <p className="text-xs text-muted-foreground">
            Creator Membership / Personal Audio Engineer Plan, $250/month (decision #3, owner-
            confirmed 2026-12-17 — the site&apos;s $200 listing for this tier is stale). Inferred
            from a $250 USD payment within the last {MEMBERSHIP_ACTIVE_WINDOW_DAYS} days, same
            approach as Unlimited Membership above. No daily usage cap is confirmed for this tier
            beyond its price, so none is shown here.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {activeCreatorMemberIds.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {activeCreatorMemberIds.map(({ contactId, lastPaymentDate }) => {
                const contact = contactById.get(contactId);
                return (
                  <li
                    key={contactId}
                    className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                  >
                    <Link href={`/dashboard/contacts/${contactId}`} className="font-medium hover:underline">
                      {contact?.display_name ?? "Unknown contact"}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      Last payment:{" "}
                      {lastPaymentDate ? new Date(lastPaymentDate).toLocaleDateString() : "—"}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No active Creator Members detected from synced payment history.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
