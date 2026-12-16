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

export async function createProjectAction(formData: FormData) {
  const { organizationId, userId } = await requireActiveOrgAndUser();
  const name = requiredString(formData, "name");
  const description = optionalString(formData, "description");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({ organization_id: organizationId, name, description, created_by: userId })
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

  const supabase = await createClient();
  const { error } = await supabase
    .from("projects")
    .update({ name, description, status })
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

  const supabase = await createClient();
  const { error } = await supabase
    .from("tasks")
    .update({ title, description, status, assignee_id: assigneeId, due_date: dueDate })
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
