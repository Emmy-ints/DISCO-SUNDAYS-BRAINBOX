# Entity relationships — Phase 1 foundation

```mermaid
erDiagram
    auth_users ||--o| profiles : "has one"
    organizations ||--o{ memberships : "has many"
    auth_users ||--o{ memberships : "has many"
    organizations ||--o{ divisions : "has many (6, seeded)"
    organizations ||--o{ audit_log : "has many"

    organizations {
        uuid id PK
        text name
        text slug UK
    }
    profiles {
        uuid id PK "references auth.users(id)"
        text email
        text full_name
    }
    memberships {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        enum role "owner | org_admin | division_manager | staff | finance | client"
        enum status "invited | active | suspended"
    }
    divisions {
        uuid id PK
        uuid organization_id FK
        enum key "6 fixed division keys"
        boolean enabled "publishing_sync_licensing starts false"
    }
    audit_log {
        uuid id PK
        uuid organization_id FK
        uuid actor_user_id FK
        text action
        text entity_type
        jsonb before
        jsonb after
    }
```

Nothing below `organizations` exists yet for any specific division (studio
bookings, CRM contacts, radio schedules, events, finance, content) — those
tables are discovery items for later phases, not yet designed, pending the
business decisions in `docs/DECISIONS_NEEDED.md`.
