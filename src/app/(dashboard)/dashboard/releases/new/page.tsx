import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadWriteReleases } from "@/lib/permissions/releases";
import { isReleaseCalendarEnabled } from "@/lib/feature-flags";
import { createReleaseItemAction } from "../actions";
import { COMMON_TIME_ZONES } from "../timezone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const ITEM_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "music_release", label: "Music release" },
  { value: "video_premiere", label: "Video premiere" },
  { value: "social_content", label: "Social content" },
  { value: "radio_programming", label: "Radio programming" },
  { value: "live_event", label: "Live event" },
  { value: "company_announcement", label: "Company announcement" },
];

export default async function NewReleaseItemPage() {
  if (!isReleaseCalendarEnabled()) redirect("/dashboard");

  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteReleases(active.role)) redirect("/dashboard/releases");

  const supabase = await createClient();
  const [{ data: divisions }, { data: memberships }, { data: projects }, { data: contacts }] =
    await Promise.all([
      supabase
        .from("divisions")
        .select("id, name")
        .eq("organization_id", active.organization_id)
        // Publishing & Sync Licensing is seeded disabled and stays ON HOLD
        // — it simply isn't offered as a selectable division here.
        .eq("enabled", true)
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

  const memberUserIds = (memberships ?? []).map((m) => m.user_id);
  const { data: memberProfiles } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .in("id", memberUserIds.length > 0 ? memberUserIds : [""]);

  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader>
          <CardTitle>New release / programme item</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createReleaseItemAction} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" rows={3} />
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="item_type">Category</Label>
                <Select id="item_type" name="item_type" defaultValue="music_release" required>
                  {ITEM_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="division_id">Division</Label>
                <Select id="division_id" name="division_id" defaultValue="">
                  <option value="">No division</option>
                  {(divisions ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="planned_date">Planned date</Label>
                <Input id="planned_date" name="planned_date" type="date" />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="planned_time">Planned time</Label>
                <Input id="planned_time" name="planned_time" type="time" />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="time_zone">Time zone</Label>
                <Select id="time_zone" name="time_zone" defaultValue="America/New_York" required>
                  {COMMON_TIME_ZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="owner_user_id">Owner</Label>
                <Select id="owner_user_id" name="owner_user_id" defaultValue="">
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
                <Select id="related_project_id" name="related_project_id" defaultValue="">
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
                <Select id="related_contact_id" name="related_contact_id" defaultValue="">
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
                placeholder="Spotify, YouTube, Instagram (comma-separated)"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notes">Notes and supporting links</Label>
              <Textarea id="notes" name="notes" rows={3} />
            </div>
            <p className="text-xs text-muted-foreground">
              A milestone checklist, required-assets list or promotional timeline can be tracked
              as an ordinary Project with Tasks — link it above via &quot;Related project&quot;.
            </p>
            <Button type="submit">Create item</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
