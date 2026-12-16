import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canManageOrg } from "@/lib/permissions/roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const ACTION_LABELS: Record<string, string> = {
  insert: "created",
  update: "updated",
  delete: "deleted",
};

function describeAction(action: string): string {
  const [entity, verb] = action.split(".");
  return `${ACTION_LABELS[verb] ?? verb} a ${entity}`;
}

export default async function ActivityPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");
  // audit_log_select itself only allows owner/org_admin to read — this is
  // a UI convenience that mirrors that RLS policy exactly, not a separate
  // decision. See docs/DECISIONS_NEEDED.md and the Phase 1 permission
  // matrix for why audit_log stays owner/org_admin-only.
  if (!canManageOrg(active.role)) redirect("/dashboard");

  const supabase = await createClient();
  const { data: entries, error } = await supabase
    .from("audit_log")
    .select("*")
    .eq("organization_id", active.organization_id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw new Error(error.message);

  const actorIds = [
    ...new Set((entries ?? []).map((entry) => entry.actor_user_id).filter((id): id is string => !!id)),
  ];
  // No direct FK between audit_log.actor_user_id and profiles.id for
  // PostgREST to embed (same limitation as tasks.assignee_id and
  // comments.author_id) — two queries instead.
  const { data: actors } = actorIds.length
    ? await supabase.from("profiles").select("id, email, full_name").in("id", actorIds)
    : { data: [] as { id: string; email: string; full_name: string | null }[] };
  const actorById = new Map((actors ?? []).map((actor) => [actor.id, actor]));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Activity</CardTitle>
          <p className="text-sm text-muted-foreground">
            The last 100 recorded changes in this organization. Visible to owners and organization
            admins only.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {entries && entries.length > 0 ? (
            <ul className="divide-y">
              {entries.map((entry) => {
                const actor = entry.actor_user_id ? actorById.get(entry.actor_user_id) : null;
                return (
                  <li key={entry.id} className="flex items-center justify-between px-6 py-3 text-sm">
                    <span>
                      <span className="font-medium">{actor?.full_name || actor?.email || "System"}</span>{" "}
                      <span className="text-muted-foreground">{describeAction(entry.action)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(entry.created_at).toLocaleString()}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-muted-foreground">No activity yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
