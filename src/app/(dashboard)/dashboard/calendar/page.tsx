import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { isReleaseCalendarEnabled } from "@/lib/feature-flags";
import { canReadWriteContacts } from "@/lib/permissions/roles";
import { canReadWriteReleases } from "@/lib/permissions/releases";
import { localDateKey } from "../releases/timezone";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Enums } from "@/lib/supabase/types";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const RELEASE_PROGRAMME_ITEM_TYPES: Enums<"release_item_type">[] = [
  "music_release",
  "video_premiere",
  "social_content",
  "company_announcement",
];

type CalendarView = "master" | "projects" | "mytasks" | "release" | "radio" | "live" | "studio";

const VIEW_LABELS: Record<CalendarView, string> = {
  master: "Master",
  release: "Release & Programme",
  projects: "Projects & Deadlines",
  studio: "Studio Sessions",
  radio: "Radio",
  live: "Live Events",
  mytasks: "My Tasks",
};

function toMonthParam(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Parses a "YYYY-MM" search param into a valid {year, monthIndex}, falling back to the current month. */
function parseMonthParam(month: string | undefined): { year: number; monthIndex: number } {
  const match = month?.match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (monthIndex >= 0 && monthIndex <= 11) return { year, monthIndex };
  }
  const now = new Date();
  return { year: now.getUTCFullYear(), monthIndex: now.getUTCMonth() };
}

function addMonths(year: number, monthIndex: number, delta: number): { year: number; monthIndex: number } {
  const total = year * 12 + monthIndex + delta;
  return { year: Math.floor(total / 12), monthIndex: ((total % 12) + 12) % 12 };
}

function parseViewParam(view: string | undefined): CalendarView {
  if (view && view in VIEW_LABELS) return view as CalendarView;
  return "master";
}

