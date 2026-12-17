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
        ComputedFields: never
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
      booking_segments: {
        Row: {
          booking_id: string
          created_at: string
          duration_minutes: number | null
          id: string
          organization_id: string
          raw: NonNullable<Json>
          service_variation_name: string | null
          square_service_variation_id: string | null
          square_team_member_id: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          duration_minutes?: number | null
          id?: string
          organization_id: string
          raw?: NonNullable<Json>
          service_variation_name?: string | null
          square_service_variation_id?: string | null
          square_team_member_id?: string | null
        }
        Update: {
          booking_id?: string
          created_at?: string
          duration_minutes?: number | null
          id?: string
          organization_id?: string
          raw?: NonNullable<Json>
          service_variation_name?: string | null
          square_service_variation_id?: string | null
          square_team_member_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_segments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_segments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          contact_id: string | null
          created_at: string
          division_id: string | null
          id: string
          organization_id: string
          raw: NonNullable<Json>
          square_booking_id: string
          square_location_id: string | null
          starts_at: string | null
          status: string
          synced_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          created_at?: string
          division_id?: string | null
          id?: string
          organization_id: string
          raw?: NonNullable<Json>
          square_booking_id: string
          square_location_id?: string | null
          starts_at?: string | null
          status: string
          synced_at?: string
          updated_at?: string
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          division_id?: string | null
          id?: string
          organization_id?: string
          raw?: NonNullable<Json>
          square_booking_id?: string
          square_location_id?: string | null
          starts_at?: string | null
          status?: string
          synced_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string
          body: string
          contact_id: string | null
          created_at: string
          id: string
          organization_id: string
          project_id: string | null
          task_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          contact_id?: string | null
          created_at?: string
          id?: string
          organization_id: string
          project_id?: string | null
          task_id?: string | null
          updated_at?: string
        }
        Update: {
          author_id?: string
          body?: string
          contact_id?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          project_id?: string | null
          task_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_methods: {
        Row: {
          contact_id: string
          created_at: string
          id: string
          is_primary: boolean
          method_type: Database["public"]["Enums"]["contact_method_type"]
          organization_id: string
          value: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          id?: string
          is_primary?: boolean
          method_type: Database["public"]["Enums"]["contact_method_type"]
          organization_id: string
          value: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          id?: string
          is_primary?: boolean
          method_type?: Database["public"]["Enums"]["contact_method_type"]
          organization_id?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_methods_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_methods_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          company: string | null
          created_at: string
          created_by: string | null
          display_name: string
          id: string
          notes: string | null
          organization_id: string
          source: string | null
          square_customer_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          created_at?: string
          created_by?: string | null
          display_name: string
          id?: string
          notes?: string | null
          organization_id: string
          source?: string | null
          square_customer_id?: string | null
          updated_at?: string
        }
        Update: {
          company?: string | null
          created_at?: string
          created_by?: string | null
          display_name?: string
          id?: string
          notes?: string | null
          organization_id?: string
          source?: string | null
          square_customer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_organization_id_fkey"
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
        ComputedFields: never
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
          role: Database["public"]["Enums"]["membership_role"][]
          status: Database["public"]["Enums"]["membership_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role: Database["public"]["Enums"]["membership_role"][]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["membership_role"][]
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
        ComputedFields: never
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
      mix_master_qc: {
        Row: {
          booking_id: string
          created_at: string
          delivered_at: string | null
          delivered_by: string | null
          notes: string | null
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          delivered_at?: string | null
          delivered_by?: string | null
          notes?: string | null
          organization_id: string
          updated_at?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          delivered_at?: string | null
          delivered_by?: string | null
          notes?: string | null
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mix_master_qc_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mix_master_qc_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string | null
          body: string
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          organization_id: string
          read_at: string | null
          recipient_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          body: string
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          organization_id: string
          read_at?: string | null
          recipient_id: string
          type: string
        }
        Update: {
          actor_id?: string | null
          body?: string
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          organization_id?: string
          read_at?: string | null
          recipient_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
      payments: {
        Row: {
          amount_cents: number
          contact_id: string | null
          created_at: string
          currency: string
          id: string
          organization_id: string
          raw: NonNullable<Json>
          square_booking_id: string | null
          square_location_id: string | null
          square_order_id: string | null
          square_payment_id: string
          status: string
          synced_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          contact_id?: string | null
          created_at?: string
          currency: string
          id?: string
          organization_id: string
          raw?: NonNullable<Json>
          square_booking_id?: string | null
          square_location_id?: string | null
          square_order_id?: string | null
          square_payment_id: string
          status: string
          synced_at?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          contact_id?: string | null
          created_at?: string
          currency?: string
          id?: string
          organization_id?: string
          raw?: NonNullable<Json>
          square_booking_id?: string | null
          square_location_id?: string | null
          square_order_id?: string | null
          square_payment_id?: string
          status?: string
          synced_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
      projects: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          organization_id: string
          priority: Database["public"]["Enums"]["priority_level"]
          start_date: string | null
          status: Database["public"]["Enums"]["project_status"]
          target_completion_date: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          organization_id: string
          priority?: Database["public"]["Enums"]["priority_level"]
          start_date?: string | null
          status?: Database["public"]["Enums"]["project_status"]
          target_completion_date?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          organization_id?: string
          priority?: Database["public"]["Enums"]["priority_level"]
          start_date?: string | null
          status?: Database["public"]["Enums"]["project_status"]
          target_completion_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      release_programme_items: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          created_by: string | null
          description: string | null
          division_id: string | null
          id: string
          item_type: Database["public"]["Enums"]["release_item_type"]
          notes: string | null
          organization_id: string
          owner_user_id: string | null
          planned_at: string | null
          related_contact_id: string | null
          related_project_id: string | null
          status: Database["public"]["Enums"]["release_item_status"]
          target_platforms: string[]
          time_zone: string
          title: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          division_id?: string | null
          id?: string
          item_type: Database["public"]["Enums"]["release_item_type"]
          notes?: string | null
          organization_id: string
          owner_user_id?: string | null
          planned_at?: string | null
          related_contact_id?: string | null
          related_project_id?: string | null
          status?: Database["public"]["Enums"]["release_item_status"]
          target_platforms?: string[]
          time_zone?: string
          title: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          division_id?: string | null
          id?: string
          item_type?: Database["public"]["Enums"]["release_item_type"]
          notes?: string | null
          organization_id?: string
          owner_user_id?: string | null
          planned_at?: string | null
          related_contact_id?: string | null
          related_project_id?: string | null
          status?: Database["public"]["Enums"]["release_item_status"]
          target_platforms?: string[]
          time_zone?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "release_programme_items_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "release_programme_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "release_programme_items_related_contact_id_fkey"
            columns: ["related_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "release_programme_items_related_project_id_fkey"
            columns: ["related_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_reminders: {
        Row: {
          attempt_count: number
          cancelled_at: string | null
          created_at: string
          delivered_at: string | null
          entity_id: string
          entity_type: string
          fire_at: string
          id: string
          last_error: string | null
          organization_id: string
          recipient_id: string
          reminder_type: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          cancelled_at?: string | null
          created_at?: string
          delivered_at?: string | null
          entity_id: string
          entity_type: string
          fire_at: string
          id?: string
          last_error?: string | null
          organization_id: string
          recipient_id: string
          reminder_type: string
        }
        Update: {
          attempt_count?: number
          cancelled_at?: string | null
          created_at?: string
          delivered_at?: string | null
          entity_id?: string
          entity_type?: string
          fire_at?: string
          id?: string
          last_error?: string | null
          organization_id?: string
          recipient_id?: string
          reminder_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_reminders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      square_locations: {
        Row: {
          created_at: string
          id: string
          name: string
          organization_id: string
          raw: NonNullable<Json>
          square_location_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          organization_id: string
          raw?: NonNullable<Json>
          square_location_id: string
          status: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          raw?: NonNullable<Json>
          square_location_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "square_locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      square_webhook_events: {
        Row: {
          event_type: string
          id: string
          merchant_id: string
          organization_id: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          processing_error: string | null
          received_at: string
          square_event_id: string
        }
        ComputedFields: never
        Insert: {
          event_type: string
          id?: string
          merchant_id: string
          organization_id?: string | null
          payload: NonNullable<Json>
          processed_at?: string | null
          processing_error?: string | null
          received_at?: string
          square_event_id: string
        }
        Update: {
          event_type?: string
          id?: string
          merchant_id?: string
          organization_id?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          processing_error?: string | null
          received_at?: string
          square_event_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "square_webhook_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      task_dependencies: {
        Row: {
          created_at: string
          created_by: string | null
          depends_on_task_id: string
          id: string
          organization_id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          depends_on_task_id: string
          id?: string
          organization_id: string
          task_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          depends_on_task_id?: string
          id?: string
          organization_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_dependencies_depends_on_task_id_fkey"
            columns: ["depends_on_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_dependencies_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_dependencies_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          approval_required: boolean
          approved_at: string | null
          approved_by: string | null
          assignee_id: string | null
          blocked_reason: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_date: string | null
          id: string
          is_milestone: boolean
          organization_id: string
          priority: Database["public"]["Enums"]["priority_level"]
          progress: number
          project_id: string
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approval_required?: boolean
          approved_at?: string | null
          approved_by?: string | null
          assignee_id?: string | null
          blocked_reason?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          is_milestone?: boolean
          organization_id: string
          priority?: Database["public"]["Enums"]["priority_level"]
          progress?: number
          project_id: string
          status?: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          approval_required?: boolean
          approved_at?: string | null
          approved_by?: string | null
          assignee_id?: string | null
          blocked_reason?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          is_milestone?: boolean
          organization_id?: string
          priority?: Database["public"]["Enums"]["priority_level"]
          progress?: number
          project_id?: string
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      user_security_events: {
        Row: {
          created_at: string
          event: string
          id: string
          metadata: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: string
          metadata?: NonNullable<Json>
          user_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          metadata?: NonNullable<Json>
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
      compute_release_item_reminders: {
        Args: { p_item_id: string }
        Returns: undefined
      }
      compute_task_reminders: {
        Args: { p_task_id: string }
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
        SetofOptions: {
          from: "*"
          to: "organizations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      deliver_due_reminders: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      generate_mfa_recovery_codes: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      get_mfa_recovery_code_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          remaining: number
          total: number
        }[]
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
      contact_method_type: "email" | "phone" | "other"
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
        | "contractor"
        | "artist"
      membership_status: "invited" | "active" | "suspended"
      priority_level: "low" | "medium" | "high" | "urgent"
      project_status: "active" | "on_hold" | "completed" | "archived"
      release_item_status:
        | "draft"
        | "planned"
        | "awaiting_approval"
        | "scheduled"
        | "ready"
        | "published"
        | "postponed"
        | "cancelled"
      release_item_type:
        | "music_release"
        | "video_premiere"
        | "social_content"
        | "radio_programming"
        | "live_event"
        | "company_announcement"
      task_status: "todo" | "in_progress" | "done" | "cancelled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      contact_method_type: ["email", "phone", "other"],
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
        "contractor",
        "artist",
      ],
      membership_status: ["invited", "active", "suspended"],
      priority_level: ["low", "medium", "high", "urgent"],
      project_status: ["active", "on_hold", "completed", "archived"],
      release_item_status: [
        "draft",
        "planned",
        "awaiting_approval",
        "scheduled",
        "ready",
        "published",
        "postponed",
        "cancelled",
      ],
      release_item_type: [
        "music_release",
        "video_premiere",
        "social_content",
        "radio_programming",
        "live_event",
        "company_announcement",
      ],
      task_status: ["todo", "in_progress", "done", "cancelled"],
    },
  },
} as const
