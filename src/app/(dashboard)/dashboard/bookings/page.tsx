import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadWriteContacts } from "@/lib/permissions/roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Decision #13/#26 (docs/DECISIONS_NEEDED.md): Square remains the real
 * booking system - this is a read-only operational view over the synced
 * data (same spirit as the Crash Test history and Mix/Master session list
 * cards on the contact page), not a booking UI of its own. Gated with
 * `canReadWriteContacts` because it's the exact same role set as the
 * `bookings_select`/`square_locations_select` RLS policies
 * (owner/org_admin/division_manager/staff/finance/contractor) - a
 * coincidence of today's defaults, not a rule that the two must always
 * match; if either RLS policy or this helper's role set is later changed
 * independently, this gate should be re-checked against `bookings_select`
 * directly, not assumed to still agree.
 */
export default async function BookingsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  if (!canReadWriteContacts(active.role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-sm text-muted-foreground">
          Your role in {active.organization.name} doesn&apos;t have access to bookings.
        </p>
      </div>
    );
  }

  const supabase = await createClient();

  const { data: bookings, error: bookingsError } = await supabase
    .from("bookings")
    .select("id, status, starts_at, contact_id, square_location_id, booking_segments(service_variation_name)")
    .eq("organization_id", active.organization_id)
    .order("starts_at", { ascending: false })
    .limit(200);
  if (bookingsError) throw new Error(bookingsError.message);

  const contactIds = [
    ...new Set((bookings ?? []).map((booking) => booking.contact_id).filter((id): id is string => !!id)),
  ];
  const { data: contacts, error: contactsError } = contactIds.length
    ? await supabase.from("contacts").select("id, display_name").in("id", contactIds)
    : { data: [] as { id: string; display_name: string }[], error: null };
  if (contactsError) throw new Error(contactsError.message);
  const contactById = new Map((contacts ?? []).map((contact) => [contact.id, contact]));

  // square_locations.square_location_id is Square's own id (a soft
  // reference, same reasoning as bookings.contact_id — see the Square
  // sync migration's header comment), not a DB foreign key, so this is a
  // second query joined in application code, not a PostgREST embed.
  const { data: locations, error: locationsError } = await supabase
    .from("square_locations")
    .select("square_location_id, name")
    .eq("organization_id", active.organization_id);
  if (locationsError) throw new Error(locationsError.message);
  const locationNameById = new Map(
    (locations ?? []).map((location) => [location.square_location_id, location.name]),
  );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Bookings</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Synced from Square</CardTitle>
          <p className="text-xs text-muted-foreground">
            The most recent 200 bookings synced from Square, newest first. This is a read-only
            mirror — bookings are made and managed in Square, not here.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {bookings && bookings.length > 0 ? (
            <ul className="divide-y">
              {bookings.map((booking) => {
                const contact = booking.contact_id ? contactById.get(booking.contact_id) : null;
                const locationName = booking.square_location_id
                  ? locationNameById.get(booking.square_location_id)
                  : null;
                const services = booking.booking_segments
                  .map((segment) => segment.service_variation_name)
                  .filter((name): name is string => !!name);
                return (
                  <li key={booking.id} className="flex items-center justify-between px-6 py-3 text-sm">
                    <span className="flex flex-col">
                      <span>
                        {booking.starts_at
                          ? new Date(booking.starts_at).toLocaleString()
                          : "Date unknown"}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {contact ? (
                          <Link href={`/dashboard/contacts/${contact.id}`} className="hover:underline">
                            {contact.display_name}
                          </Link>
                        ) : (
                          "Unknown contact"
                        )}
                        {locationName ? ` · ${locationName}` : ""}
                        {services.length > 0 ? ` · ${services.join(", ")}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">{booking.status}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-muted-foreground">
              No bookings synced from Square yet.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
