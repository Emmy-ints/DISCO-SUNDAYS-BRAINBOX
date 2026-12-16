# Permission matrix

This is the build guide's baseline role set (Section 6), as implemented by
the Phase 1 foundation migration. It is a **starting default, not confirmed
business policy** — the business may rename, split, or add roles per
division as real workflows are specified. Any change here must be mirrored
in `supabase/migrations/` and re-verified per `docs/TESTING.md`.

| Role                | Implemented today                                                                 |
| -------------------- | ----------------------------------------------------------------------------------- |
| `owner`                | Full access to their organization(s): can rename/delete the org, manage all memberships including granting `owner`, toggle divisions. |
| `org_admin`             | Can manage memberships and divisions, **except** cannot grant or already-hold the `owner` role (prevents an admin self-escalating to owner). Cannot delete the organization. |
| `division_manager`      | Can read their organization's data (members, divisions). No division-specific tables exist yet to scope further. |
| `staff`                 | Can read their organization's data. Cannot manage memberships or divisions.        |
| `finance`               | Same as `staff` today — no financial tables exist yet to grant scoped access to.    |
| `client`                | Same as `staff` today — no client-portal sharing model exists yet; a client should **not** be given this role in a real organization until that model is built. |
| (signed out / `anon`)   | No access to any organization data. Can sign up, sign in, request a password reset. |

## What every role shares

- A user always sees and edits their **own** profile, and sees the profiles
  of people who share at least one active organization with them.
- A user always sees their **own** membership rows, even in an organization
  where they otherwise have no read access to anything else (so they always
  know what they belong to).
- `audit_log` is append-only: no role, including `owner`, can update or
  delete an entry through the API. Only `owner`/`org_admin` can read it.

## CRM contacts (Phase 2 slice 1)

Since `supabase/migrations/20261216090000_crm_contacts.sql`:

| Role | Contacts / contact methods |
| --- | --- |
| `owner`, `org_admin` | Read, create, edit, **delete** |
| `division_manager`, `staff`, `finance` | Read, create, edit — **cannot delete** |
| `client` | No access — CRM data is treated as internal until a client-portal sharing model exists (see "Open for later phases" below) |

This split is a default, not confirmed business policy — see decision #21
in `docs/DECISIONS_NEEDED.md`.

## Projects / tasks (Phase 2 slice 2)

Since `supabase/migrations/20261217090000_projects_tasks.sql`, the exact
same split as CRM contacts above:

| Role | Projects / tasks |
| --- | --- |
| `owner`, `org_admin` | Read, create, edit, **delete** |
| `division_manager`, `staff`, `finance` | Read, create, edit — **cannot delete** |
| `client` | No access |

A task always belongs to a project; visibility is org-wide (no
per-project membership/collaborator list yet — same model as contacts).
A default, not confirmed business policy — see decision #22 in
`docs/DECISIONS_NEEDED.md`.

## Comments (Phase 2 slice 3, part 1)

Since `supabase/migrations/20261218090000_comments.sql`. One shared table
for comments on contacts, projects and tasks; read/create role split
matches the commented-on entity (same split as above), but edit/delete
have their own, stricter rule:

| Role | Read / create a comment | Edit a comment | Delete a comment |
| --- | --- | --- | --- |
| `owner`, `org_admin`, `division_manager`, `staff`, `finance` | Yes | Only their own | Their own, **or** `owner`/`org_admin` can delete anyone's (moderation) |
| `client` | No access | — | — |

A default, not confirmed business policy — see decision #23 in
`docs/DECISIONS_NEEDED.md`.

## Notifications (Phase 2 slice 3, part 2)

Since `supabase/migrations/20261219090000_notifications.sql`. Not
role-based at all — purely recipient-scoped:

| Who | Read / mark read / delete a notification |
| --- | --- |
| The notification's own `recipient_id` | Yes |
| Anyone else, any role | No access |

Rows are created only by `SECURITY DEFINER` triggers (task assignment,
new comment on something you created) — no role, including `owner`, can
insert one directly. Which events trigger a notification is a default,
not confirmed business policy — see decision #24 in
`docs/DECISIONS_NEEDED.md`.

## Enforcement

Every rule above is a Postgres **Row Level Security** policy on the
underlying table (`supabase/migrations/20261215090000_foundation.sql`), not
an application-layer check — a direct REST or RPC call is bound by the same
rules as the app UI. See `docs/TESTING.md` for how each rule is verified.

### MFA step-up

Since `supabase/migrations/20261215100000_mfa.sql`, the mutations above
that are gated to `owner`/`org_admin` (organization rename/delete,
membership insert/update/delete, division toggle) additionally require the
session to be at AAL2 (a completed MFA challenge) **when the caller's role
is in that organization's `mfa_required_roles`** — `{owner, org_admin}` by
default, configurable per organization from Account Security. Reads and
sign-in are never gated by this. See `docs/MFA.md` for the full design and
why this default was chosen.

## Calendar (Phase 2 slice 3, part 3)

No new table or policy. `/dashboard/calendar` reads `tasks.due_date`
through the existing `tasks_select` RLS policy (every role except
`client` — see "Projects + tasks" above), so a `client` sees an empty
calendar, same as the projects/tasks list pages.

## Open for later phases

- Fine-grained scoping once division-specific tables exist (e.g. a
  `division_manager` should probably see only their division's records,
  not the whole organization — not yet meaningful with no division tables).
- A `client` portal sharing model (Section 25 of the build guide) — explicit
  per-record grants, not just an organization-wide role.
- Whether `finance` needs a sub-role split (view vs. approve vs. refund).
