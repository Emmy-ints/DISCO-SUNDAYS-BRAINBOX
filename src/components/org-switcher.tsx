"use client";

import { useRef } from "react";
import { setActiveOrgAction } from "@/app/(dashboard)/actions";
import type { OrganizationMembership } from "@/lib/permissions/context";

export function OrgSwitcher({
  memberships,
  activeOrganizationId,
}: {
  memberships: OrganizationMembership[];
  activeOrganizationId: string | undefined;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  if (memberships.length <= 1) return null;

  return (
    <form ref={formRef} action={setActiveOrgAction}>
      <select
        name="orgId"
        defaultValue={activeOrganizationId}
        onChange={() => formRef.current?.requestSubmit()}
        aria-label="Active organization"
        className="h-8 rounded-md border border-input bg-background px-2 text-sm"
      >
        {memberships.map((m) => (
          <option key={m.organization_id} value={m.organization_id}>
            {m.organization.name}
          </option>
        ))}
      </select>
    </form>
  );
}
