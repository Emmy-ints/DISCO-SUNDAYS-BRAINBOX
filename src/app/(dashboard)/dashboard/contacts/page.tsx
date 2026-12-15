import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { createClient } from "@/lib/supabase/server";
import { canReadWriteContacts } from "@/lib/permissions/roles";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function ContactsPage() {
  const context = await getUserContext();
  if (!context) redirect("/sign-in");

  const active = context.activeMembership;
  if (!active) redirect("/dashboard");

  if (!canReadWriteContacts(active.role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-sm text-muted-foreground">
          Your role in {active.organization.name} doesn&apos;t have access to contacts.
        </p>
      </div>
    );
  }

  const supabase = await createClient();
  const { data: contacts, error } = await supabase
    .from("contacts")
    .select("id, display_name, company, created_at")
    .eq("organization_id", active.organization_id)
    .order("display_name");

  if (error) throw new Error(error.message);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Contacts</h1>
          <p className="text-sm text-muted-foreground">{active.organization.name}</p>
        </div>
        <Button asChild>
          <Link href="/dashboard/contacts/new">New contact</Link>
        </Button>
      </div>

      {contacts && contacts.length > 0 ? (
        <Card>
          <CardContent className="divide-y p-0">
            {contacts.map((contact) => (
              <Link
                key={contact.id}
                href={`/dashboard/contacts/${contact.id}`}
                className="flex items-center justify-between px-4 py-3 text-sm hover:bg-accent"
              >
                <span className="font-medium">{contact.display_name}</span>
                <span className="text-muted-foreground">{contact.company ?? ""}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No contacts yet</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Create your first contact to get started.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
