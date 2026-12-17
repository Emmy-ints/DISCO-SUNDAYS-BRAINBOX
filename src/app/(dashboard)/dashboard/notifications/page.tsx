import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import {
  deleteNotificationAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/lib/notifications/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** entity_type/entity_id -> the page that notification is about, or null if it can't be linked. */
function buildEntityLink(
  entityType: string,
  entityId: string,
  taskProjectIds: Map<string, string>,
  bookingContactIds: Map<string, string>,
): string | null {
  switch (entityType) {
    case "contact":
      return `/dashboard/contacts/${entityId}`;
    case "project":
      return `/dashboard/projects/${entityId}`;
    case "task": {
      const projectId = taskProjectIds.get(entityId);
      return projectId ? `/dashboard/projects/${projectId}/tasks/${entityId}` : null;
    }
    case "booking": {
      // There's no standalone booking detail page — this notification
      // (see 20261224090000_crash_test_duplicate_detection.sql) is about
      // a contact's Crash Test history, which lives on the contact page.
      const contactId = bookingContactIds.get(entityId);
      return contactId ? `/dashboard/contacts/${contactId}` : null;
    }
    default:
      return null;
  }
}

export default async function NotificationsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  const supabase = await createClient();
  // RLS already scopes this to the caller's own notifications
  // (recipient_id = auth.uid()); the organization_id filter is purely so
  // switching the active org doesn't mix notifications across orgs in
  // the UI.
  const { data: notifications, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("organization_id", active.organization_id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw new Error(error.message);

  const taskIds = [
    ...new Set((notifications ?? []).filter((n) => n.entity_type === "task").map((n) => n.entity_id)),
  ];
  const { data: tasks } = taskIds.length
    ? await supabase.from("tasks").select("id, project_id").in("id", taskIds)
    : { data: [] as { id: string; project_id: string }[] };
  const taskProjectIds = new Map((tasks ?? []).map((task) => [task.id, task.project_id]));

  const bookingIds = [
    ...new Set((notifications ?? []).filter((n) => n.entity_type === "booking").map((n) => n.entity_id)),
  ];
  const { data: bookings } = bookingIds.length
    ? await supabase.from("bookings").select("id, contact_id").in("id", bookingIds)
    : { data: [] as { id: string; contact_id: string | null }[] };
  const bookingContactIds = new Map(
    (bookings ?? []).filter((b) => b.contact_id).map((b) => [b.id, b.contact_id as string]),
  );

  const unreadCount = (notifications ?? []).filter((n) => !n.read_at).length;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Notifications</CardTitle>
          {unreadCount > 0 && (
            <form action={markAllNotificationsReadAction}>
              <Button type="submit" size="sm" variant="secondary">
                Mark all read
              </Button>
            </form>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {notifications && notifications.length > 0 ? (
            <ul className="divide-y">
              {notifications.map((notification) => {
                const link = buildEntityLink(
                  notification.entity_type,
                  notification.entity_id,
                  taskProjectIds,
                  bookingContactIds,
                );
                const isUnread = !notification.read_at;

                return (
                  <li
                    key={notification.id}
                    className={`flex items-center justify-between gap-4 px-6 py-3 text-sm ${
                      isUnread ? "bg-accent/40 font-medium" : ""
                    }`}
                  >
                    {link ? (
                      <Link href={link} className="flex-1 hover:underline">
                        {notification.body}
                      </Link>
                    ) : (
                      <span className="flex-1">{notification.body}</span>
                    )}
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs font-normal text-muted-foreground">
                        {new Date(notification.created_at).toLocaleString()}
                      </span>
                      {isUnread && (
                        <form action={markNotificationReadAction}>
                          <input type="hidden" name="notification_id" value={notification.id} />
                          <Button type="submit" size="sm" variant="ghost">
                            Mark read
                          </Button>
                        </form>
                      )}
                      <form action={deleteNotificationAction}>
                        <input type="hidden" name="notification_id" value={notification.id} />
                        <Button type="submit" size="sm" variant="ghost">
                          Delete
                        </Button>
                      </form>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-muted-foreground">No notifications yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
