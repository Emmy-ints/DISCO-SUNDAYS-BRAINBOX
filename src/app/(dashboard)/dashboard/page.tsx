import { getUserContext } from "@/lib/permissions/context";
import { formatRoles } from "@/lib/permissions/roles";
import { createOrganizationAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function DashboardPage() {
  const context = await getUserContext();
  if (!context) return null;

  if (context.memberships.length === 0) {
    return (
      <div className="mx-auto max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>Create your organization</CardTitle>
            <CardDescription>
              You&apos;re not a member of any organization yet. Create one to get started —
              you&apos;ll be its owner.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createOrganizationAction} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="name">Organization name</Label>
                <Input id="name" name="name" required placeholder="Disco Sundays" />
              </div>
              <Button type="submit">Create organization</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const active = context.activeMembership;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {active && (
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{active.organization.name}</h1>
          <p className="text-sm text-muted-foreground">
            You are {formatRoles(active.role)} here. Division workspaces (studio, artist
            development, radio, events, digital media) are not built yet — see the feature
            register for what&apos;s planned next.
          </p>
        </div>
      )}

      {context.memberships.length > 1 && (
        <div>
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">
            All your organizations
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {context.memberships.map((membership) => (
              <Card
                key={membership.id}
                className={membership.organization_id === active?.organization_id ? "border-primary" : ""}
              >
                <CardHeader>
                  <CardTitle>{membership.organization.name}</CardTitle>
                  <CardDescription>{formatRoles(membership.role)}</CardDescription>
                </CardHeader>
                <CardFooter className="text-xs text-muted-foreground">
                  Member since {new Date(membership.created_at).toLocaleDateString()}
                </CardFooter>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
