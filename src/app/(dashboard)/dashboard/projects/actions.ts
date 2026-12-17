"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";
import type { Enums } from "@/lib/supabase/types";

async function requireActiveOrgAndUser(): Promise<{ organizationId: string; userId: string }> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  if (!context.activeMembership) redirect("/dashboard");
  return { organizationId: context.activeMembership.organization_id, userId: context.user.id };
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

function checkboxBool(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}

export async function createProjectAction(formData: FormData) {
  const { organizationId, userId } = await requireActiveOrgAndUser();
  const name = requiredString(formData, "name");
  const description = optionalString(formData, "description");
  const priority = optionalString(formData, "priority") as Enums<"priority_level"> | null;
  const startDate = optionalString(formData, "start_date");
  const targetCompletionDate = optionalString(formData, "target_completion_date");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({
      organization_id: organizationId,
      name,
      description,
      priority: priority ?? undefined,
      start_date: startDate,
      target_completion_date: targetCompletionDate,
      created_by: userId,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/projects");
  redirect(`/dashboard/projects/${data.id}`);
}

export async function updateProjectAction(formData: FormData) {
  const projectId = requiredString(formData, "project_id");
  const name = requiredString(formData, "name");
  const description = optionalString(formData, "description");
  const status = requiredString(formData, "status") as Enums<"project_status">;
  const priority = requiredString(formData, "priority") as Enums<"priority_level">;
  const startDate = optionalString(formData, "start_date");
  const targetCompletionDate = optionalString(formData, "target_completion_date");

  const supabase = await createClient();
  const { error } = await supabase
    .from("projects")
    .update({
      name,
      description,
      status,
      priority,
      start_date: startDate,
      target_completion_date: targetCompletionDate,
    })
    .eq("id", projectId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/projects");
  revalidatePath(`/dashboard/projects/${projectId}`);
  redirect(`/dashboard/projects/${projectId}`);
}

export async function deleteProjectAction(formData: FormData) {
  const projectId = requiredString(formData, "project_id");

  const supabase = await createClient();
  const { error } = await supabase.from("projects").delete().eq("id", projectId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/projects");
  redirect("/dashboard/projects");
}

export async function createTaskAction(formData: FormData) {
  const { organizationId, userId } = await requireActiveOrgAndUser();
  const projectId = requiredString(formData, "project_id");
  const title = requiredString(formData, "title");
  const description = optionalString(formData, "description");
  const assigneeId = optionalString(formData, "assignee_id");
  const dueDate = optionalString(formData, "due_date");
  const priority = optionalString(formData, "priority") as Enums<"priority_level"> | null;
  const isMilestone = checkboxBool(formData, "is_milestone");
  const approvalRequired = checkboxBool(formData, "approval_required");
  const blockedReason = optionalString(formData, "blocked_reason");

  const supabase = await createClient();
  // The tasks_set_org trigger overwrites organization_id from project_id
  // server-side regardless of what's sent here — this value is only to
  // satisfy the column's NOT NULL constraint at the type level.
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      project_id: projectId,
      organization_id: organizationId,
      title,
      description,
      assignee_id: assigneeId,
      due_date: dueDate,
      priority: priority ?? undefined,
      is_milestone: isMilestone,
      approval_required: approvalRequired,
      blocked_reason: blockedReason,
      created_by: userId,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/projects/${projectId}`);
  redirect(`/dashboard/projects/${projectId}/tasks/${data.id}`);
}

export async function updateTaskAction(formData: FormData) {
  const taskId = requiredString(formData, "task_id");
  const projectId = requiredString(formData, "project_id");
  const title = requiredString(formData, "title");
  const description = optionalString(formData, "description");
  const status = requiredString(formData, "status") as Enums<"task_status">;
  const assigneeId = optionalString(formData, "assignee_id");
  const dueDate = optionalString(formData, "due_date");
  const priority = requiredString(formData, "priority") as Enums<"priority_level">;
  const progress = Number(formData.get("progress") ?? 0);
  const isMilestone = checkboxBool(formData, "is_milestone");
  const approvalRequired = checkboxBool(formData, "approval_required");
  const blockedReason = optionalString(formData, "blocked_reason");

  const supabase = await createClient();
  // enforce_task_approval() raises a plain Postgres exception (not a
  // permission-matrix-shaped error) when an unauthorized role tries to
  // move an approval_required task to done — surfaced here as-is rather
  // than swallowed, so the UI shows the DB's real denial reason.
  const { error } = await supabase
    .from("tasks")
    .update({
      title,
      description,
      status,
      assignee_id: assigneeId,
      due_date: dueDate,
      priority,
      progress,
      is_milestone: isMilestone,
      approval_required: approvalRequired,
      blocked_reason: blockedReason,
    })
    .eq("id", taskId);

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath(`/dashboard/projects/${projectId}/tasks/${taskId}`);
  redirect(`/dashboard/projects/${projectId}/tasks/${taskId}`);
}

export async function deleteTaskAction(formData: FormData) {
  const taskId = requiredString(formData, "task_id");
  const projectId = requiredString(formData, "project_id");

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").delete().eq("id", taskId);

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/projects/${projectId}`);
  redirect(`/dashboard/projects/${projectId}`);
}

export async function createTaskDependencyAction(formData: FormData) {
  const { organizationId } = await requireActiveOrgAndUser();
  const taskId = requiredString(formData, "task_id");
  const projectId = requiredString(formData, "project_id");
  const dependsOnTaskId = requiredString(formData, "depends_on_task_id");

  const supabase = await createClient();
  // set_task_dependency_org() raises a plain Postgres exception when the
  // two tasks don't belong to the same organization or the self-dependency
  // check constraint is violated — surfaced here as-is.
  const { error } = await supabase.from("task_dependencies").insert({
    organization_id: organizationId,
    task_id: taskId,
    depends_on_task_id: dependsOnTaskId,
  });

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/projects/${projectId}/tasks/${taskId}`);
  redirect(`/dashboard/projects/${projectId}/tasks/${taskId}`);
}

export async function deleteTaskDependencyAction(formData: FormData) {
  const dependencyId = requiredString(formData, "dependency_id");
  const taskId = requiredString(formData, "task_id");
  const projectId = requiredString(formData, "project_id");

  const supabase = await createClient();
  const { error } = await supabase.from("task_dependencies").delete().eq("id", dependencyId);

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/projects/${projectId}/tasks/${taskId}`);
  redirect(`/dashboard/projects/${projectId}/tasks/${taskId}`);
}
