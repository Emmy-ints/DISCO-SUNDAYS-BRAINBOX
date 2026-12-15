"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { slugify } from "@/lib/slug";
import { ACTIVE_ORG_COOKIE } from "@/lib/permissions/context";

export async function createOrganizationAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    throw new Error("Organization name is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_organization", {
    p_name: name,
    p_slug: slugify(name),
  });

  if (error) {
    throw new Error(error.message);
  }

  redirect("/dashboard");
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}

/**
 * Sets which organization the dashboard should treat as "current" for this
 * browser. This is a UI convenience only: the value is re-validated against
 * the caller's real memberships on every read (see getUserContext), so it
 * cannot be used to view or act on an organization the user doesn't belong
 * to — RLS enforces that regardless of what this cookie holds.
 */
export async function setActiveOrgAction(formData: FormData) {
  const orgId = String(formData.get("orgId") ?? "").trim();
  if (!orgId) {
    throw new Error("Organization id is required.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: membership } = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", user.id)
    .eq("organization_id", orgId)
    .eq("status", "active")
    .maybeSingle();

  if (!membership) {
    throw new Error("You are not a member of that organization.");
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORG_COOKIE, orgId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });

  redirect("/dashboard");
}
