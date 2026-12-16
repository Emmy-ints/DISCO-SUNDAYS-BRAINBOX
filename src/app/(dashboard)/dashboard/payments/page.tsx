import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadPayments } from "@/lib/permissions/roles";
import { formatMoney } from "@/lib/square/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Decision #13/#26 (docs/DECISIONS_NEEDED.md): Square remains the real
 * payment processor — this is a read-only operational view over the
 * synced data, parallel to /dashboard/bookings, not a payments UI of its
 * own. Gated by `canReadPayments` (owner/org_admin/finance), matching
 * `payments_select` RLS exactly, same as the membership entitlement
 * dashboard.
 */
export default async function PaymentsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  if (!canReadPayments(active.role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-sm text-muted-foreground">
          Your role in {active.organization.name} doesn&apos;t have access to payments.
        </p>
      </div>
    );
  }

  const supabase = await createClient();

  const { data: payments, error: paymentsError } = await supabase
    .from("payments")
    .select("id, contact_id, status, amount_cents, currency, created_at")
    .eq("organization_id", active.organization_id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (paymentsError) throw new Error(paymentsError.message);

  const contactIds = [
    ...new Set((payments ?? []).map((payment) => payment.contact_id).filter((id): id is string => !!id)),
  ];
  const { data: contacts, error: contactsError } = contactIds.length
    ? await supabase.from("contacts").select("id, display_name").in("id", contactIds)
    : { data: [] as { id: string; display_name: string }[], error: null };
  if (contactsError) throw new Error(contactsError.message);
  const contactById = new Map((contacts ?? []).map((contact) => [contact.id, contact]));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Synced from Square</CardTitle>
          <p className="text-xs text-muted-foreground">
            The most recent 200 payments synced from Square, newest first. This is a read-only
            mirror — payments are taken and refunded in Square, not here.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {payments && payments.length > 0 ? (
            <ul className="divide-y">
              {payments.map((payment) => {
                const contact = payment.contact_id ? contactById.get(payment.contact_id) : null;
                return (
                  <li key={payment.id} className="flex items-center justify-between px-6 py-3 text-sm">
                    <span className="flex flex-col">
                      <span>{new Date(payment.created_at).toLocaleString()}</span>
                      <span className="text-xs text-muted-foreground">
                        {contact ? (
                          <Link href={`/dashboard/contacts/${contact.id}`} className="hover:underline">
                            {contact.display_name}
                          </Link>
                        ) : (
                          "Unknown contact"
                        )}
                      </span>
                    </span>
                    <span className="flex flex-col items-end">
                      <span className="font-medium">
                        {formatMoney(payment.amount_cents, payment.currency)}
                      </span>
                      <span className="text-xs text-muted-foreground">{payment.status}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-muted-foreground">
              No payments synced from Square yet.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
