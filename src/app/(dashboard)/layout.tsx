import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/permissions/context";
import { signOutAction } from "./actions";
import { Button } from "@/components/ui/button";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const context = await getUserContext();

  if (!context) {
    redirect("/sign-in");
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <span className="text-sm font-semibold tracking-tight">DISCO OS</span>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>{context.profile?.email ?? context.user.email}</span>
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main className="flex-1 bg-muted/20 p-6">{children}</main>
    </div>
  );
}
