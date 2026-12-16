import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canDeleteProjects, canReadWriteProjects } from "@/lib/permissions/roles";
import { deleteTaskAction, updateTaskAction } from "../../../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { CommentThread } from "@/components/comment-thread";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string; taskId: string }>;
}) {
  const { id, taskId } = await params;
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteProjects(active.role)) redirect("/dashboard/projects");

  const supabase = await createClient();
  const [{ data: project }, { data: task, error: taskError }, { data: memberships }] =
    await Promise.all([
      supabase
        .from("projects")
        .select("id, name")
        .eq("id", id)
        .eq("organization_id", active.organization_id)
        .maybeSingle(),
      supabase.from("tasks").select("*").eq("id", taskId).eq("project_id", id).maybeSingle(),
      supabase
        .from("memberships")
        .select("user_id")
        .eq("organization_id", active.organization_id)
        .eq("status", "active"),
    ]);

  if (taskError) throw new Error(taskError.message);
  if (!project || !task) notFound();

  const memberUserIds = (memberships ?? []).map((m) => m.user_id);
  const { data: memberProfiles } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .in("id", memberUserIds.length > 0 ? memberUserIds : [""]);

  const canDelete = canDeleteProjects(active.role);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href={`/dashboard/projects/${project.id}`}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Back to {project.name}
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>{task.title}</CardTitle>
          <p className="text-sm text-muted-foreground">in {project.name}</p>
        </CardHeader>
        <CardContent>
          <form action={updateTaskAction} className="flex flex-col gap-4">
            <input type="hidden" name="task_id" value={task.id} />
            <input type="hidden" name="project_id" value={project.id} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" defaultValue={task.title} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" rows={4} defaultValue={task.description ?? ""} />
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="status">Status</Label>
                <Select id="status" name="status" defaultValue={task.status}>
                  <option value="todo">To do</option>
                  <option value="in_progress">In progress</option>
                  <option value="done">Done</option>
                  <option value="cancelled">Cancelled</option>
                </Select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="assignee_id">Assignee</Label>
                <Select id="assignee_id" name="assignee_id" defaultValue={task.assignee_id ?? ""}>
                  <option value="">Unassigned</option>
                  {(memberProfiles ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name || p.email}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="due_date">Due date</Label>
              <Input id="due_date" name="due_date" type="date" defaultValue={task.due_date ?? ""} />
            </div>
            <Button type="submit">Save changes</Button>
          </form>
        </CardContent>
        {canDelete && (
          <CardFooter className="justify-end border-t pt-4">
            <form action={deleteTaskAction}>
              <input type="hidden" name="task_id" value={task.id} />
              <input type="hidden" name="project_id" value={project.id} />
              <Button type="submit" variant="destructive" size="sm">
                Delete task
              </Button>
            </form>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Comments</CardTitle>
        </CardHeader>
        <CardContent>
          <CommentThread
            parent={{ task_id: task.id }}
            redirectPath={`/dashboard/projects/${project.id}/tasks/${task.id}`}
            currentUserId={context.user.id}
            currentUserRole={active.role}
          />
        </CardContent>
      </Card>
    </div>
  );
}
