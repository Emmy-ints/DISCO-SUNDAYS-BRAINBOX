import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadWriteProjects } from "@/lib/permissions/roles";
import { canApproveTasks } from "@/lib/permissions/tasks";
import { canApproveReleases } from "@/lib/permissions/releases";
import { isReleaseCalendarEnabled } from "@/lib/feature-flags";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  reassignTaskAction,
  recordTaskDelayReasonAction,
  updateProjectDeadlineAction,
  updateTaskDeadlineAction,
} from "./actions";

const PRIORITY_LABELS: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

type TaskRow = {
  id: string;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
  assignee_id: string | null;
  blocked_reason: string | null;
  approval_required: boolean;
  approved_at: string | null;
  project: { id: string; name: string } | null;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default async function AccountabilityDashboardPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteProjects(active.role)) redirect("/dashboard");

  const isManager = canApproveTasks(active.role);
  const today = todayIso();
  const sevenDaysOut = new Date(new Date().getTime() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const supabase = await createClient();

  const taskSelect =
    "id, title, status, priority, due_date, assignee_id, blocked_reason, approval_required, approved_at, project:projects(id, name)";

  const [
    { data: myTasks },
    { data: overdueTasks },
    { data: upcomingTasks },
    { data: pendingApprovalTasks },
    { data: delayedProjects },
    { data: memberships },
  ] = await Promise.all([
    supabase
      .from("tasks")
      .select(taskSelect)
      .eq("organization_id", active.organization_id)
      .eq("assignee_id", context.user.id)
      .not("status", "in", "(done,cancelled)")
      .order("due_date", { ascending: true, nullsFirst: false }),
    isManager
      ? supabase
          .from("tasks")
          .select(taskSelect)
          .eq("organization_id", active.organization_id)
          .not("status", "in", "(done,cancelled)")
          .lt("due_date", today)
          .order("due_date", { ascending: true })
      : Promise.resolve({ data: [] as TaskRow[] }),
    isManager
      ? supabase
          .from("tasks")
          .select(taskSelect)
          .eq("organization_id", active.organization_id)
          .not("status", "in", "(done,cancelled)")
          .gte("due_date", today)
          .lte("due_date", sevenDaysOut)
          .order("due_date", { ascending: true })
      : Promise.resolve({ data: [] as TaskRow[] }),
    isManager
      ? supabase
          .from("tasks")
          .select(taskSelect)
          .eq("organization_id", active.organization_id)
          .eq("approval_required", true)
          .is("approved_at", null)
          .not("status", "in", "(done,cancelled)")
          .order("due_date", { ascending: true, nullsFirst: false })
      : Promise.resolve({ data: [] as TaskRow[] }),
    isManager
      ? supabase
          .from("projects")
          .select("id, name, status, priority, target_completion_date")
          .eq("organization_id", active.organization_id)
          .not("status", "in", "(completed,archived)")
          .lt("target_completion_date", today)
          .order("target_completion_date", { ascending: true })
      : Promise.resolve({ data: [] }),
    isManager
      ? supabase
          .from("memberships")
          .select("user_id")
          .eq("organization_id", active.organization_id)
          .eq("status", "active")
      : Promise.resolve({ data: [] as { user_id: string }[] }),
  ]);

  const memberUserIds = (memberships ?? []).map((m) => m.user_id);
  const { data: memberProfiles } = isManager
    ? await supabase
        .from("profiles")
        .select("id, email, full_name")
        .in("id", memberUserIds.length > 0 ? memberUserIds : [""])
    : { data: [] as { id: string; email: string; full_name: string | null }[] };

  const pendingReleaseItems =
    (isManager && isReleaseCalendarEnabled() && canApproveReleases(active.role)
      ? (
          await supabase
            .from("release_programme_items")
            .select("id, title, item_type, planned_at")
            .eq("organization_id", active.organization_id)
            .eq("status", "awaiting_approval")
            .order("planned_at", { ascending: true, nullsFirst: false })
        ).data
      : []) ?? [];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold">Accountability</h1>
        <p className="text-sm text-muted-foreground">
          {isManager
            ? "Organization-wide overdue work, upcoming deadlines, delayed projects, and pending approvals."
            : "Your own overdue and upcoming tasks."}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">My tasks</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <TaskList tasks={myTasks ?? []} today={today} emptyLabel="Nothing assigned to you." />
        </CardContent>
      </Card>

      {isManager && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Overdue tasks ({(overdueTasks ?? []).length})</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-0 divide-y p-0">
              {(overdueTasks ?? []).length === 0 ? (
                <p className="px-6 py-4 text-sm text-muted-foreground">Nothing overdue. 🎉</p>
              ) : (
                (overdueTasks ?? []).map((task) => (
                  <ManagerTaskRow
                    key={task.id}
                    task={task}
                    memberProfiles={memberProfiles ?? []}
                    showReassign
                    showDeadline
                    showDelayReason
                  />
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Upcoming deadlines, next 7 days ({(upcomingTasks ?? []).length})
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-0 divide-y p-0">
              {(upcomingTasks ?? []).length === 0 ? (
                <p className="px-6 py-4 text-sm text-muted-foreground">Nothing due soon.</p>
              ) : (
                (upcomingTasks ?? []).map((task) => (
                  <ManagerTaskRow
                    key={task.id}
                    task={task}
                    memberProfiles={memberProfiles ?? []}
                    showReassign
                    showDeadline
                  />
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Delayed projects ({(delayedProjects ?? []).length})</CardTitle>
              <p className="text-xs text-muted-foreground">
                Past their target completion date and not Completed or Archived.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-0 divide-y p-0">
              {(delayedProjects ?? []).length === 0 ? (
                <p className="px-6 py-4 text-sm text-muted-foreground">No delayed projects.</p>
              ) : (
                (delayedProjects ?? []).map((project) => (
                  <div key={project.id} className="flex items-center justify-between gap-3 px-6 py-3 text-sm">
                    <Link href={`/dashboard/projects/${project.id}`} className="font-medium hover:underline">
                      {project.name}
                    </Link>
                    <div className="flex items-center gap-3 text-muted-foreground">
                      <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">
                        Target was {project.target_completion_date}
                      </span>
                      <form action={updateProjectDeadlineAction} className="flex items-center gap-1">
                        <input type="hidden" name="project_id" value={project.id} />
                        <Input
                          type="date"
                          name="target_completion_date"
                          defaultValue={project.target_completion_date ?? ""}
                          className="h-8 w-36"
                        />
                        <Button type="submit" size="sm" variant="secondary">
                          Update
                        </Button>
                      </form>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Pending approvals ({(pendingApprovalTasks ?? []).length + pendingReleaseItems.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-0 divide-y p-0">
              {(pendingApprovalTasks ?? []).length === 0 && pendingReleaseItems.length === 0 ? (
                <p className="px-6 py-4 text-sm text-muted-foreground">Nothing waiting on approval.</p>
              ) : (
                <>
                  {(pendingApprovalTasks ?? []).map((task) => (
                    <div key={task.id} className="flex items-center justify-between gap-3 px-6 py-3 text-sm">
                      <Link
                        href={`/dashboard/projects/${task.project?.id}/tasks/${task.id}`}
                        className="font-medium hover:underline"
                      >
                        {task.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">Task · {task.project?.name}</span>
                    </div>
                  ))}
                  {pendingReleaseItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 px-6 py-3 text-sm">
                      <Link href={`/dashboard/releases/${item.id}`} className="font-medium hover:underline">
                        {item.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">Release item · {item.item_type}</span>
                    </div>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function TaskList({
  tasks,
  today,
  emptyLabel,
}: {
  tasks: TaskRow[];
  today: string;
  emptyLabel: string;
}) {
  if (tasks.length === 0) {
    return <p className="px-6 py-4 text-sm text-muted-foreground">{emptyLabel}</p>;
  }
  return (
    <ul className="divide-y">
      {tasks.map((task) => {
        const overdue = !!task.due_date && task.due_date < today;
        return (
          <li key={task.id}>
            <Link
              href={`/dashboard/projects/${task.project?.id}/tasks/${task.id}`}
              className="flex items-center justify-between gap-3 px-6 py-3 text-sm hover:bg-accent"
            >
              <span className="font-medium">{task.title}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5">{PRIORITY_LABELS[task.priority]}</span>
                {overdue && (
                  <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-destructive">Overdue</span>
                )}
                {task.due_date && <span>{task.due_date}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ManagerTaskRow({
  task,
  memberProfiles,
  showReassign,
  showDeadline,
  showDelayReason,
}: {
  task: TaskRow;
  memberProfiles: { id: string; email: string; full_name: string | null }[];
  showReassign?: boolean;
  showDeadline?: boolean;
  showDelayReason?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 px-6 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={`/dashboard/projects/${task.project?.id}/tasks/${task.id}`}
          className="font-medium hover:underline"
        >
          {task.title}
        </Link>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="rounded bg-muted px-1.5 py-0.5">{PRIORITY_LABELS[task.priority]}</span>
          <span>{task.project?.name}</span>
          {task.due_date && <span>Due {task.due_date}</span>}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showReassign && (
          <form action={reassignTaskAction} className="flex items-center gap-1">
            <input type="hidden" name="task_id" value={task.id} />
            <Select name="assignee_id" defaultValue={task.assignee_id ?? ""} className="h-8 w-40 text-xs">
              <option value="">Unassigned</option>
              {memberProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name || p.email}
                </option>
              ))}
            </Select>
            <Button type="submit" size="sm" variant="secondary">
              Reassign
            </Button>
          </form>
        )}
        {showDeadline && (
          <form action={updateTaskDeadlineAction} className="flex items-center gap-1">
            <input type="hidden" name="task_id" value={task.id} />
            <Input type="date" name="due_date" defaultValue={task.due_date ?? ""} className="h-8 w-36" />
            <Button type="submit" size="sm" variant="secondary">
              Update deadline
            </Button>
          </form>
        )}
        {showDelayReason && (
          <form action={recordTaskDelayReasonAction} className="flex items-center gap-1">
            <input type="hidden" name="task_id" value={task.id} />
            <Input
              type="text"
              name="blocked_reason"
              defaultValue={task.blocked_reason ?? ""}
              placeholder="Delay reason"
              className="h-8 w-48"
            />
            <Button type="submit" size="sm" variant="secondary">
              Save reason
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
