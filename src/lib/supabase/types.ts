// AUTO-GENERATED — do not edit by hand.
// Regenerate with `mcp__Supabase__generate_typescript_types` (or the
// Supabase CLI equivalent) after every migration that changes the public
// schema, and commit the result in the same change as the migration.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_user_id: string | null
          after: Json | null
          before: Json | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          organization_id: string
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          organization_id: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      divisions: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          key: Database["public"]["Enums"]["division_key"]
          name: string
          organization_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          key: Database["public"]["Enums"]["division_key"]
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          key?: Database["public"]["Enums"]["division_key"]
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "divisions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          id: string
          invited_by: string | null
          organization_id: string
          role: Database["public"]["Enums"]["membership_role"]
          status: Database["public"]["Enums"]["membership_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mfa_recovery_codes: {
        Row: {
          code_hash: string
          created_at: string
          id: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          mfa_required_roles: Database["public"]["Enums"]["membership_role"][]
          name: string
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          mfa_required_roles?: Database["public"]["Enums"]["membership_role"][]
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          mfa_required_roles?: Database["public"]["Enums"]["membership_role"][]
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          full_name: string | null
          id: string
          mfa_reminder_snoozed_until: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          mfa_reminder_snoozed_until?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          mfa_reminder_snoozed_until?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_security_events: {
        Row: {
          created_at: string
          event: string
          id: string
          metadata: Json
          user_id: string
        }
        Insert: {
          created_at?: string
          event: string
          id?: string
          metadata?: Json
          user_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          metadata?: Json
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      clear_mfa_recovery_codes: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      create_organization: {
        Args: { p_name: string; p_slug: string }
        Returns: {
          created_at: string
          id: string
          mfa_required_roles: Database["public"]["Enums"]["membership_role"][]
          name: string
          slug: string
          updated_at: string
        }
      }
      generate_mfa_recovery_codes: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      get_mfa_recovery_code_counts: {
        Args: Record<PropertyKey, never>
        Returns: { remaining: number; total: number }[]
      }
      has_org_role: {
        Args: {
          p_org_id: string
          p_roles: Database["public"]["Enums"]["membership_role"][]
        }
        Returns: boolean
      }
      has_org_role_with_mfa: {
        Args: {
          p_org_id: string
          p_roles: Database["public"]["Enums"]["membership_role"][]
        }
        Returns: boolean
      }
      is_org_member: { Args: { p_org_id: string }; Returns: boolean }
      log_mfa_event: {
        Args: { p_event: string; p_metadata?: Json }
        Returns: undefined
      }
      redeem_mfa_recovery_code: { Args: { p_code: string }; Returns: boolean }
      session_aal: { Args: Record<PropertyKey, never>; Returns: string }
    }
    Enums: {
      division_key:
        | "recording_audio_production"
        | "artist_development_label_services"
        | "publishing_sync_licensing"
        | "radio_media"
        | "live_events_production"
        | "digital_media_content_technology"
      membership_role:
        | "owner"
        | "org_admin"
        | "division_manager"
        | "staff"
        | "finance"
        | "client"
      membership_status: "invited" | "active" | "suspended"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DefaultSchema = Database["public"]

export type Tables<
  T extends keyof DefaultSchema["Tables"],
> = DefaultSchema["Tables"][T]["Row"]

export type TablesInsert<
  T extends keyof DefaultSchema["Tables"],
> = DefaultSchema["Tables"][T]["Insert"]

export type TablesUpdate<
  T extends keyof DefaultSchema["Tables"],
> = DefaultSchema["Tables"][T]["Update"]

export type Enums<T extends keyof DefaultSchema["Enums"]> = DefaultSchema["Enums"][T]

export const Constants = {
  public: {
    Enums: {
      division_key: [
        "recording_audio_production",
        "artist_development_label_services",
        "publishing_sync_licensing",
        "radio_media",
        "live_events_production",
        "digital_media_content_technology",
      ],
      membership_role: [
        "owner",
        "org_admin",
        "division_manager",
        "staff",
        "finance",
        "client",
      ],
      membership_status: ["invited", "active", "suspended"],
    },
  },
} as const
