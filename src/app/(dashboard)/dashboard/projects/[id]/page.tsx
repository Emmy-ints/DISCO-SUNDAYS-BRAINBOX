import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canDeleteProjects, canReadWriteProjects } from "@/lib/permissions/roles";
import { deleteProjectAction, updateProjectAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { CommentThread } from "@/components/comment-thread";

const TASK_STATUS_LABELS: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteProjects(active.role)) redirect("/dashboard/projects");

  const supabase = await createClient();
  const [{ data: project, error: projectError }, { data: tasks, error: tasksError }] =
    await Promise.all([
      supabase
        .from("projects")
        .select("*")
        .eq("id", id)
        .eq("organization_id", active.organization_id)
        .maybeSingle(),
      supabase
        .from("tasks")
        .select("id, title, status, due_date")
        .eq("project_id", id)
        .order("created_at"),
    ]);

  if (projectError) throw new Error(projectError.message);
  if (tasksError) throw new Error(tasksError.message);
  if (!project) notFound();

  const canDelete = canDeleteProjects(active.role);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <Link href="/dashboard/projects" className="text-sm text-muted-foreground hover:underline">
        ← Back to projects
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>{project.name}</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateProjectAction} className="flex flex-col gap-4">
            <input type="hidden" name="project_id" value={project.id} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" defaultValue={project.name} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" rows={4} defaultValue={project.description ?? ""} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <Select id="status" name="status" defaultValue={project.status}>
                <option value="active">Active</option>
                <option value="on_hold">On hold</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </Select>
            </div>
            <Button type="submit">Save changes</Button>
          </form>
        </CardContent>
        {canDelete && (
          <CardFooter className="justify-end border-t pt-4">
            <form action={deleteProjectAction}>
              <input type="hidden" name="project_id" value={project.id} />
              <Button type="submit" variant="destructive" size="sm">
                Delete project
              </Button>
            </form>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Tasks</CardTitle>
          <Button asChild size="sm" variant="secondary">
            <Link href={`/dashboard/projects/${project.id}/tasks/new`}>New task</Link>
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {tasks && tasks.length > 0 ? (
            <ul className="divide-y">
              {tasks.map((task) => (
                <li key={task.id}>
                  <Link
                    href={`/dashboard/projects/${project.id}/tasks/${task.id}`}
                    className="flex items-center justify-between px-6 py-3 text-sm hover:bg-accent"
                  >
                    <span className="font-medium">{task.title}</span>
                    <span className="flex items-center gap-3 text-muted-foreground">
                      {task.due_date && <span>{task.due_date}</span>}
                      <span>{TASK_STATUS_LABELS[task.status]}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-muted-foreground">No tasks yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Comments</CardTitle>
        </CardHeader>
        <CardContent>
          <CommentThread
            parent={{ project_id: project.id }}
            redirectPath={`/dashboard/projects/${project.id}`}
            currentUserId={context.user.id}
            currentUserRole={active.role}
          />
        </CardContent>
      </Card>
    </div>
  );
}
