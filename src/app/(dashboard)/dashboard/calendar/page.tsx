import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  const { month } = await searchParams;
  const { year, monthIndex } = parseMonthParam(month);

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
  // RLS already restricts this to whatever tasks the caller's role can
  // read (every role except `client` — see docs/PERMISSION_MATRIX.md); a
  // direct FK lets PostgREST embed the project name in one query.
  const { data: tasks, error } = await supabase
    .from("tasks")
    .select("id, title, due_date, project_id, projects(name)")
    .eq("organization_id", active.organization_id)
    .gte("due_date", gridStart)
    .lte("due_date", gridEnd)
    .not("due_date", "is", null)
    .order("due_date");

  if (error) throw new Error(error.message);

  const tasksByDate = new Map<string, { id: string; title: string; project_id: string }[]>();
  for (const task of tasks ?? []) {
    if (!task.due_date) continue;
    const list = tasksByDate.get(task.due_date) ?? [];
    list.push({ id: task.id, title: task.title, project_id: task.project_id });
    tasksByDate.set(task.due_date, list);
  }

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(firstOfMonth);
  const prev = addMonths(year, monthIndex, -1);
  const next = addMonths(year, monthIndex, 1);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>{monthLabel}</CardTitle>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/dashboard/calendar?month=${toMonthParam(prev.year, prev.monthIndex)}`}>
                Previous
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/calendar">Today</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/dashboard/calendar?month=${toMonthParam(next.year, next.monthIndex)}`}>
                Next
              </Link>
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
              const dayTasks = tasksByDate.get(iso) ?? [];
              return (
                <div
                  key={iso}
                  className={`flex min-h-24 flex-col gap-1 bg-background p-1.5 ${
                    inMonth ? "" : "text-muted-foreground/50"
                  } ${iso === todayIso ? "ring-2 ring-inset ring-primary" : ""}`}
                >
                  <span className="text-xs">{day.getUTCDate()}</span>
                  {dayTasks.map((task) => (
                    <Link
                      key={task.id}
                      href={`/dashboard/projects/${task.project_id}/tasks/${task.id}`}
                      className="truncate rounded bg-accent px-1 py-0.5 text-xs hover:underline"
                      title={task.title}
                    >
                      {task.title}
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
