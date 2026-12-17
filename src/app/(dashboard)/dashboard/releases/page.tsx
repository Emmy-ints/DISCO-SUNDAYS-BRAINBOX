import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadWriteReleases } from "@/lib/permissions/releases";
import { isReleaseCalendarEnabled } from "@/lib/feature-flags";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { formatZoned } from "./timezone";
import type { Enums } from "@/lib/supabase/types";

const ITEM_TYPE_LABELS: Record<string, string> = {
  music_release: "Music release",
  video_premiere: "Video premiere",
  social_content: "Social content",
  radio_programming: "Radio programming",
  live_event: "Live event",
  company_announcement: "Company announcement",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  planned: "Planned",
  awaiting_approval: "Awaiting approval",
  scheduled: "Scheduled",
  ready: "Ready",
  published: "Published / Completed",
  postponed: "Postponed",
  cancelled: "Cancelled",
};

export default async function ReleasesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string; division?: string }>;
}) {
  if (!isReleaseCalendarEnabled()) redirect("/dashboard");

  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  if (!canReadWriteReleases(active.role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-sm text-muted-foreground">
          Your role in {active.organization.name} doesn&apos;t have access to the release &amp;
          programme calendar.
        </p>
      </div>
    );
  }

  const { type, status, division } = await searchParams;

  const supabase = await createClient();
  const [{ data: divisions }] = await Promise.all([
    supabase
      .from("divisions")
      .select("id, name")
      .eq("organization_id", active.organization_id)
      .eq("enabled", true)
      .order("name"),
  ]);

  let query = supabase
    .from("release_programme_items")
    .select("id, title, item_type, status, planned_at, time_zone, division_id")
    .eq("organization_id", active.organization_id)
    .order("planned_at", { ascending: true, nullsFirst: false });

  if (type) query = query.eq("item_type", type as Enums<"release_item_type">);
  if (status) query = query.eq("status", status as Enums<"release_item_status">);
  if (division) query = query.eq("division_id", division);

  const { data: items, error } = await query;
  if (error) throw new Error(error.message);

  const divisionNameById = new Map((divisions ?? []).map((d) => [d.id, d.name]));

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Release &amp; Programme Calendar</h1>
          <p className="text-sm text-muted-foreground">{active.organization.name}</p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/dashboard/calendar">View on main calendar</Link>
          </Button>
          <Button asChild>
            <Link href="/dashboard/releases/new">New item</Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap gap-4 pt-6">
          <form className="flex flex-wrap items-end gap-4" method="get">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="type">
                Type
              </label>
              <Select id="type" name="type" defaultValue={type ?? ""}>
                <option value="">All types</option>
                {Object.entries(ITEM_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="status">
                Status
              </label>
              <Select id="status" name="status" defaultValue={status ?? ""}>
                <option value="">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="division">
                Division
              </label>
              <Select id="division" name="division" defaultValue={division ?? ""}>
                <option value="">All divisions</option>
                {(divisions ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" variant="secondary">
              Filter
            </Button>
          </form>
        </CardContent>
      </Card>

      {items && items.length > 0 ? (
        <Card>
          <CardContent className="divide-y p-0">
            {items.map((item) => (
              <Link
                key={item.id}
                href={`/dashboard/releases/${item.id}`}
                className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-accent"
              >
                <div className="flex flex-col">
                  <span className="font-medium">{item.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {ITEM_TYPE_LABELS[item.item_type]}
                    {item.division_id && divisionNameById.get(item.division_id)
                      ? ` · ${divisionNameById.get(item.division_id)}`
                      : ""}
                  </span>
                </div>
                <div className="flex flex-col items-end text-xs text-muted-foreground">
                  <span>{item.planned_at ? formatZoned(item.planned_at, item.time_zone) : "No date set"}</span>
                  <span>{STATUS_LABELS[item.status]}</span>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No release or programme items yet</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Create the first music release, video premiere, social content, radio programming,
            live event or company announcement to get started.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