type CalendarEntry = { id: string; title: string; href: string; colorClass: string };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; view?: string }>;
}) {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  const { month, view: viewParam } = await searchParams;
  const { year, monthIndex } = parseMonthParam(month);
  const view = parseViewParam(viewParam);

  const canSeeReleases = isReleaseCalendarEnabled() && canReadWriteReleases(active.role);
  const canSeeBookings = canReadWriteContacts(active.role);

  // A tab whose source the caller's role can't read is skipped — not
  // hidden-but-reachable — so there's no empty, confusing "you have no
  // access" tab state to design for; RLS alone would already return
  // nothing for these roles, this just keeps the nav honest about it.
  const availableViews: CalendarView[] = [
    "master",
    "projects",
    "mytasks",
    ...(canSeeReleases ? (["release", "radio", "live"] as const) : []),
    ...(canSeeBookings ? (["studio"] as const) : []),
  ];
  const effectiveView = availableViews.includes(view) ? view : "master";

  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const startWeekday = firstOfMonth.getUTCDay();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;
  const gridDays = Array.from({ length: totalCells }, (_, i) =>
    new Date(Date.UTC(year, monthIndex, 1 - startWeekday + i)),
  );
  const gridStart = toIsoDate(gridDays[0]);
  const gridEnd = toIsoDate(gridDays[gridDays.length - 1]);
  const todayIso = toIsoDate(new Date());

  const supabase = await createClient();

  const entriesByDate = new Map<string, CalendarEntry[]>();
  function addEntry(dateKey: string, entry: CalendarEntry) {
    const list = entriesByDate.get(dateKey) ?? [];
    list.push(entry);
    entriesByDate.set(dateKey, list);
  }

  const needsTasks = effectiveView === "master" || effectiveView === "projects" || effectiveView === "mytasks";
  if (needsTasks) {
    // RLS already restricts this to whatever tasks the caller's role can
    // read (every role except `client` — see docs/PERMISSION_MATRIX.md); a
    // direct FK lets PostgREST embed the project name in one query.
    let query = supabase
      .from("tasks")
      .select("id, title, due_date, project_id, assignee_id")
      .eq("organization_id", active.organization_id)
      .gte("due_date", gridStart)
      .lte("due_date", gridEnd)
      .not("due_date", "is", null)
      .order("due_date");
    if (effectiveView === "mytasks") query = query.eq("assignee_id", context.user.id);

    const { data: tasks, error } = await query;
    if (error) throw new Error(error.message);

    for (const task of tasks ?? []) {
      if (!task.due_date) continue;
      addEntry(task.due_date, {
        id: task.id,
        title: task.title,
        href: `/dashboard/projects/${task.project_id}/tasks/${task.id}`,
        colorClass: "bg-accent",
      });
    }
  }

  // Release & Programme Calendar integration (additive, flag-gated): a
  // second, independent query merged into the same grid, rather than a
  // second calendar. When the flag is off, or the role can't read
  // releases, this block is skipped entirely.
  const needsReleaseItems =
    canSeeReleases &&
    (effectiveView === "master" ||
      effectiveView === "release" ||
      effectiveView === "radio" ||
      effectiveView === "live");
  if (needsReleaseItems) {
    // Widen the UTC fetch window by a day on each side, since a release
    // item's own time_zone can place its local calendar day one day away
    // from its UTC instant — bucketing below by that local day naturally
    // discards anything outside the actual visible grid.
    const releaseWindowStart = new Date(`${gridStart}T00:00:00Z`);
    releaseWindowStart.setUTCDate(releaseWindowStart.getUTCDate() - 1);
    const releaseWindowEnd = new Date(`${gridEnd}T00:00:00Z`);
    releaseWindowEnd.setUTCDate(releaseWindowEnd.getUTCDate() + 1);

    let query = supabase
      .from("release_programme_items")
      .select("id, title, planned_at, time_zone, item_type")
      .eq("organization_id", active.organization_id)
      .neq("status", "cancelled")
      .not("planned_at", "is", null)
      .gte("planned_at", releaseWindowStart.toISOString())
      .lte("planned_at", releaseWindowEnd.toISOString());
    if (effectiveView === "release") query = query.in("item_type", RELEASE_PROGRAMME_ITEM_TYPES);
    if (effectiveView === "radio") query = query.eq("item_type", "radio_programming");
    if (effectiveView === "live") query = query.eq("item_type", "live_event");

    const { data: releaseItems, error: releaseError } = await query;
    if (releaseError) throw new Error(releaseError.message);

    for (const item of releaseItems ?? []) {
      if (!item.planned_at) continue;
      addEntry(localDateKey(item.planned_at, item.time_zone), {
        id: item.id,
        title: item.title,
        href: `/dashboard/releases/${item.id}`,
        colorClass: "bg-primary/20",
      });
    }
  }

  // Studio Sessions: a read-only mirror of Square bookings (decision
  // #13/#26 — Square remains the real booking system), bucketed by the
  // UTC calendar day of `starts_at`. `bookings` has no end time at the
  // top level, so same-day granularity is all this view attempts — same
  // known limitation already documented for release-item conflict checks.
  const needsBookings = canSeeBookings && (effectiveView === "master" || effectiveView === "studio");
  if (needsBookings) {
    const { data: bookings, error: bookingsError } = await supabase
      .from("bookings")
      .select("id, starts_at, contact_id")
      .eq("organization_id", active.organization_id)
      .not("starts_at", "is", null)
      .gte("starts_at", `${gridStart}T00:00:00Z`)
      .lte("starts_at", `${gridEnd}T23:59:59Z`);
    if (bookingsError) throw new Error(bookingsError.message);

    const contactIds = [
      ...new Set((bookings ?? []).map((b) => b.contact_id).filter((id): id is string => !!id)),
    ];
    const { data: contacts } = contactIds.length
      ? await supabase.from("contacts").select("id, display_name").in("id", contactIds)
      : { data: [] as { id: string; display_name: string }[] };
    const contactById = new Map((contacts ?? []).map((c) => [c.id, c]));

    for (const booking of bookings ?? []) {
      if (!booking.starts_at) continue;
      const contact = booking.contact_id ? contactById.get(booking.contact_id) : null;
      addEntry(toIsoDate(new Date(booking.starts_at)), {
        id: booking.id,
        title: contact ? `Session — ${contact.display_name}` : "Studio session",
        href: "/dashboard/bookings",
        colorClass: "bg-secondary",
      });
    }
  }

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(firstOfMonth);
  const prev = addMonths(year, monthIndex, -1);
  const next = addMonths(year, monthIndex, 1);

  function monthHref(y: number, m: number): string {
    return `/dashboard/calendar?view=${effectiveView}&month=${toMonthParam(y, m)}`;
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {availableViews.map((v) => (
          <Link
            key={v}
            href={`/dashboard/calendar?view=${v}&month=${toMonthParam(year, monthIndex)}`}
            className={`rounded-md px-3 py-1.5 text-sm ${
              v === effectiveView
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-accent"
            }`}
          >
            {VIEW_LABELS[v]}
          </Link>
        ))}
      </div>
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>{monthLabel}</CardTitle>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={monthHref(prev.year, prev.monthIndex)}>Previous</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/dashboard/calendar?view=${effectiveView}`}>Today</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={monthHref(next.year, next.monthIndex)}>Next</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-md border bg-border text-sm">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="bg-muted px-2 py-1 text-center text-xs font-medium text-muted-foreground">
                {label}
              </div>
            ))}
            {gridDays.map((day) => {
              const iso = toIsoDate(day);
              const inMonth = day.getUTCMonth() === monthIndex;
              const dayEntries = entriesByDate.get(iso) ?? [];
              return (
                <div
                  key={iso}
                  className={`flex min-h-24 flex-col gap-1 bg-background p-1.5 ${
                    inMonth ? "" : "text-muted-foreground/50"
                  } ${iso === todayIso ? "ring-2 ring-inset ring-primary" : ""}`}
                >
                  <span className="text-xs">{day.getUTCDate()}</span>
                  {dayEntries.map((entry) => (
                    <Link
                      key={entry.id}
                      href={entry.href}
                      className={`truncate rounded px-1 py-0.5 text-xs hover:underline ${entry.colorClass}`}
                      title={entry.title}
                    >
                      {entry.title}
                    </Link>
                  ))}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
