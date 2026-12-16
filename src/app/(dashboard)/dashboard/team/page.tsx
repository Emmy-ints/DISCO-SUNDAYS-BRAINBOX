import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canManageOrg, ROLE_LABELS, type MembershipRole } from "@/lib/permissions/roles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  addMemberAction,
  reactivateMemberAction,
  removeMemberAction,
  suspendMemberAction,
  updateMemberRolesAction,
} from "./actions";

const ALL_ROLES = Object.keys(ROLE_LABELS) as MembershipRole[];

type MemberRow = {
  id: string;
  user_id: string;
  role: MembershipRole[];
  status: "invited" | "active" | "suspended";
};

/**
 * Decision #1/#2 (docs/DECISIONS_NEEDED.md): one organization, and a person
 * can hold more than one role at once. `memberships_insert`/`_update`/
 * `_delete` RLS (supabase/migrations/20261215100000_mfa.sql) already exist
 * and were already live-RLS-verified (docs/FEATURE_REGISTER.md listed this
 * as "Implemented & RLS-verified, no UI yet") — this page is that UI. Like
 * `/dashboard/divisions`, these policies check `has_org_role_with_mfa`, so
 * `canWrite` below mirrors that exactly (role check + AAL check), the same
 * fix divisions.spec.ts's run uncovered — applied here from the start.
 *
 * No `invited` → `active` acceptance flow exists yet: a new member becomes
 * `active` immediately when added (see actions.ts) — a default, not
 * confirmed business policy, same as every other "implemented as a
 * default" item in docs/DECISIONS_NEEDED.md.
 */
export default async function TeamPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  const supabase = await createClient();
  const [{ data: members, error: membersError }, { data: aal }] = await Promise.all([
    supabase
      .from("memberships")
      .select("id, user_id, role, status")
      .eq("organization_id", active.organization_id)
      .order("created_at"),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (membersError) throw new Error(membersError.message);

  const rows = (members ?? []) as MemberRow[];

  // No direct FK between memberships.user_id and profiles.id for PostgREST
  // to embed (same limitation as audit_log.actor_user_id, tasks.assignee_id
  // and comments.author_id elsewhere in this app) — two queries instead.
  const userIds = [...new Set(rows.map((member) => member.user_id))];
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("id, email, full_name").in("id", userIds)
    : { data: [] as { id: string; email: string; full_name: string | null }[] };
  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

  const canManageRole = canManageOrg(active.role);
  const mfaRequiredForRole = active.organization.mfa_required_roles.some((role) =>
    active.role.includes(role),
  );
  const mfaSatisfied = aal?.currentLevel === "aal2";
  const canWrite = canManageRole && (!mfaRequiredForRole || mfaSatisfied);
  const mfaBlocked = canManageRole && !canWrite;
  const canGrantOwner = active.role.includes("owner") && canWrite;
  const assignableRoles = canGrantOwner ? ALL_ROLES : ALL_ROLES.filter((role) => role !== "owner");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
        <p className="text-sm text-muted-foreground">{active.organization.name}</p>
      </div>

      {mfaBlocked ? (
        <p className="text-sm text-muted-foreground">
          Your role needs a completed MFA check to add, change, suspend or remove a team member.{" "}
          <Link href="/dashboard/account/security" className="underline">
            Set up or verify an authenticator app
          </Link>
          , then come back here.
        </p>
      ) : null}

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add a team member</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={addMemberAction} className="flex flex-col gap-4">
              <div>
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" required />
                <p className="mt-1 text-xs text-muted-foreground">
                  If they don&apos;t have an account yet, they&apos;ll get an email invite to set one up.
                </p>
              </div>
              <fieldset className="flex flex-col gap-1">
                <legend className="text-xs text-muted-foreground">Roles</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {assignableRoles.map((role) => (
                    <label key={role} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" name="role" value={role} />
                      {ROLE_LABELS[role]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Button type="submit" variant="outline" size="sm" className="self-start">
                Add member
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Members</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y">
            {rows.map((member) => {
              const isSelf = member.id === active.id;
              // `memberships_update`/`_delete` RLS don't special-case the
              // target row's own role — an org_admin can act on an owner's
              // membership today (a pre-existing gap, not introduced here;
              // see docs/DECISIONS_NEEDED.md). This app-layer check is a
              // defensive backstop only: it hides the buttons, it doesn't
              // close the gap at the database layer.
              const canActOnMember =
                canWrite && !isSelf && (!member.role.includes("owner") || active.role.includes("owner"));
              const profile = profileById.get(member.user_id);
              return (
                <li key={member.id} className="flex flex-col gap-2 px-6 py-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">
                        {profile?.full_name || profile?.email || member.user_id}
                        {isSelf ? " (you)" : ""}
                      </p>
                      {profile?.full_name ? (
                        <p className="text-xs text-muted-foreground">{profile.email}</p>
                      ) : null}
                    </div>
                    <span
                      className={
                        member.status === "active"
                          ? "text-xs text-muted-foreground"
                          : "text-xs text-destructive"
                      }
                    >
                      {member.status}
                    </span>
                  </div>

                  {canActOnMember ? (
                    <form action={updateMemberRolesAction} className="flex flex-wrap items-end gap-3">
                      <input type="hidden" name="membership_id" value={member.id} />
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {(member.role.includes("owner") ? ALL_ROLES : assignableRoles).map((role) => (
                          <label key={role} className="flex items-center gap-1.5 text-sm">
                            <input
                              type="checkbox"
                              name="role"
                              value={role}
                              defaultChecked={member.role.includes(role)}
                              disabled={role === "owner" && !canGrantOwner}
                            />
                            {ROLE_LABELS[role]}
                          </label>
                        ))}
                      </div>
                      <Button type="submit" variant="outline" size="sm">
                        Save roles
                      </Button>
                    </form>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {member.role.map((role) => ROLE_LABELS[role]).join(", ")}
                    </p>
                  )}

                  {canActOnMember ? (
                    <div className="flex gap-2">
                      {member.status === "active" ? (
                        <form action={suspendMemberAction}>
                          <input type="hidden" name="membership_id" value={member.id} />
                          <Button type="submit" variant="ghost" size="sm">
                            Suspend
                          </Button>
                        </form>
                      ) : (
                        <form action={reactivateMemberAction}>
                          <input type="hidden" name="membership_id" value={member.id} />
                          <Button type="submit" variant="ghost" size="sm">
                            Reactivate
                          </Button>
                        </form>
                      )}
                      <form action={removeMemberAction}>
                        <input type="hidden" name="membership_id" value={member.id} />
                        <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                          Remove
                        </Button>
                      </form>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
