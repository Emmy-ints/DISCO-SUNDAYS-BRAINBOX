"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { recoverMfaAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function MfaRecoverPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    const formData = new FormData();
    formData.set("code", code);
    const result = await recoverMfaAction(formData);

    if (!result.ok) {
      setError(result.error);
      setLoading(false);
      return;
    }

    router.push("/dashboard/account/security?recovered=1");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recover account access</CardTitle>
        <CardDescription>
          Lost your authenticator app? Enter one of the recovery codes you saved when you set up
          MFA. Using a recovery code removes your current authenticator from your account — you
          can set up a new one right after.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code">Recovery code</Label>
            <Input
              id="code"
              name="code"
              autoComplete="off"
              placeholder="XXXXX-XXXXX"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={loading || !code}>
            {loading ? "Verifying…" : "Recover access"}
          </Button>
          <p className="text-sm text-muted-foreground">
            Not signed in?{" "}
            <Link href="/sign-in" className="hover:underline">
              Sign in
            </Link>{" "}
            first — recovery needs an active session, but not a completed MFA challenge.
          </p>
          <p className="text-sm text-muted-foreground">
            <Link href="/mfa/verify" className="hover:underline">
              Back to verification
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
