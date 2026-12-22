export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      auth_events: {
        Row: {
          actor: string | null
          detail: Json
          event: string
          id: number
          occurred_at: string
        }
        Insert: {
          actor?: string | null
          detail?: Json
          event: string
          id?: never
          occurred_at?: string
        }
        Update: {
          actor?: string | null
          detail?: Json
          event?: string
          id?: never
          occurred_at?: string
        }
        Relationships: []
      }
      cities: {
        Row: {
          country_code: string
          created_at: string
          id: string
          is_active: boolean
          is_launch_city: boolean
          latitude: number | null
          longitude: number | null
          name: string
          search_terms: string | null
          slug: string
          sort_order: number
          state: string | null
          state_code: string | null
        }
        Insert: {
          country_code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          is_launch_city?: boolean
          latitude?: number | null
          longitude?: number | null
          name: string
          search_terms?: string | null
          slug: string
          sort_order?: number
          state?: string | null
          state_code?: string | null
        }
        Update: {
          country_code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          is_launch_city?: boolean
          latitude?: number | null
          longitude?: number | null
          name?: string
          search_terms?: string | null
          slug?: string
          sort_order?: number
          state?: string | null
          state_code?: string | null
        }
        Relationships: []
      }
      connections: {
        Row: {
          created_at: string
          ended_at: string | null
          ended_by: string | null
          id: string
          member_a: string
          member_a_read_at: string | null
          member_b: string
          member_b_read_at: string | null
        }
        Insert: {
          created_at?: string
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          member_a: string
          member_a_read_at?: string | null
          member_b: string
          member_b_read_at?: string | null
        }
        Update: {
          created_at?: string
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          member_a?: string
          member_a_read_at?: string | null
          member_b?: string
          member_b_read_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "connections_ended_by_fkey"
            columns: ["ended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connections_member_a_fkey"
            columns: ["member_a"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connections_member_b_fkey"
            columns: ["member_b"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      content_filter_terms: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          note: string | null
          pattern: string
          reason: Database["public"]["Enums"]["content_rejection_reason"]
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          note?: string | null
          pattern: string
          reason: Database["public"]["Enums"]["content_rejection_reason"]
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          note?: string | null
          pattern?: string
          reason?: Database["public"]["Enums"]["content_rejection_reason"]
        }
        Relationships: []
      }
      entitlements: {
        Row: {
          created_at: string
          description: string | null
          id: string
          key: string
          kind: Database["public"]["Enums"]["entitlement_kind"]
          tier: Database["public"]["Enums"]["membership_tier"]
          updated_at: string
          value: Json
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          key: string
          kind: Database["public"]["Enums"]["entitlement_kind"]
          tier: Database["public"]["Enums"]["membership_tier"]
          updated_at?: string
          value: Json
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          key?: string
          kind?: Database["public"]["Enums"]["entitlement_kind"]
          tier?: Database["public"]["Enums"]["membership_tier"]
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      languages: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          sort_order: number
        }
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      member_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_interests: {
        Row: {
          created_at: string
          from_id: string
          kind: Database["public"]["Enums"]["interest_kind"]
          to_id: string
        }
        Insert: {
          created_at?: string
          from_id: string
          kind: Database["public"]["Enums"]["interest_kind"]
          to_id: string
        }
        Update: {
          created_at?: string
          from_id?: string
          kind?: Database["public"]["Enums"]["interest_kind"]
          to_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_interests_from_id_fkey"
            columns: ["from_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_interests_to_id_fkey"
            columns: ["to_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_reports: {
        Row: {
          created_at: string
          description: string | null
          id: string
          reason_code: Database["public"]["Enums"]["report_reason"]
          reported_id: string
          reporter_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["report_status"]
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          reason_code?: Database["public"]["Enums"]["report_reason"]
          reported_id: string
          reporter_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["report_status"]
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          reason_code?: Database["public"]["Enums"]["report_reason"]
          reported_id?: string
          reporter_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["report_status"]
        }
        Relationships: [
          {
            foreignKeyName: "member_reports_reported_id_fkey"
            columns: ["reported_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_reports_archive: {
        Row: {
          archived_at: string
          archived_for: string | null
          created_at: string | null
          description: string | null
          id: string
          reason_code: string | null
          reported_id: string | null
          reporter_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string | null
        }
        Insert: {
          archived_at?: string
          archived_for?: string | null
          created_at?: string | null
          description?: string | null
          id: string
          reason_code?: string | null
          reported_id?: string | null
          reporter_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string | null
        }
        Update: {
          archived_at?: string
          archived_for?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          reason_code?: string | null
          reported_id?: string | null
          reporter_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string | null
        }
        Relationships: []
      }
      member_reverts: {
        Row: {
          created_at: string
          id: string
          profile_id: string
          reverted_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          profile_id: string
          reverted_id: string
        }
        Update: {
          created_at?: string
          id?: string
          profile_id?: string
          reverted_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_reverts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_reverts_reverted_id_fkey"
            columns: ["reverted_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      membership_plans: {
        Row: {
          code: string
          created_at: string
          currency: string
          description: string | null
          id: string
          intro_period_months: number | null
          intro_price_paise: number | null
          is_active: boolean
          is_recurring: boolean
          name: string
          period_months: number
          play_intro_product_id: string | null
          play_product_id: string | null
          price_paise: number
          sort_order: number
          tier: Database["public"]["Enums"]["membership_tier"]
        }
        Insert: {
          code: string
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          intro_period_months?: number | null
          intro_price_paise?: number | null
          is_active?: boolean
          is_recurring?: boolean
          name: string
          period_months: number
          play_intro_product_id?: string | null
          play_product_id?: string | null
          price_paise: number
          sort_order?: number
          tier?: Database["public"]["Enums"]["membership_tier"]
        }
        Update: {
          code?: string
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          intro_period_months?: number | null
          intro_price_paise?: number | null
          is_active?: boolean
          is_recurring?: boolean
          name?: string
          period_months?: number
          play_intro_product_id?: string | null
          play_product_id?: string | null
          price_paise?: number
          sort_order?: number
          tier?: Database["public"]["Enums"]["membership_tier"]
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          connection_id: string
          created_at: string
          id: string
          sender_id: string
        }
        Insert: {
          body: string
          connection_id: string
          created_at?: string
          id?: string
          sender_id: string
        }
        Update: {
          body?: string
          connection_id?: string
          created_at?: string
          id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_actions: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          id: string
          note: string | null
          report_id: string | null
          target_id: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          id?: string
          note?: string | null
          report_id?: string | null
          target_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          id?: string
          note?: string | null
          report_id?: string | null
          target_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "moderation_actions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "member_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_actions_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_deliveries: {
        Row: {
          attempts: number
          claimed_at: string
          completed_at: string | null
          digest_date: string
          failure_reason: string | null
          id: number
          interests_notified: number | null
          kind: string
          matches_notified: number | null
          profile_id: string
          provider_message_id: string | null
          status: string
          unread_notified: number | null
        }
        Insert: {
          attempts?: number
          claimed_at?: string
          completed_at?: string | null
          digest_date: string
          failure_reason?: string | null
          id?: never
          interests_notified?: number | null
          kind: string
          matches_notified?: number | null
          profile_id: string
          provider_message_id?: string | null
          status?: string
          unread_notified?: number | null
        }
        Update: {
          attempts?: number
          claimed_at?: string
          completed_at?: string | null
          digest_date?: string
          failure_reason?: string | null
          id?: never
          interests_notified?: number | null
          kind?: string
          matches_notified?: number | null
          profile_id?: string
          provider_message_id?: string | null
          status?: string
          unread_notified?: number | null
        }
        Relationships: []
      }
      notification_settings: {
        Row: {
          activity_digest: boolean | null
          digest_prompt_dismissed_at: string | null
          moderation_reminder: boolean | null
          profile_id: string
          updated_at: string
        }
        Insert: {
          activity_digest?: boolean | null
          digest_prompt_dismissed_at?: string | null
          profile_id: string
          updated_at?: string
        }
        Update: {
          activity_digest?: boolean | null
          digest_prompt_dismissed_at?: string | null
          profile_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      ops_config: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      payment_events: {
        Row: {
          event_type: string
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_event_id: string
          received_at: string
        }
        Insert: {
          event_type: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_event_id: string
          received_at?: string
        }
        Update: {
          event_type?: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_event_id?: string
          received_at?: string
        }
        Relationships: []
      }
      payment_revocations: {
        Row: {
          amount_paise: number | null
          id: string
          kind: string
          payment_id: string
          previous_period_end: string | null
          profile_id: string
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_order_id: string | null
          provider_reversal_id: string | null
          reason: string | null
          resulting_period_end: string | null
          revoked_at: string
        }
        Insert: {
          amount_paise?: number | null
          id?: string
          kind: string
          payment_id: string
          previous_period_end?: string | null
          profile_id: string
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_order_id?: string | null
          provider_reversal_id?: string | null
          reason?: string | null
          resulting_period_end?: string | null
          revoked_at?: string
        }
        Update: {
          amount_paise?: number | null
          id?: string
          kind?: string
          payment_id?: string
          previous_period_end?: string | null
          profile_id?: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_order_id?: string | null
          provider_reversal_id?: string | null
          reason?: string | null
          resulting_period_end?: string | null
          revoked_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_revocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_revocations_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          acknowledged_at: string | null
          amount_paise: number
          created_at: string
          currency: string
          failed_at: string | null
          id: string
          intro_offer_applied: boolean
          live_mode: boolean | null
          paid_at: string | null
          plan_id: string
          profile_id: string
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_order_id: string | null
          provider_payment_id: string | null
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
        }
        Insert: {
          acknowledged_at?: string | null
          amount_paise: number
          created_at?: string
          currency?: string
          failed_at?: string | null
          id?: string
          intro_offer_applied?: boolean
          live_mode?: boolean | null
          paid_at?: string | null
          plan_id: string
          profile_id: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_order_id?: string | null
          provider_payment_id?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          amount_paise?: number
          created_at?: string
          currency?: string
          failed_at?: string | null
          id?: string
          intro_offer_applied?: boolean
          live_mode?: boolean | null
          paid_at?: string | null
          plan_id?: string
          profile_id?: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_order_id?: string | null
          provider_payment_id?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "membership_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_otp_requests: {
        Row: {
          attempts: number
          expires_at: string
          id: string
          phone_number: string
          profile_id: string
          requested_at: string
          resends: number
          sent_at: string | null
          status: string
          verified_at: string | null
        }
        Insert: {
          attempts?: number
          expires_at: string
          id?: string
          phone_number: string
          profile_id: string
          requested_at?: string
          resends?: number
          sent_at?: string | null
          status?: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          expires_at?: string
          id?: string
          phone_number?: string
          profile_id?: string
          requested_at?: string
          resends?: number
          sent_at?: string | null
          status?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      product_events: {
        Row: {
          actor: string | null
          amount_paise: number | null
          event: string
          id: number
          intro_offer_applied: boolean | null
          occurred_at: string
          plan_code: string | null
          platform: string | null
        }
        Insert: {
          actor?: string | null
          amount_paise?: number | null
          event: string
          id?: never
          intro_offer_applied?: boolean | null
          occurred_at?: string
          plan_code?: string | null
          platform?: string | null
        }
        Update: {
          actor?: string | null
          amount_paise?: number | null
          event?: string
          id?: never
          intro_offer_applied?: boolean | null
          occurred_at?: string
          plan_code?: string | null
          platform?: string | null
        }
        Relationships: []
      }
      profile_languages: {
        Row: {
          created_at: string
          language_id: string
          profile_id: string
        }
        Insert: {
          created_at?: string
          language_id: string
          profile_id: string
        }
        Update: {
          created_at?: string
          language_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_languages_language_id_fkey"
            columns: ["language_id"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_languages_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_photos: {
        Row: {
          created_at: string
          id: string
          moderated_at: string | null
          moderated_by: string | null
          moderation_state: Database["public"]["Enums"]["photo_moderation_state"]
          position: number
          profile_id: string
          rejection_reason:
            | Database["public"]["Enums"]["photo_rejection_reason"]
            | null
          storage_path: string
        }
        Insert: {
          created_at?: string
          id?: string
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_state?: Database["public"]["Enums"]["photo_moderation_state"]
          position?: number
          profile_id: string
          rejection_reason?:
            | Database["public"]["Enums"]["photo_rejection_reason"]
            | null
          storage_path: string
        }
        Update: {
          created_at?: string
          id?: string
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_state?: Database["public"]["Enums"]["photo_moderation_state"]
          position?: number
          profile_id?: string
          rejection_reason?:
            | Database["public"]["Enums"]["photo_rejection_reason"]
            | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_photos_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_kind: Database["public"]["Enums"]["account_kind"]
          about: string | null
          city_id: string | null
          connections_seen_at: string | null
          created_at: string
          date_of_birth: string | null
          discovery_reach: Database["public"]["Enums"]["discovery_reach"]
          expanded_eligibility_acknowledged_at: string | null
          first_name: string | null
          gender: Database["public"]["Enums"]["gender"] | null
          id: string
          languages_undisclosed: boolean
          legal_accepted_at: string | null
          legal_version_accepted: string | null
          looking_for: string | null
          onboarding_stage: Database["public"]["Enums"]["onboarding_stage"]
          open_to_never_married: boolean | null
          other_city: string | null
          photo_visibility: Database["public"]["Enums"]["photo_visibility"]
          phone_number: string | null
          phone_verified_at: string | null
          phone_verified_via: string | null
          profile_prompt_dismissed_at: string | null
          relationship_status:
            | Database["public"]["Enums"]["relationship_status"]
            | null
          religion: Database["public"]["Enums"]["religion"] | null
          seeking: Database["public"]["Enums"]["gender"][] | null
          suspended_at: string | null
          suspended_by: string | null
          suspension_reason: string | null
          ui_locale: string
          updated_at: string
        }
        Insert: {
          account_kind?: Database["public"]["Enums"]["account_kind"]
          about?: string | null
          city_id?: string | null
          connections_seen_at?: string | null
          created_at?: string
          date_of_birth?: string | null
          discovery_reach?: Database["public"]["Enums"]["discovery_reach"]
          expanded_eligibility_acknowledged_at?: string | null
          first_name?: string | null
          gender?: Database["public"]["Enums"]["gender"] | null
          id: string
          languages_undisclosed?: boolean
          legal_accepted_at?: string | null
          legal_version_accepted?: string | null
          looking_for?: string | null
          onboarding_stage?: Database["public"]["Enums"]["onboarding_stage"]
          open_to_never_married?: boolean | null
          other_city?: string | null
          photo_visibility?: Database["public"]["Enums"]["photo_visibility"]
          phone_number?: string | null
          phone_verified_at?: string | null
          phone_verified_via?: string | null
          profile_prompt_dismissed_at?: string | null
          relationship_status?:
            | Database["public"]["Enums"]["relationship_status"]
            | null
          religion?: Database["public"]["Enums"]["religion"] | null
          seeking?: Database["public"]["Enums"]["gender"][] | null
          suspended_at?: string | null
          suspended_by?: string | null
          suspension_reason?: string | null
          ui_locale?: string
          updated_at?: string
        }
        Update: {
          account_kind?: Database["public"]["Enums"]["account_kind"]
          about?: string | null
          city_id?: string | null
          connections_seen_at?: string | null
          created_at?: string
          date_of_birth?: string | null
          discovery_reach?: Database["public"]["Enums"]["discovery_reach"]
          expanded_eligibility_acknowledged_at?: string | null
          first_name?: string | null
          gender?: Database["public"]["Enums"]["gender"] | null
          id?: string
          languages_undisclosed?: boolean
          legal_accepted_at?: string | null
          legal_version_accepted?: string | null
          looking_for?: string | null
          onboarding_stage?: Database["public"]["Enums"]["onboarding_stage"]
          open_to_never_married?: boolean | null
          other_city?: string | null
          photo_visibility?: Database["public"]["Enums"]["photo_visibility"]
          phone_number?: string | null
          phone_verified_at?: string | null
          phone_verified_via?: string | null
          profile_prompt_dismissed_at?: string | null
          relationship_status?:
            | Database["public"]["Enums"]["relationship_status"]
            | null
          religion?: Database["public"]["Enums"]["religion"] | null
          seeking?: Database["public"]["Enums"]["gender"][] | null
          suspended_at?: string | null
          suspended_by?: string | null
          suspension_reason?: string | null
          ui_locale?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          cancel_at: string | null
          cancelled_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          ended_at: string | null
          id: string
          is_introductory: boolean
          periods_billed: number
          plan_id: string
          profile_id: string
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_subscription_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
        }
        Insert: {
          cancel_at?: string | null
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          ended_at?: string | null
          id?: string
          is_introductory?: boolean
          periods_billed?: number
          plan_id: string
          profile_id: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_subscription_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
        }
        Update: {
          cancel_at?: string | null
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          ended_at?: string | null
          id?: string
          is_introductory?: boolean
          periods_billed?: number
          plan_id?: string
          profile_id?: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_subscription_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "membership_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist: {
        Row: {
          city: string
          created_at: string
          email: string
          id: string
          list: string
          name: string
        }
        Insert: {
          city: string
          created_at?: string
          email: string
          id?: string
          list?: string
          name: string
        }
        Update: {
          city?: string
          created_at?: string
          email?: string
          id?: string
          list?: string
          name?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      account_kind_counts: {
        Args: never
        Returns: {
          account_kind: Database["public"]["Enums"]["account_kind"]
          profiles: number
        }[]
      }
      activity_summary: {
        Args: never
        Returns: {
          connections_needing_attention: number
          new_connections: number
          unread_conversations: number
        }[]
      }
      admin_beta_activate_reward: { Args: { p_reward: string }; Returns: Json }
      admin_beta_announce: {
        Args: { p_body: string; p_publish?: boolean; p_title: string }
        Returns: string
      }
      admin_beta_announcements: {
        Args: never
        Returns: {
          body: string
          created_at: string
          id: string
          published_at: string
          title: string
        }[]
      }
      admin_beta_record_play_optin_count: {
        Args: { p_count?: number | null }
        Returns: Json
      }
      admin_beta_review_evidence: {
        Args: { p_participants: string[]; p_reviewed?: boolean }
        Returns: number
      }
      admin_beta_feedback: {
        Args: {
          p_filter?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: {
          admin_response: string
          category: string
          description: string
          first_name: string
          id: string
          kind: string
          participant_id: string
          profile_id: string
          responded_at: string
          screenshot_path: string
          severity: string
          submitted_at: string
          submitted_on: string
          total_count: number
        }[]
      }
      admin_beta_mark_invited: {
        Args: { p_invited?: boolean; p_participants: string[] }
        Returns: number
      }
      admin_beta_overview: { Args: never; Returns: Json }
      admin_beta_participants: {
        Args: {
          p_filter?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_source?: string
        }
        Returns: {
          account_created_at: string
          admin_note: string
          enrolment_self_reported_at: string
          evidence_reviewed_at: string
          first_name: string
          id: string
          install_self_reported_at: string
          invited_at: string
          play_email: string
          profile_id: string
          recruitment_source: string
          registered_at: string
          state: Json
          testing_start_source: string
          testing_started_on: string
          total_count: number
          withdrawn_at: string
          withdrawn_source: string
        }[]
      }
      admin_beta_play_emails: {
        Args: { p_only_uninvited?: boolean }
        Returns: {
          invited_at: string
          play_email: string
          registered_at: string
        }[]
      }
      admin_beta_respond: {
        Args: { p_feedback: string; p_response: string }
        Returns: undefined
      }
      admin_beta_review_reward: {
        Args: { p_decision: string; p_note?: string; p_participant: string }
        Returns: Json
      }
      admin_beta_set_announcement_published: {
        Args: { p_announcement: string; p_published: boolean }
        Returns: undefined
      }
      admin_beta_set_note: {
        Args: { p_note: string; p_participant: string }
        Returns: undefined
      }
      admin_beta_set_status: { Args: { p_status: string }; Returns: Json }
      admin_beta_set_withdrawn: {
        Args: { p_note?: string; p_participant: string; p_withdrawn: boolean }
        Returns: Json
      }
      admin_beta_set_testing_start: {
        Args: { p_date: string; p_note?: string; p_participant: string }
        Returns: Json
      }
      admin_beta_update_campaign: { Args: { p_patch: Json }; Returns: Json }
      beta_my_announcements: {
        Args: never
        Returns: {
          body: string
          id: string
          published_at: string
          title: string
        }[]
      }
      beta_my_feedback: {
        Args: never
        Returns: {
          admin_response: string
          category: string
          description: string
          id: string
          kind: string
          responded_at: string
          screenshot_path: string
          severity: string
          submitted_at: string
          submitted_on: string
        }[]
      }
      beta_my_status: { Args: never; Returns: Json }
      beta_public_campaign: {
        Args: never
        Returns: {
          description: string
          final_feedback_deadline: string
          final_feedback_required: boolean
          id: string
          min_interim_feedback_days: number
          min_testing_days: number
          name: string
          participant_limit: number
          phase: string
          registration_closes_at: string
          registration_opens_at: string
          reward_months: number
          slug: string
          spaces_left: number
          status: string
          terms_version: string
          testing_start_deadline: string
        }[]
      }
      beta_register: {
        Args: {
          p_adult: boolean
          p_android: boolean
          p_india: boolean
          p_play_email: string
          p_source?: string
          p_terms_version: string
        }
        Returns: string
      }
      beta_report_step: { Args: { p_step: string }; Returns: Json }
      beta_withdraw: { Args: { p_confirm?: boolean }; Returns: Json }
      beta_submit_feedback: {
        Args: {
          p_category: string
          p_description: string
          p_kind: string
          p_screenshot_path?: string
          p_severity?: string
        }
        Returns: string
      }
      admin_dismiss_report: {
        Args: { p_note?: string; p_report: string }
        Returns: undefined
      }
      admin_list_archived_reports: {
        Args: never
        Returns: {
          archived_at: string
          archived_for: string
          created_at: string
          description: string
          id: string
          is_child_safety: boolean
          reason_code: string
          reported_id: string
          reporter_id: string
          reviewed_at: string
          status: string
        }[]
      }
      admin_list_reports: {
        Args: { p_filter?: string }
        Returns: {
          created_at: string
          description: string
          id: string
          is_child_safety: boolean
          reason_code: Database["public"]["Enums"]["report_reason"]
          reported_id: string
          reported_name: string
          reported_suspended_at: string
          reporter_id: string
          reporter_name: string
          reports_against_reported: number
          reviewed_at: string
          status: Database["public"]["Enums"]["report_status"]
        }[]
      }
      admin_restore_member: {
        Args: { p_note?: string; p_profile: string }
        Returns: undefined
      }
      admin_suspend_member: {
        Args: { p_profile: string; p_reason?: string; p_report?: string }
        Returns: undefined
      }
      approve_photo: { Args: { photo_id: string }; Returns: boolean }
      attach_provider_order: {
        Args: { p_order_id: string; p_payment: string }
        Returns: undefined
      }
      begin_payment: {
        Args: {
          p_live_mode?: boolean
          p_plan_code: string
          p_profile: string
          p_provider?: Database["public"]["Enums"]["payment_provider"]
        }
        Returns: {
          amount_paise: number
          currency: string
          intro_applies: boolean
          payment_id: string
          period_months: number
          plan_name: string
        }[]
      }
      begin_phone_otp: {
        Args: { p_phone: string; p_profile: string; p_resend?: boolean }
        Returns: {
          outcome: string
          request_id: string
          retry_after_seconds: number
        }[]
      }
      city_coverage: {
        Args: never
        Returns: {
          city_count: number
          state_count: number
        }[]
      }
      claim_payment_event: {
        Args: {
          p_event_id: string
          p_event_type: string
          p_provider?: Database["public"]["Enums"]["payment_provider"]
        }
        Returns: boolean
      }
      claim_phone_otp_attempt: {
        Args: { p_profile: string }
        Returns: {
          outcome: string
          phone_number: string
          request_id: string
        }[]
      }
      complete_phone_otp: {
        Args: { p_phone: string; p_profile: string; p_request: string }
        Returns: string
      }
      confirm_phone_otp_send: {
        Args: { p_profile: string; p_sent: boolean }
        Returns: string
      }
      delete_my_account: { Args: never; Returns: undefined }
      disclosed_religion: {
        Args: { p_religion: Database["public"]["Enums"]["religion"] }
        Returns: Database["public"]["Enums"]["religion"]
      }
      discover_members: {
        Args: {
          city_ids?: string[]
          language_ids?: string[]
          max_age?: number
          max_results?: number
          min_age?: number
          page_offset?: number
          relationship_statuses?: Database["public"]["Enums"]["relationship_status"][]
          religions?: Database["public"]["Enums"]["religion"][]
        }
        Returns: Database["public"]["CompositeTypes"]["member_card"][]
        SetofOptions: {
          from: "*"
          to: "member_card"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      express_interest: {
        Args: {
          decision?: Database["public"]["Enums"]["interest_kind"]
          target_id: string
        }
        Returns: string
      }
      expanded_eligibility_active: { Args: never; Returns: boolean }
      genders_are_compatible: {
        Args: {
          candidate_gender: Database["public"]["Enums"]["gender"]
          candidate_seeking: Database["public"]["Enums"]["gender"][]
          viewer_gender: Database["public"]["Enums"]["gender"]
          viewer_seeking: Database["public"]["Enums"]["gender"][]
        }
        Returns: boolean
      }
      has_active_premium: { Args: { p_profile: string }; Returns: boolean }
      home_summary: {
        Args: never
        Returns: {
          interests_received: number
          introductions: number
          new_connections: number
          unread_conversations: number
        }[]
      }
      interests_received_count: { Args: never; Returns: number }
      intro_offer_used: { Args: { p_profile: string }; Returns: boolean }
      is_moderator: { Args: never; Returns: boolean }
      is_suspended: { Args: { p_profile?: string }; Returns: boolean }
      mark_connections_seen: { Args: never; Returns: undefined }
      mark_conversation_read: {
        Args: { connection_id: string }
        Returns: undefined
      }
      member_photos: {
        Args: { member_id: string }
        Returns: {
          photo_position: number
          storage_path: string
        }[]
      }
      member_profile: {
        Args: { member_id: string }
        Returns: Database["public"]["CompositeTypes"]["member_card"][]
        SetofOptions: {
          from: "*"
          to: "member_card"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      membership_catalogue: {
        Args: never
        Returns: {
          code: string
          currency: string
          description: string
          intro_applies: boolean
          name: string
          period_months: number
          price_paise: number
          standard_price_paise: number
        }[]
      }
      my_conversations: {
        Args: never
        Returns: Database["public"]["CompositeTypes"]["conversation_row"][]
        SetofOptions: {
          from: "*"
          to: "conversation_row"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_membership: { Args: never; Returns: Json }
      my_membership_for: { Args: { p_profile: string }; Returns: Json }
      my_payments: {
        Args: never
        Returns: {
          amount_paise: number
          created_at: string
          currency: string
          id: string
          intro_offer_applied: boolean
          paid_at: string
          period_months: number
          plan_name: string
          status: Database["public"]["Enums"]["payment_status"]
        }[]
      }
      my_photos: {
        Args: never
        Returns: {
          id: string
          moderated_at: string
          moderation_state: Database["public"]["Enums"]["photo_moderation_state"]
          photo_position: number
          rejection_reason: Database["public"]["Enums"]["photo_rejection_reason"]
          storage_path: string
        }[]
      }
      normalise_for_screening: { Args: { input: string }; Returns: string }
      ops_setting: {
        Args: { fallback: number; setting_key: string }
        Returns: number
      }
      may_meet: { Args: { other: string }; Returns: boolean }
      not_blocked: { Args: { other: string }; Returns: boolean }
      payments_live_enabled: { Args: never; Returns: boolean }
      phone_is_verified: {
        Args: { verified_at: string; verified_via: string }
        Returns: boolean
      }
      phone_otp_capacity: { Args: never; Returns: Json }
      photo_is_publishable: { Args: { object_name: string }; Returns: boolean }
      photo_review_counts: {
        Args: never
        Returns: {
          grandfathered: number
          pending: number
          rejected: number
        }[]
      }
      photo_review_queue: {
        Args: { include_grandfathered?: boolean; max_results?: number }
        Returns: {
          first_name: string
          id: string
          moderation_state: Database["public"]["Enums"]["photo_moderation_state"]
          photo_position: number
          profile_id: string
          storage_path: string
          uploaded_at: string
        }[]
      }
      record_auth_event: {
        Args: {
          event_name: string
          masked_identifier?: string
          reason?: string
        }
        Returns: undefined
      }
      record_discovery_view: { Args: never; Returns: undefined }
      record_phone_event: {
        Args: {
          event_name: string
          masked_number?: string
          p_profile?: string
          reason?: string
        }
        Returns: undefined
      }
      record_phone_otp_send: {
        Args: { p_request: string; p_sent: boolean }
        Returns: undefined
      }
      record_product_event: {
        Args: {
          amount_paise?: number
          event_name: string
          intro_offer_applied?: boolean
          plan_code?: string
          platform?: string
        }
        Returns: undefined
      }
      record_profile_view: { Args: never; Returns: undefined }
      record_session_open: {
        Args: { p_platform?: string }
        Returns: undefined
      }
      reject_photo: {
        Args: {
          photo_id: string
          reason: Database["public"]["Enums"]["photo_rejection_reason"]
        }
        Returns: boolean
      }
      report_and_block_member: {
        Args: {
          p_details?: string
          p_reason: Database["public"]["Enums"]["report_reason"]
          p_target: string
        }
        Returns: undefined
      }
      revert_last_pass: { Args: never; Returns: string }
      reverts_remaining: { Args: never; Returns: number }
      revoke_payment: {
        Args: {
          p_amount_paise?: number
          p_kind: string
          p_order_id: string
          p_provider: Database["public"]["Enums"]["payment_provider"]
          p_reason?: string
          p_reversal_id?: string
          p_status?: Database["public"]["Enums"]["payment_status"]
        }
        Returns: Json
      }
      screen_text: {
        Args: { input: string }
        Returns: Database["public"]["Enums"]["content_rejection_reason"]
      }
      search_cities: {
        Args: { max_results?: number; query: string }
        Returns: {
          id: string
          is_launch_city: boolean
          name: string
          state: string
          state_code: string
        }[]
      }
      settle_payment: {
        Args: {
          p_live_mode?: boolean
          p_order_id: string
          p_provider: Database["public"]["Enums"]["payment_provider"]
          p_provider_payment_id: string
          p_status: Database["public"]["Enums"]["payment_status"]
        }
        Returns: Json
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      discovery_availability: {
        Args: {
          city_ids?: string[]
          language_ids?: string[]
          max_age?: number
          min_age?: number
          relationship_statuses?: Database["public"]["Enums"]["relationship_status"][]
          religions?: Database["public"]["Enums"]["religion"][]
        }
        Returns: {
          elsewhere: number
          in_city: number
          in_state: number
        }[]
      }
      dismiss_digest_prompt: { Args: never; Returns: undefined }
      set_activity_digest: { Args: { p_wanted: boolean }; Returns: undefined }
      unsubscribe_by_token: { Args: { p_token: string }; Returns: boolean }
      visible_photo_count: { Args: { member: string }; Returns: number }
      visible_photo_path: { Args: { member: string }; Returns: string }
    }
    Enums: {
      account_kind: "member" | "demonstration"
      content_rejection_reason:
        | "contact_details"
        | "external_link"
        | "sexual_solicitation"
        | "abuse"
        | "prohibited"
      discovery_reach: "city" | "state" | "country"
      entitlement_kind: "boolean" | "number"
      gender: "woman" | "man" | "non_binary" | "prefer_not_to_say"
      interest_kind: "interested" | "passed"
      membership_tier: "free" | "premium"
      onboarding_stage:
        | "authenticated"
        | "phone_verified"
        | "onboarding_started"
        | "onboarding_completed"
      payment_provider:
        | "none"
        | "razorpay"
        | "stripe"
        | "apple_app_store"
        | "google_play"
      payment_status:
        | "created"
        | "authorized"
        | "paid"
        | "failed"
        | "cancelled"
        | "refunded"
        | "partially_refunded"
      photo_moderation_state:
        | "pending"
        | "approved"
        | "rejected"
        | "grandfathered"
      photo_rejection_reason:
        | "no_person"
        | "multiple_people"
        | "not_the_member"
        | "explicit"
        | "contact_details"
        | "unclear"
        | "other"
      photo_visibility: "eligible_members" | "connections_only"
      relationship_status:
        | "divorced"
        | "never_married"
        | "separated"
        | "widowed"
      religion:
        | "hindu"
        | "muslim"
        | "christian"
        | "sikh"
        | "buddhist"
        | "jain"
        | "other"
        | "prefer_not_to_say"
      report_reason:
        | "fake_profile"
        | "harassment"
        | "inappropriate_content"
        | "scam"
        | "incorrect_relationship_status"
        | "other"
        | "spam"
        | "safety_threat"
        | "underage"
        | "csae"
      report_status: "received" | "reviewing" | "actioned" | "dismissed"
      subscription_status:
        | "pending"
        | "trialing"
        | "active"
        | "past_due"
        | "cancelled"
        | "expired"
    }
    CompositeTypes: {
      conversation_row: {
        connection_id: string | null
        member: Database["public"]["CompositeTypes"]["member_card"] | null
        last_message: string | null
        last_message_at: string | null
        last_message_from_me: boolean | null
        unread: boolean | null
        ended_at: string | null
        ended_by_me: boolean | null
      }
      member_card: {
        id: string | null
        first_name: string | null
        age: number | null
        city: string | null
        state: string | null
        relationship_status:
          | Database["public"]["Enums"]["relationship_status"]
          | null
        gender: Database["public"]["Enums"]["gender"] | null
        languages: string[] | null
        about: string | null
        looking_for: string | null
        photo_path: string | null
        photo_count: number | null
        phone_verified: boolean | null
        email_verified: boolean | null
        religion: Database["public"]["Enums"]["religion"] | null
        photos_restricted: boolean | null
      }
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      account_kind: ["member", "demonstration"],
      content_rejection_reason: [
        "contact_details",
        "external_link",
        "sexual_solicitation",
        "abuse",
        "prohibited",
      ],
      discovery_reach: ["city", "state", "country"],
      entitlement_kind: ["boolean", "number"],
      gender: ["woman", "man", "non_binary", "prefer_not_to_say"],
      interest_kind: ["interested", "passed"],
      membership_tier: ["free", "premium"],
      onboarding_stage: [
        "authenticated",
        "phone_verified",
        "onboarding_started",
        "onboarding_completed",
      ],
      payment_provider: [
        "none",
        "razorpay",
        "stripe",
        "apple_app_store",
        "google_play",
      ],
      payment_status: [
        "created",
        "authorized",
        "paid",
        "failed",
        "cancelled",
        "refunded",
        "partially_refunded",
      ],
      photo_moderation_state: [
        "pending",
        "approved",
        "rejected",
        "grandfathered",
      ],
      photo_rejection_reason: [
        "no_person",
        "multiple_people",
        "not_the_member",
        "explicit",
        "contact_details",
        "unclear",
        "other",
      ],
      relationship_status: ["divorced", "separated", "widowed"],
      religion: [
        "hindu",
        "muslim",
        "christian",
        "sikh",
        "buddhist",
        "jain",
        "other",
        "prefer_not_to_say",
      ],
      report_reason: [
        "fake_profile",
        "harassment",
        "inappropriate_content",
        "scam",
        "incorrect_relationship_status",
        "other",
        "spam",
        "safety_threat",
        "underage",
        "csae",
      ],
      report_status: ["received", "reviewing", "actioned", "dismissed"],
      subscription_status: [
        "pending",
        "trialing",
        "active",
        "past_due",
        "cancelled",
        "expired",
      ],
    },
  },
} as const

