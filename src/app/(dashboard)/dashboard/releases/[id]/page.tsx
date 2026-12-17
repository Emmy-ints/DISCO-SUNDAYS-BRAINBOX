import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canDeleteReleases, canApproveReleases, canReadWriteReleases } from "@/lib/permissions/releases";
import { isReleaseCalendarEnabled } from "@/lib/feature-flags";
import { deleteReleaseItemAction, updateReleaseItemAction } from "../actions";
import { COMMON_TIME_ZONES, isoToZonedParts } from "../timezone";
import { findReleaseItemConflicts } from "../conflicts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

const ITEM_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "music_release", label: "Music release" },
  { value: "video_premiere", label: "Video premiere" },
  { value: "social_content", label: "Social content" },
  { value: "radio_programming", label: "Radio programming" },
  { value: "live_event", label: "Live event" },
  { value: "company_announcement", label: "Company announcement" },
];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "planned", label: "Planned" },
  { value: "awaiting_approval", label: "Awaiting approval" },
  { value: "scheduled", label: "Scheduled" },
  { value: "ready", label: "Ready" },
  { value: "published", label: "Published / Completed" },
  { value: "postponed", label: "Postponed" },
  { value: "cancelled", label: "Cancelled" },
];

// Mirrors enforce_release_item_approval() in
// supabase/migrations/20261222090000_release_programme_calendar.sql — UI
// convenience only; the DB trigger is what actually enforces this.
const APPROVAL_GATED_STATUSES = new Set(["scheduled", "ready", "published"]);

export default async function ReleaseItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isReleaseCalendarEnabled()) redirect("/dashboard");

  const { id } = await params;
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteReleases(active.role)) redirect("/dashboard/releases");

  const supabase = await createClient();
  const [{ data: item, error: itemError }, { data: divisions }, { data: memberships }, { data: projects }, { data: contacts }] =
    await Promise.all([
      supabase
        .from("release_programme_items")
        .select("*")
        .eq("id", id)
        .eq("organization_id", active.organization_id)
        .maybeSingle(),
      // All divisions, not just enabled ones: an item already pointed at a
      // since-disabled division (e.g. Publishing & Sync Licensing) must
      // still show its current value here, or saving the form would
      // silently clear it. New items can't select a disabled division —
      // see new/page.tsx.
      supabase
        .from("divisions")
        .select("id, name, enabled")
        .eq("organization_id", active.organization_id)
        .order("name"),
      supabase
        .from("memberships")
        .select("user_id")
        .eq("organization_id", active.organization_id)
        .eq("status", "active"),
      supabase
        .from("projects")
        .select("id, name")
        .eq("organization_id", active.organization_id)
        .order("name"),
      supabase
        .from("contacts")
        .select("id, display_name")
        .eq("organization_id", active.organization_id)
        .order("display_name"),
    ]);

  if (itemError) throw new Error(itemError.message);
  if (!item) notFound();

  const memberUserIds = (memberships ?? []).map((m) => m.user_id);
  const { data: memberProfiles } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .in("id", memberUserIds.length > 0 ? memberUserIds : [""]);

  const conflicts = item.planned_at
    ? await findReleaseItemConflicts({
        organizationId: active.organization_id,
        plannedAtIso: item.planned_at,
        timeZone: item.time_zone,
        excludeItemId: item.id,
      })
    : [];

  const canDelete = canDeleteReleases(active.role);
  const canApprove = canApproveReleases(active.role);
  const isAwaitingApproval = item.status === "awaiting_approval";
  const { date: plannedDate, time: plannedTime } = item.planned_at
    ? isoToZonedParts(item.planned_at, item.time_zone)
    : { date: "", time: "" };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <Link href="/dashboard/releases" className="text-sm text-muted-foreground hover:underline">
        ← Back to release &amp; programme calendar
      </Link>

      {conflicts.length > 0 && (
        <Card className="border-amber-500/50 bg-amber-50 dark:bg-amber-950/20">
          <CardHeader>
            <CardTitle className="text-sm text-amber-700 dark:text-amber-400">
              Possible scheduling conflicts on this day
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-amber-700 dark:text-amber-400">
            <ul className="list-disc pl-4">
              {conflicts.map((c) => (
                <li key={`${c.kind}-${c.id}`}>{c.label}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              This checks same-day scheduling density against other release/programme items and
              Square studio bookings only — it does not check radio programming specifically, and
              it cannot detect minute-level overlaps since bookings have no end time in this
              system yet. Nothing is changed automatically; review and confirm manually.
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{item.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateReleaseItemAction} className="flex flex-col gap-4">
            <input type="hidden" name="item_id" value={item.id} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" defaultValue={item.title} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" rows={3} defaultValue={item.description ?? ""} />
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="item_type">Category</Label>
                <Select id="item_type" name="item_type" defaultValue={item.item_type} required>
                  {ITEM_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="division_id">Division</Label>
                <Select id="division_id" name="division_id" defaultValue={item.division_id ?? ""}>
                  <option value="">No division</option>
                  {(divisions ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                      {!d.enabled ? " (on hold)" : ""}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="planned_date">Planned date</Label>
                <Input id="planned_date" name="planned_date" type="date" defaultValue={plannedDate} />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="planned_time">Planned time</Label>
                <Input id="planned_time" name="planned_time" type="time" defaultValue={plannedTime} />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="time_zone">Time zone</Label>
                <Select id="time_zone" name="time_zone" defaultValue={item.time_zone} required>
                  {COMMON_TIME_ZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <Select id="status" name="status" defaultValue={item.status} required>
                {STATUS_OPTIONS.map((opt) => {
                  const blocked = isAwaitingApproval && APPROVAL_GATED_STATUSES.has(opt.value) && !canApprove;
                  return (
                    <option key={opt.value} value={opt.value} disabled={blocked}>
                      {opt.label}
                      {blocked ? " (requires approver role)" : ""}
                    </option>
                  );
                })}
              </Select>
              {item.approved_at && (
                <p className="text-xs text-muted-foreground">
                  Approved {new Date(item.approved_at).toLocaleString()}
                </p>
              )}
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="owner_user_id">Owner</Label>
                <Select id="owner_user_id" name="owner_user_id" defaultValue={item.owner_user_id ?? ""}>
                  <option value="">Unassigned</option>
                  {(memberProfiles ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name || p.email}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="related_project_id">Related project</Label>
                <Select
                  id="related_project_id"
                  name="related_project_id"
                  defaultValue={item.related_project_id ?? ""}
                >
                  <option value="">None</option>
                  {(projects ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="related_contact_id">Related contact</Label>
                <Select
                  id="related_contact_id"
                  name="related_contact_id"
                  defaultValue={item.related_contact_id ?? ""}
                >
                  <option value="">None</option>
                  {(contacts ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.display_name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="target_platforms">Target platforms / channels</Label>
              <Input
                id="target_platforms"
                name="target_platforms"
                defaultValue={(item.target_platforms ?? []).join(", ")}
                placeholder="Spotify, YouTube, Instagram (comma-separated)"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notes">Notes and supporting links</Label>
              <Textarea id="notes" name="notes" rows={3} defaultValue={item.notes ?? ""} />
            </div>
            <Button type="submit">Save changes</Button>
          </form>
        </CardContent>
        {canDelete && (
          <CardFooter className="justify-end border-t pt-4">
            <form action={deleteReleaseItemAction}>
              <input type="hidden" name="item_id" value={item.id} />
              <Button type="submit" variant="destructive" size="sm">
                Delete item
              </Button>
            </form>
          </CardFooter>
        )}
      </Card>
    </div>
  );
}
