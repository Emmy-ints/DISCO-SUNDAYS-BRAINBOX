"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";
import { canReadWriteReleases, canDeleteReleases } from "@/lib/permissions/releases";
import type { Enums } from "@/lib/supabase/types";
import { zonedDateTimeToUtcIso } from "./timezone";

async function requireReleaseAccess(): Promise<{ organizationId: string; userId: string }> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canReadWriteReleases(active.role)) redirect("/dashboard/releases");
  return { organizationId: active.organization_id, userId: context.user.id };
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

function plannedAtFromForm(formData: FormData, timeZone: string): string | null {
  const date = optionalString(formData, "planned_date");
  const time = optionalString(formData, "planned_time") ?? "00:00";
  if (!date) return null;
  return zonedDateTimeToUtcIso(date, time, timeZone);
}

function targetPlatformsFromForm(formData: FormData): string[] {
  const raw = String(formData.get("target_platforms") ?? "");
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function createReleaseItemAction(formData: FormData) {
  const { organizationId, userId } = await requireReleaseAccess();

  const title = requiredString(formData, "title");
  const itemType = requiredString(formData, "item_type") as Enums<"release_item_type">;
  const description = optionalString(formData, "description");
  const divisionId = optionalString(formData, "division_id");
  const ownerUserId = optionalString(formData, "owner_user_id");
  const relatedProjectId = optionalString(formData, "related_project_id");
  const relatedContactId = optionalString(formData, "related_contact_id");
  const timeZone = requiredString(formData, "time_zone");
  const plannedAt = plannedAtFromForm(formData, timeZone);
  const targetPlatforms = targetPlatformsFromForm(formData);
  const notes = optionalString(formData, "notes");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("release_programme_items")
    .insert({
      organization_id: organizationId,
      item_type: itemType,
      title,
      description,
      division_id: divisionId,
      owner_user_id: ownerUserId,
      related_project_id: relatedProjectId,
      related_contact_id: relatedContactId,
      planned_at: plannedAt,
      time_zone: timeZone,
      target_platforms: targetPlatforms,
      notes,
      created_by: userId,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/releases");
  revalidatePath("/dashboard/calendar");
  redirect(`/dashboard/releases/${data.id}`);
}

export async function updateReleaseItemAction(formData: FormData) {
  await requireReleaseAccess();

  const itemId = requiredString(formData, "item_id");
  const title = requiredString(formData, "title");
  const itemType = requiredString(formData, "item_type") as Enums<"release_item_type">;
  const status = requiredString(formData, "status") as Enums<"release_item_status">;
  const description = optionalString(formData, "description");
  const divisionId = optionalString(formData, "division_id");
  const ownerUserId = optionalString(formData, "owner_user_id");
  const relatedProjectId = optionalString(formData, "related_project_id");
  const relatedContactId = optionalString(formData, "related_contact_id");
  const timeZone = requiredString(formData, "time_zone");
  const plannedAt = plannedAtFromForm(formData, timeZone);
  const targetPlatforms = targetPlatformsFromForm(formData);
  const notes = optionalString(formData, "notes");

  const supabase = await createClient();
  const { error } = await supabase
    .from("release_programme_items")
    .update({
      title,
      item_type: itemType,
      status,
      description,
      division_id: divisionId,
      owner_user_id: ownerUserId,
      related_project_id: relatedProjectId,
      related_contact_id: relatedContactId,
      planned_at: plannedAt,
      time_zone: timeZone,
      target_platforms: targetPlatforms,
      notes,
    })
    .eq("id", itemId);

  // enforce_release_item_approval() raises a plain Postgres exception
  // (not a permission-matrix-shaped error) when an unauthorized role tries
  // to approve — surfaced here as-is rather than swallowed, so the UI
  // shows the DB's real denial reason.
  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/releases");
  revalidatePath(`/dashboard/releases/${itemId}`);
  revalidatePath("/dashboard/calendar");
  redirect(`/dashboard/releases/${itemId}`);
}

export async function deleteReleaseItemAction(formData: FormData) {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  if (!canDeleteReleases(active.role)) redirect("/dashboard/releases");

  const itemId = requiredString(formData, "item_id");

  const supabase = await createClient();
  const { error } = await supabase.from("release_programme_items").delete().eq("id", itemId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/releases");
  revalidatePath("/dashboard/calendar");
  redirect("/dashboard/releases");
}
