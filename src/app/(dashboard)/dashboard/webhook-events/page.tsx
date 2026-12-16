import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canManageOrg } from "@/lib/permissions/roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Decision #26 (docs/DECISIONS_NEEDED.md): `square_webhook_events` is the
 * raw Square delivery log, gated owner/org_admin only per
 * `square_webhook_events_select` RLS (docs/PERMISSION_MATRIX.md) — a
 * debugging surface, not a routine operational view like
 * /dashboard/bookings or /dashboard/payments. Gated here with
 * `canManageOrg`, the same owner/org_admin role list.
 *
 * `square_webhook_events_select` requires `organization_id is not null`,
 * so an event stored with a null organization_id (the sync couldn't
 * resolve `DISCO_SQUARE_ORGANIZATION_ID` — see decision #26) is invisible
 * here even to owner/org_admin; only direct SQL access can see those.
 * That's a pre-existing RLS gap, not something this page works around.
 */
export default async function WebhookEventsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  if (!canManageOrg(active.role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-sm text-muted-foreground">
          Your role in {active.organization.name} doesn&apos;t have access to webhook events.
        </p>
      </div>
    );
  }

  const supabase = await createClient();

  const { data: events, error: eventsError } = await supabase
    .from("square_webhook_events")
    .select("id, event_type, merchant_id, received_at, processed_at, processing_error")
    .eq("organization_id", active.organization_id)
    .order("received_at", { ascending: false })
    .limit(200);
  if (eventsError) throw new Error(eventsError.message);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Webhook events</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Square delivery log</CardTitle>
          <p className="text-xs text-muted-foreground">
            The most recent 200 Square webhook deliveries for this organization, newest first.
            This is a raw debugging log, not a business record — it does not include events whose
            organization couldn&apos;t be resolved at delivery time.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {events && events.length > 0 ? (
            <ul className="divide-y">
              {events.map((event) => (
                <li key={event.id} className="flex items-center justify-between px-6 py-3 text-sm">
                  <span className="flex flex-col">
                    <span className="font-medium">{event.event_type}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(event.received_at).toLocaleString()}
                    </span>
                  </span>
                  <span className="flex flex-col items-end text-xs">
                    {event.processing_error ? (
                      <span className="text-destructive">{event.processing_error}</span>
                    ) : event.processed_at ? (
                      <span className="text-muted-foreground">
                        Processed {new Date(event.processed_at).toLocaleString()}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Unprocessed</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-muted-foreground">
              No Square webhook events recorded for this organization yet.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
