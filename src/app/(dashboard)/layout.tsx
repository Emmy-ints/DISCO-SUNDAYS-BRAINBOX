import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { signOutAction } from "./actions";
import { Button } from "@/components/ui/button";
import { OrgSwitcher } from "@/components/org-switcher";
import { MfaReminderBanner } from "@/components/mfa/mfa-reminder-banner";
import { isReleaseCalendarEnabled } from "@/lib/feature-flags";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const context = await getUserContext();

  if (!context) {
    redirect("/sign-in");
  }

  let unreadNotifications = 0;
  if (context.activeMembership) {
    const supabase = await createClient();
    const { count } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", context.activeMembership.organization_id)
      .is("read_at", null);
    unreadNotifications = count ?? 0;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <div className="flex items-center gap-4">
          <span className="text-sm font-semibold tracking-tight">DISCO OS</span>
          <OrgSwitcher
            memberships={context.memberships}
            activeOrganizationId={context.activeMembership?.organization_id}
          />
        </div>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>{context.profile?.email ?? context.user.email}</span>
          <Link href="/dashboard/contacts" className="hover:underline">
            Contacts
          </Link>
          <Link href="/dashboard/projects" className="hover:underline">
            Projects
          </Link>
          <Link href="/dashboard/calendar" className="hover:underline">
            Calendar
          </Link>
          <Link href="/dashboard/accountability" className="hover:underline">
            Accountability
          </Link>
          {isReleaseCalendarEnabled() && (
            <Link href="/dashboard/releases" className="hover:underline">
              Releases
            </Link>
          )}
          <Link href="/dashboard/bookings" className="hover:underline">
            Bookings
          </Link>
          <Link href="/dashboard/payments" className="hover:underline">
            Payments
          </Link>
          <Link href="/dashboard/activity" className="hover:underline">
            Activity
          </Link>
          <Link href="/dashboard/members" className="hover:underline">
            Members
          </Link>
          <Link href="/dashboard/team" className="hover:underline">
            Team
          </Link>
          <Link href="/dashboard/webhook-events" className="hover:underline">
            Webhook events
          </Link>
          <Link href="/dashboard/divisions" className="hover:underline">
            Divisions
          </Link>
          <Link href="/dashboard/notifications" className="hover:underline">
            Notifications
            {unreadNotifications > 0 ? (
              <span className="ml-1 rounded-full bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
                {unreadNotifications}
              </span>
            ) : null}
          </Link>
          <Link href="/dashboard/account/security" className="hover:underline">
            Security
          </Link>
          <Link href="/dashboard/settings" className="hover:underline">
            Settings
          </Link>
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <MfaReminderBanner reminderSnoozedUntil={context.profile?.mfa_reminder_snoozed_until ?? null} />
      <main className="flex-1 bg-muted/20 p-6">{children}</main>
    </div>
  );
}
