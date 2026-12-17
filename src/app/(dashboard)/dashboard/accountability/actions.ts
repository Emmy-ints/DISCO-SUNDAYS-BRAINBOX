"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";
import { canApproveTasks } from "@/lib/permissions/tasks";

const DASHBOARD_PATH = "/dashboard/accountability";

async function requireManagerAccess(): Promise<void> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canApproveTasks(active.role)) redirect(DASHBOARD_PATH);
}

function requiredString(formData: FormData, key: string): string {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

function optionalString(formData: FormData, key: string): string | null {
  const value = String(formData.get(key) ?? "").trim();
  return value || null;
}

// These three quick actions are deliberately narrower than
// updateTaskAction (projects/actions.ts) — the accountability dashboard
// only ever changes one field at a time from a list row, not a full edit
// form, so each action only touches the field it's named for.

export async function reassignTaskAction(formData: FormData) {
  await requireManagerAccess();
  const taskId = requiredString(formData, "task_id");
  const assigneeId = optionalString(formData, "assignee_id");

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update({ assignee_id: assigneeId }).eq("id", taskId);
  if (error) throw new Error(error.message);

  revalidatePath(DASHBOARD_PATH);
  redirect(DASHBOARD_PATH);
}

export async function updateTaskDeadlineAction(formData: FormData) {
  await requireManagerAccess();
  const taskId = requiredString(formData, "task_id");
  const dueDate = optionalString(formData, "due_date");

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update({ due_date: dueDate }).eq("id", taskId);
  if (error) throw new Error(error.message);

  revalidatePath(DASHBOARD_PATH);
  redirect(DASHBOARD_PATH);
}

export async function recordTaskDelayReasonAction(formData: FormData) {
  await requireManagerAccess();
  const taskId = requiredString(formData, "task_id");
  const blockedReason = optionalString(formData, "blocked_reason");

  const supabase = await createClient();
  const { error } = await supabase
    .from("tasks")
    .update({ blocked_reason: blockedReason })
    .eq("id", taskId);
  if (error) throw new Error(error.message);

  revalidatePath(DASHBOARD_PATH);
  redirect(DASHBOARD_PATH);
}

export async function updateProjectDeadlineAction(formData: FormData) {
  await requireManagerAccess();
  const projectId = requiredString(formData, "project_id");
  const targetCompletionDate = optionalString(formData, "target_completion_date");

  const supabase = await createClient();
  const { error } = await supabase
    .from("projects")
    .update({ target_completion_date: targetCompletionDate })
    .eq("id", projectId);
  if (error) throw new Error(error.message);

  revalidatePath(DASHBOARD_PATH);
  redirect(DASHBOARD_PATH);
}
