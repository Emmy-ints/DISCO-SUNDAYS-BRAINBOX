"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";

async function requireUserId(): Promise<string> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  return context.user.id;
}

function requiredString(formData: FormData, key: string): string {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

export async function markNotificationReadAction(formData: FormData) {
  await requireUserId();
  const notificationId = requiredString(formData, "notification_id");

  const supabase = await createClient();
  // recipient_id = auth.uid() is the only thing RLS checks here, so this
  // can never touch anyone else's row regardless of what's posted.
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/notifications");
  // The unread-count badge in the dashboard layout's nav needs to refresh too.
  revalidatePath("/dashboard", "layout");
}

export async function deleteNotificationAction(formData: FormData) {
  await requireUserId();
  const notificationId = requiredString(formData, "notification_id");

  const supabase = await createClient();
  const { error } = await supabase.from("notifications").delete().eq("id", notificationId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/notifications");
  revalidatePath("/dashboard", "layout");
}

export async function markAllNotificationsReadAction() {
  const userId = await requireUserId();

  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", userId)
    .is("read_at", null);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/notifications");
}
