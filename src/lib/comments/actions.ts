"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";

async function requireUser(): Promise<{ userId: string; organizationId: string }> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  if (!context.activeMembership) redirect("/dashboard");
  return { userId: context.user.id, organizationId: context.activeMembership.organization_id };
}

function requiredString(formData: FormData, key: string): string {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

/** One of contact_id/project_id/task_id, whichever hidden field the form set. */
function parentFromFormData(formData: FormData): { contact_id: string } | { project_id: string } | { task_id: string } {
  const contactId = formData.get("contact_id");
  const projectId = formData.get("project_id");
  const taskId = formData.get("task_id");
  if (contactId) return { contact_id: String(contactId) };
  if (projectId) return { project_id: String(projectId) };
  if (taskId) return { task_id: String(taskId) };
  throw new Error("Comment is missing its parent entity.");
}

export async function createCommentAction(formData: FormData) {
  const { userId, organizationId } = await requireUser();
  const body = requiredString(formData, "body");
  const redirectPath = requiredString(formData, "redirect_path");
  const parent = parentFromFormData(formData);

  const supabase = await createClient();
  // comments_set_org overwrites organization_id from whichever parent FK is
  // set, server-side, regardless of what's sent here — this value is only
  // to satisfy the column's NOT NULL constraint at the type level, same as
  // createTaskAction's organization_id.
  const { error } = await supabase.from("comments").insert({
    ...parent,
    organization_id: organizationId,
    author_id: userId,
    body,
  });

  if (error) throw new Error(error.message);

  revalidatePath(redirectPath);
}

export async function updateCommentAction(formData: FormData) {
  const commentId = requiredString(formData, "comment_id");
  const body = requiredString(formData, "body");
  const redirectPath = requiredString(formData, "redirect_path");

  const supabase = await createClient();
  const { error } = await supabase
    .from("comments")
    .update({ body, updated_at: new Date().toISOString() })
    .eq("id", commentId);

  if (error) throw new Error(error.message);

  revalidatePath(redirectPath);
}

export async function deleteCommentAction(formData: FormData) {
  const commentId = requiredString(formData, "comment_id");
  const redirectPath = requiredString(formData, "redirect_path");

  const supabase = await createClient();
  const { error } = await supabase.from("comments").delete().eq("id", commentId);

  if (error) throw new Error(error.message);

  revalidatePath(redirectPath);
}
