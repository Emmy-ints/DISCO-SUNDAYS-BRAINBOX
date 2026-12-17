import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canDeleteProjects, canReadWriteProjects } from "@/lib/permissions/roles";
import { canApproveTasks } from "@/lib/permissions/tasks";
import {
  createTaskDependencyAction,
  deleteTaskAction,
  deleteTaskDependencyAction,
  updateTaskAction,
} from "../../../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { CommentThread } from "@/components/comment-thread";

const TASK_STATUS_OPTIONS = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "cancelled", label: "Cancelled" },
];

const TASK_STATUS_LABELS: Record<string, string> = Object.fromEntries(
  TASK_STATUS_OPTIONS.map((opt) => [opt.value, opt.label]),
);

const APPROVAL_GATED_STATUSES = new Set(["done"]);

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
  const [
    { data: project },
    { data: task, error: taskError },
    { data: memberships },
    { data: dependencies },
    { data: otherTasks },
  ] = await Promise.all([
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
    supabase
      .from("task_dependencies")
      .select("id, depends_on_task_id, depends_on:tasks!task_dependencies_depends_on_task_id_fkey(id, title, status)")
      .eq("task_id", taskId),
    supabase.from("tasks").select("id, title, status").eq("project_id", id).neq("id", taskId),
  ]);

  if (taskError) throw new Error(taskError.message);
  if (!project || !task) notFound();

  const memberUserIds = (memberships ?? []).map((m) => m.user_id);
  const { data: memberProfiles } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .in("id", memberUserIds.length > 0 ? memberUserIds : [""]);

  const canDelete = canDeleteProjects(active.role);
  const canApprove = canApproveTasks(active.role);
  const isAwaitingApproval = task.approval_required && !task.approved_at;
  const unresolvedDependencies = (dependencies ?? []).filter(
    (d) => d.depends_on && !["done", "cancelled"].includes(d.depends_on.status),
  );
  const isBlocked = !!task.blocked_reason || unresolvedDependencies.length > 0;
  const availableDependencyTasks = (otherTasks ?? []).filter(
    (t) => !(dependencies ?? []).some((d) => d.depends_on_task_id === t.id),
  );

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
          <CardTitle className="flex items-center gap-2">
            {task.is_milestone && <span title="Milestone">🏁</span>}
            {task.title}
          </CardTitle>
          <p className="text-sm text-muted-foreground">in {project.name}</p>
          {isBlocked && (
            <p className="text-xs text-destructive">
              Blocked{task.blocked_reason ? `: ${task.blocked_reason}` : ""}
              {unresolvedDependencies.length > 0 &&
                ` (waiting on ${unresolvedDependencies.length} dependenc${unresolvedDependencies.length === 1 ? "y" : "ies"})`}
            </p>
          )}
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
                  {TASK_STATUS_OPTIONS.map((opt) => {
                    const blocked =
                      isAwaitingApproval && APPROVAL_GATED_STATUSES.has(opt.value) && !canApprove;
                    return (
                      <option key={opt.value} value={opt.value} disabled={blocked}>
                        {opt.label}
                        {blocked ? " (requires approver role)" : ""}
                      </option>
                    );
                  })}
                </Select>
                {task.approved_at && (
                  <p className="text-xs text-muted-foreground">
                    Approved {new Date(task.approved_at).toLocaleString()}
                  </p>
                )}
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
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="due_date">Due date</Label>
                <Input id="due_date" name="due_date" type="date" defaultValue={task.due_date ?? ""} />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="priority">Priority</Label>
                <Select id="priority" name="priority" defaultValue={task.priority}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </Select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="progress">Progress (%)</Label>
              <Input
                id="progress"
                name="progress"
                type="number"
                min={0}
                max={100}
                defaultValue={task.progress}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="blocked_reason">Blocked reason (optional)</Label>
              <Input
                id="blocked_reason"
                name="blocked_reason"
                defaultValue={task.blocked_reason ?? ""}
                placeholder="e.g. waiting on asset approval"
              />
            </div>
            <div className="flex gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="is_milestone" defaultChecked={task.is_milestone} />
                Milestone
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="approval_required"
                  defaultChecked={task.approval_required}
                />
                Requires approval to complete
              </label>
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
          <CardTitle className="text-base">Dependencies</CardTitle>
          <p className="text-xs text-muted-foreground">
            Informational only — dependencies don&apos;t block saving this task, but an
            unresolved dependency shows this task as blocked above.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {dependencies && dependencies.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {dependencies.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                  <Link
                    href={`/dashboard/projects/${project.id}/tasks/${d.depends_on_task_id}`}
                    className="hover:underline"
                  >
                    {d.depends_on?.title ?? "Unknown task"}
                  </Link>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span>{d.depends_on ? TASK_STATUS_LABELS[d.depends_on.status] : "—"}</span>
                    <form action={deleteTaskDependencyAction}>
                      <input type="hidden" name="dependency_id" value={d.id} />
                      <input type="hidden" name="task_id" value={task.id} />
                      <input type="hidden" name="project_id" value={project.id} />
                      <Button type="submit" variant="ghost" size="sm">
                        Remove
                      </Button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No dependencies yet.</p>
          )}
          {availableDependencyTasks.length > 0 && (
            <form action={createTaskDependencyAction} className="flex items-end gap-2">
              <input type="hidden" name="task_id" value={task.id} />
              <input type="hidden" name="project_id" value={project.id} />
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="depends_on_task_id">Depends on</Label>
                <Select id="depends_on_task_id" name="depends_on_task_id" defaultValue="">
                  <option value="" disabled>
                    Select a task…
                  </option>
                  {availableDependencyTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" variant="secondary" size="sm">
                Add dependency
              </Button>
            </form>
          )}
        </CardContent>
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
