import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canDeleteContacts, canReadWriteContacts } from "@/lib/permissions/roles";
import {
  addContactMethodAction,
  clearMixMasterDeliveredAction,
  deleteContactAction,
  deleteContactMethodAction,
  markMixMasterDeliveredAction,
  updateContactAction,
} from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { CommentThread } from "@/components/comment-thread";
import { isCrashTestServiceName } from "@/lib/square/crash-test";
import { classifyMixMasterServiceName, type MixMasterServiceType } from "@/lib/square/mix-master";
import { canMarkMixMasterDelivered } from "@/lib/permissions/mix-master";

export default async function ContactDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteContacts(active.role)) redirect("/dashboard/contacts");

  const supabase = await createClient();
  const [
    { data: contact, error: contactError },
    { data: methods, error: methodsError },
    { data: contactBookings, error: bookingsError },
  ] = await Promise.all([
    supabase
      .from("contacts")
      .select("*")
      .eq("id", id)
      .eq("organization_id", active.organization_id)
      .maybeSingle(),
    supabase
      .from("contact_methods")
      .select("*")
      .eq("contact_id", id)
      .order("created_at"),
    supabase
      .from("bookings")
      .select(
        "id, status, starts_at, booking_segments(service_variation_name), mix_master_qc(delivered_at, delivered_by, notes)",
      )
      .eq("contact_id", id)
      .eq("organization_id", active.organization_id)
      .order("starts_at", { ascending: false }),
  ]);

  if (contactError) throw new Error(contactError.message);
  if (methodsError) throw new Error(methodsError.message);
  if (bookingsError) throw new Error(bookingsError.message);
  if (!contact) notFound();

  // Decision #4 (docs/DECISIONS_NEEDED.md): Crash Test is meant to be
  // booked once per artist, ever. Square is the actual booking system
  // (decision #13) and isn't gated by this app, so this is a read-only
  // history for staff to apply the rule themselves, not an enforced limit.
  const crashTestBookings = (contactBookings ?? []).filter((booking) =>
    booking.booking_segments.some((segment) => isCrashTestServiceName(segment.service_variation_name)),
  );

  // Decision #7 (docs/DECISIONS_NEEDED.md): Mixing ($75/1hr) and Mastering
  // ($50/2hr) are two separate services. Revision limits remain "not
  // decided yet" (owner, 2026-12-17) and are deliberately not modeled.
  // Final delivered/complete sign-off is owner/org_admin/division_manager
  // only (owner-confirmed), enforced by mix_master_qc's RLS, not just
  // this page hiding the form.
  const mixMasterSessions: {
    bookingId: string;
    type: MixMasterServiceType;
    startsAt: string | null;
    status: string;
    deliveredAt: string | null;
    notes: string | null;
  }[] = [];
  for (const booking of contactBookings ?? []) {
    for (const segment of booking.booking_segments) {
      const type = classifyMixMasterServiceName(segment.service_variation_name);
      if (type) {
        mixMasterSessions.push({
          bookingId: booking.id,
          type,
          startsAt: booking.starts_at,
          status: booking.status,
          deliveredAt: booking.mix_master_qc?.delivered_at ?? null,
          notes: booking.mix_master_qc?.notes ?? null,
        });
      }
    }
  }

  const canDelete = canDeleteContacts(active.role);
  const canSignOffMixMaster = canMarkMixMasterDelivered(active.role);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{contact.display_name}</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateContactAction} className="flex flex-col gap-4">
            <input type="hidden" name="contact_id" value={contact.id} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="display_name">Name</Label>
              <Input id="display_name" name="display_name" defaultValue={contact.display_name} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company">Company</Label>
              <Input id="company" name="company" defaultValue={contact.company ?? ""} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="source">Source</Label>
              <Input id="source" name="source" defaultValue={contact.source ?? ""} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" name="notes" rows={4} defaultValue={contact.notes ?? ""} />
            </div>
            <Button type="submit">Save changes</Button>
          </form>
        </CardContent>
        {canDelete && (
          <CardFooter className="justify-end border-t pt-4">
            <form action={deleteContactAction}>
              <input type="hidden" name="contact_id" value={contact.id} />
              <Button type="submit" variant="destructive" size="sm">
                Delete contact
              </Button>
            </form>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Contact methods</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {methods && methods.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {methods.map((method) => (
                <li
                  key={method.id}
                  className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                >
                  <span>
                    <span className="text-muted-foreground">{method.method_type}:</span>{" "}
                    {method.value}
                    {method.is_primary && (
                      <span className="ml-2 text-xs text-muted-foreground">(primary)</span>
                    )}
                  </span>
                  {canDelete && (
                    <form action={deleteContactMethodAction}>
                      <input type="hidden" name="contact_id" value={contact.id} />
                      <input type="hidden" name="method_id" value={method.id} />
                      <Button type="submit" variant="ghost" size="sm">
                        Remove
                      </Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No contact methods yet.</p>
          )}

          <form action={addContactMethodAction} className="flex flex-col gap-3 border-t pt-4">
            <input type="hidden" name="contact_id" value={contact.id} />
            <div className="flex gap-3">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="method_type">Type</Label>
                <Select id="method_type" name="method_type" defaultValue="email">
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                  <option value="other">Other</option>
                </Select>
              </div>
              <div className="flex flex-[2] flex-col gap-1.5">
                <Label htmlFor="value">Value</Label>
                <Input id="value" name="value" required />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" name="is_primary" className="h-4 w-4 rounded border-input" />
              Primary
            </label>
            <Button type="submit" variant="secondary">
              Add contact method
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Crash Test history</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {crashTestBookings.length > 0 ? (
            <>
              <ul className="flex flex-col gap-2">
                {crashTestBookings.map((booking) => (
                  <li
                    key={booking.id}
                    className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                  >
                    <span>
                      {booking.starts_at
                        ? new Date(booking.starts_at).toLocaleDateString()
                        : "Date unknown"}
                    </span>
                    <span className="text-xs text-muted-foreground">{booking.status}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Crash Test is meant to be booked once per artist, ever (synced from Square — this
                app does not take or block bookings itself).
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              No Crash Test booking synced from Square for this contact yet.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Mix/Master sessions</CardTitle>
          <p className="text-xs text-muted-foreground">
            Revision limits are not yet decided (decision #7) — not tracked here. Marking a
            session delivered is the QC sign-off; only owner/org_admin/division_manager can do
            it.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {mixMasterSessions.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {mixMasterSessions.map((session, index) => (
                <li
                  key={`${session.bookingId}-${index}`}
                  className="flex flex-col gap-2 rounded-md border px-3 py-2 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span>
                      <span className="capitalize">{session.type}</span>
                      {" — "}
                      {session.startsAt
                        ? new Date(session.startsAt).toLocaleDateString()
                        : "Date unknown"}
                    </span>
                    <span className="text-xs text-muted-foreground">{session.status}</span>
                  </div>
                  {session.deliveredAt ? (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">
                        Delivered {new Date(session.deliveredAt).toLocaleString()}
                        {session.notes ? ` — ${session.notes}` : ""}
                      </span>
                      {canSignOffMixMaster && (
                        <form action={clearMixMasterDeliveredAction}>
                          <input type="hidden" name="contact_id" value={contact.id} />
                          <input type="hidden" name="booking_id" value={session.bookingId} />
                          <Button type="submit" variant="ghost" size="sm">
                            Undo
                          </Button>
                        </form>
                      )}
                    </div>
                  ) : canSignOffMixMaster ? (
                    <form
                      action={markMixMasterDeliveredAction}
                      className="flex items-center gap-2"
                    >
                      <input type="hidden" name="contact_id" value={contact.id} />
                      <input type="hidden" name="booking_id" value={session.bookingId} />
                      <Input
                        name="notes"
                        placeholder="Optional note"
                        className="h-8 text-xs"
                      />
                      <Button type="submit" size="sm">
                        Mark delivered
                      </Button>
                    </form>
                  ) : (
                    <span className="text-xs text-muted-foreground">Not yet delivered</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No Mixing or Mastering session synced from Square for this contact yet.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Comments</CardTitle>
        </CardHeader>
        <CardContent>
          <CommentThread
            parent={{ contact_id: contact.id }}
            redirectPath={`/dashboard/contacts/${contact.id}`}
            currentUserId={context.user.id}
            currentUserRole={active.role}
          />
        </CardContent>
      </Card>
    </div>
  );
}
