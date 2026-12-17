"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserContext } from "@/lib/permissions/context";
import type { Enums } from "@/lib/supabase/types";

async function requireActiveOrgId(): Promise<string> {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");
  if (!context.activeMembership) redirect("/dashboard");
  return context.activeMembership.organization_id;
}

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

export async function createContactAction(formData: FormData) {
  const { organizationId, userId } = await requireActiveOrgAndUser();
  const displayName = requiredString(formData, "display_name");
  const company = optionalString(formData, "company");
  const source = optionalString(formData, "source");
  const notes = optionalString(formData, "notes");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contacts")
    .insert({
      organization_id: organizationId,
      display_name: displayName,
      company,
      source,
      notes,
      created_by: userId,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/contacts");
  redirect(`/dashboard/contacts/${data.id}`);
}

export async function updateContactAction(formData: FormData) {
  const contactId = requiredString(formData, "contact_id");
  const displayName = requiredString(formData, "display_name");
  const company = optionalString(formData, "company");
  const source = optionalString(formData, "source");
  const notes = optionalString(formData, "notes");

  const supabase = await createClient();
  const { error } = await supabase
    .from("contacts")
    .update({ display_name: displayName, company, source, notes })
    .eq("id", contactId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/contacts");
  revalidatePath(`/dashboard/contacts/${contactId}`);
  redirect(`/dashboard/contacts/${contactId}`);
}

export async function deleteContactAction(formData: FormData) {
  const contactId = requiredString(formData, "contact_id");

  const supabase = await createClient();
  const { error } = await supabase.from("contacts").delete().eq("id", contactId);

  if (error) throw new Error(error.message);

  revalidatePath("/dashboard/contacts");
  redirect("/dashboard/contacts");
}

export async function addContactMethodAction(formData: FormData) {
  const organizationId = await requireActiveOrgId();
  const contactId = requiredString(formData, "contact_id");
  const methodType = requiredString(formData, "method_type") as Enums<"contact_method_type">;
  const value = requiredString(formData, "value");
  const isPrimary = formData.get("is_primary") === "on";

  const supabase = await createClient();
  // The contact_methods_set_org trigger overwrites organization_id from
  // contact_id server-side regardless of what's sent here — this value is
  // only to satisfy the column's NOT NULL constraint at the type level,
  // never trusted as the source of truth.
  const { error } = await supabase.from("contact_methods").insert({
    contact_id: contactId,
    organization_id: organizationId,
    method_type: methodType,
    value,
    is_primary: isPrimary,
  });

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/contacts/${contactId}`);
  redirect(`/dashboard/contacts/${contactId}`);
}

export async function deleteContactMethodAction(formData: FormData) {
  const contactId = requiredString(formData, "contact_id");
  const methodId = requiredString(formData, "method_id");

  const supabase = await createClient();
  const { error } = await supabase.from("contact_methods").delete().eq("id", methodId);

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/contacts/${contactId}`);
  redirect(`/dashboard/contacts/${contactId}`);
}

/**
 * Decision #7: mix_master_qc's RLS (owner/org_admin/division_manager
 * only) is the real gate — mix_master_qc_insert's trigger-set
 * organization_id enforces it is never raised as a plain permission-
 * matrix error, mirroring updateTaskAction/updateReleaseItemAction's
 * "surface the DB's own denial as-is" precedent.
 */
export async function markMixMasterDeliveredAction(formData: FormData) {
  const { organizationId, userId } = await requireActiveOrgAndUser();
  const contactId = requiredString(formData, "contact_id");
  const bookingId = requiredString(formData, "booking_id");
  const notes = optionalString(formData, "notes");

  const supabase = await createClient();
  const { error } = await supabase.from("mix_master_qc").upsert(
    {
      booking_id: bookingId,
      organization_id: organizationId,
      delivered_at: new Date().toISOString(),
      delivered_by: userId,
      notes,
    },
    { onConflict: "booking_id" },
  );

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/contacts/${contactId}`);
  redirect(`/dashboard/contacts/${contactId}`);
}

export async function clearMixMasterDeliveredAction(formData: FormData) {
  const contactId = requiredString(formData, "contact_id");
  const bookingId = requiredString(formData, "booking_id");

  const supabase = await createClient();
  const { error } = await supabase.from("mix_master_qc").delete().eq("booking_id", bookingId);

  if (error) throw new Error(error.message);

  revalidatePath(`/dashboard/contacts/${contactId}`);
  redirect(`/dashboard/contacts/${contactId}`);
}
