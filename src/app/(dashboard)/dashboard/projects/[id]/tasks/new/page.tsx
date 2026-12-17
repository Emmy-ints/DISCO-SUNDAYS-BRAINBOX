import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadWriteProjects } from "@/lib/permissions/roles";
import { createTaskAction } from "../../../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function NewTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteProjects(active.role)) redirect("/dashboard/projects");

  const supabase = await createClient();
  const [{ data: project }, { data: memberships }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name")
      .eq("id", id)
      .eq("organization_id", active.organization_id)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select("user_id")
      .eq("organization_id", active.organization_id)
      .eq("status", "active"),
  ]);

  if (!project) notFound();

  // memberships.user_id and profiles.id both reference auth.users
  // independently — there's no direct FK PostgREST can embed across, so
  // profiles are fetched as a second query and matched in JS.
  const memberUserIds = (memberships ?? []).map((m) => m.user_id);
  const { data: memberProfiles } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .in("id", memberUserIds.length > 0 ? memberUserIds : [""]);

  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader>
          <CardTitle>New task in {project.name}</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createTaskAction} className="flex flex-col gap-4">
            <input type="hidden" name="project_id" value={project.id} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" rows={4} />
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="assignee_id">Assignee</Label>
                <Select id="assignee_id" name="assignee_id" defaultValue="">
                  <option value="">Unassigned</option>
                  {(memberProfiles ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name || p.email}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="due_date">Due date</Label>
                <Input id="due_date" name="due_date" type="date" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="priority">Priority</Label>
              <Select id="priority" name="priority" defaultValue="medium">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="blocked_reason">Blocked reason (optional)</Label>
              <Input id="blocked_reason" name="blocked_reason" placeholder="e.g. waiting on asset approval" />
            </div>
            <div className="flex gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="is_milestone" />
                Milestone
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="approval_required" />
                Requires approval to complete
              </label>
            </div>
            <Button type="submit">Create task</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
