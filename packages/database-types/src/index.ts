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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      academic_policies: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          code: string
          created_at: string
          created_by: string
          effective_from: string
          effective_to: string | null
          id: string
          kind: string
          label: string
          rules: NonNullable<Json>
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          code: string
          created_at?: string
          created_by: string
          effective_from: string
          effective_to?: string | null
          id?: string
          kind: string
          label: string
          rules?: NonNullable<Json>
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          code?: string
          created_at?: string
          created_by?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          kind?: string
          label?: string
          rules?: NonNullable<Json>
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "academic_policies_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "academic_policies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "academic_policies_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      academic_years: {
        Row: {
          branch_id: string | null
          code: string
          created_at: string
          ends_on: string
          id: string
          is_active: boolean
          school_id: string
          starts_on: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          code: string
          created_at?: string
          ends_on: string
          id?: string
          is_active?: boolean
          school_id: string
          starts_on: string
          updated_at?: string
          version?: number
        }
        Update: {
          branch_id?: string | null
          code?: string
          created_at?: string
          ends_on?: string
          id?: string
          is_active?: boolean
          school_id?: string
          starts_on?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "academic_years_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "academic_years_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      achievements: {
        Row: {
          caption: string | null
          category: string
          class_label: string | null
          consent_reference: string | null
          consent_verified: boolean
          created_at: string
          created_by: string | null
          honoree_display_name: string | null
          id: string
          media_asset_id: string | null
          reviewed_by: string | null
          school_id: string
          score_summary: string | null
          status: string
          title: string
          updated_at: string
          version: number
          year_label: string
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          category?: string
          class_label?: string | null
          consent_reference?: string | null
          consent_verified?: boolean
          created_at?: string
          created_by?: string | null
          honoree_display_name?: string | null
          id?: string
          media_asset_id?: string | null
          reviewed_by?: string | null
          school_id: string
          score_summary?: string | null
          status?: string
          title: string
          updated_at?: string
          version?: number
          year_label: string
        }
        Update: {
          caption?: string | null
          category?: string
          class_label?: string | null
          consent_reference?: string | null
          consent_verified?: boolean
          created_at?: string
          created_by?: string | null
          honoree_display_name?: string | null
          id?: string
          media_asset_id?: string | null
          reviewed_by?: string | null
          school_id?: string
          score_summary?: string | null
          status?: string
          title?: string
          updated_at?: string
          version?: number
          year_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "achievements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "achievements_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "achievements_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "achievements_school_id_media_asset_id_fkey"
            columns: ["school_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "cms_media_assets"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      admission_intakes: {
        Row: {
          academic_year_id: string
          application_fee_paise: number
          class_id: string
          closes_at: string | null
          created_at: string
          created_by: string | null
          eligibility: string | null
          fee_summary: string | null
          id: string
          opens_at: string | null
          payable_on_apply: boolean
          required_docs: NonNullable<Json>
          school_id: string
          status: string
          updated_at: string
          version: number
          waitlist_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          application_fee_paise?: number
          class_id: string
          closes_at?: string | null
          created_at?: string
          created_by?: string | null
          eligibility?: string | null
          fee_summary?: string | null
          id?: string
          opens_at?: string | null
          payable_on_apply?: boolean
          required_docs?: NonNullable<Json>
          school_id: string
          status?: string
          updated_at?: string
          version?: number
          waitlist_enabled?: boolean
        }
        Update: {
          academic_year_id?: string
          application_fee_paise?: number
          class_id?: string
          closes_at?: string | null
          created_at?: string
          created_by?: string | null
          eligibility?: string | null
          fee_summary?: string | null
          id?: string
          opens_at?: string | null
          payable_on_apply?: boolean
          required_docs?: NonNullable<Json>
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
          waitlist_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "admission_intakes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_intakes_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "admission_intakes_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      alumni_registrations: {
        Row: {
          consent_public_listing: boolean
          consent_recorded_at: string
          contact_email: string | null
          contact_phone: string | null
          created_at: string
          current_city: string | null
          full_name: string
          graduation_year: number
          id: string
          occupation: string | null
          reviewed_by: string | null
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          consent_public_listing?: boolean
          consent_recorded_at?: string
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          current_city?: string | null
          full_name: string
          graduation_year: number
          id?: string
          occupation?: string | null
          reviewed_by?: string | null
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          consent_public_listing?: boolean
          consent_recorded_at?: string
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          current_city?: string | null
          full_name?: string
          graduation_year?: number
          id?: string
          occupation?: string | null
          reviewed_by?: string | null
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "alumni_registrations_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alumni_registrations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      application_access_tokens: {
        Row: {
          application_id: string
          created_at: string
          expires_at: string
          failed_attempts: number
          id: string
          issued_by_profile_id: string | null
          max_attempts: number
          revoked_at: string | null
          school_id: string
          scope: string
          token_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          expires_at: string
          failed_attempts?: number
          id?: string
          issued_by_profile_id?: string | null
          max_attempts?: number
          revoked_at?: string | null
          school_id: string
          scope: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          expires_at?: string
          failed_attempts?: number
          id?: string
          issued_by_profile_id?: string | null
          max_attempts?: number
          revoked_at?: string | null
          school_id?: string
          scope?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "application_access_tokens_issued_by_profile_id_fkey"
            columns: ["issued_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_access_tokens_school_id_application_id_fkey"
            columns: ["school_id", "application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      application_documents: {
        Row: {
          application_id: string
          byte_size: number
          created_at: string
          doc_type: string
          id: string
          mime_type: string
          object_key: string
          original_filename: string
          reviewed_by: string | null
          reviewer_note: string | null
          school_id: string
          sha256: string
          updated_at: string
          validation_status: string
          version: number
          version_no: number
        }
        ComputedFields: never
        Insert: {
          application_id: string
          byte_size: number
          created_at?: string
          doc_type: string
          id?: string
          mime_type: string
          object_key: string
          original_filename: string
          reviewed_by?: string | null
          reviewer_note?: string | null
          school_id: string
          sha256: string
          updated_at?: string
          validation_status?: string
          version?: number
          version_no?: number
        }
        Update: {
          application_id?: string
          byte_size?: number
          created_at?: string
          doc_type?: string
          id?: string
          mime_type?: string
          object_key?: string
          original_filename?: string
          reviewed_by?: string | null
          reviewer_note?: string | null
          school_id?: string
          sha256?: string
          updated_at?: string
          validation_status?: string
          version?: number
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "application_documents_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_documents_school_id_application_id_fkey"
            columns: ["school_id", "application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      application_events: {
        Row: {
          actor_profile_id: string | null
          application_id: string
          from_status: string | null
          id: string
          is_family_visible: boolean
          occurred_at: string
          payload: NonNullable<Json>
          reason: string | null
          school_id: string
          to_status: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id?: string | null
          application_id: string
          from_status?: string | null
          id?: string
          is_family_visible?: boolean
          occurred_at?: string
          payload?: NonNullable<Json>
          reason?: string | null
          school_id: string
          to_status: string
        }
        Update: {
          actor_profile_id?: string | null
          application_id?: string
          from_status?: string | null
          id?: string
          is_family_visible?: boolean
          occurred_at?: string
          payload?: NonNullable<Json>
          reason?: string | null
          school_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_events_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_events_school_id_application_id_fkey"
            columns: ["school_id", "application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      application_offers: {
        Row: {
          application_id: string
          expires_at: string
          id: string
          offered_at: string
          offered_by: string | null
          released_at: string | null
          school_id: string
          seat_quota_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          expires_at: string
          id?: string
          offered_at?: string
          offered_by?: string | null
          released_at?: string | null
          school_id: string
          seat_quota_id: string
          status?: string
        }
        Update: {
          application_id?: string
          expires_at?: string
          id?: string
          offered_at?: string
          offered_by?: string | null
          released_at?: string | null
          school_id?: string
          seat_quota_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_offers_offered_by_fkey"
            columns: ["offered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_offers_school_id_application_id_fkey"
            columns: ["school_id", "application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "application_offers_seat_quota_id_fkey"
            columns: ["seat_quota_id"]
            isOneToOne: false
            referencedRelation: "seat_quotas"
            referencedColumns: ["id"]
          },
        ]
      }
      applications: {
        Row: {
          academic_year_id: string
          applicant_dob: string | null
          applicant_name: string
          assigned_reviewer_id: string | null
          client_request_id: string | null
          contact_email: string | null
          contact_phone: string
          created_at: string
          enrolled_student_id: string | null
          family_message: string | null
          guardian_name: string | null
          id: string
          intake_id: string | null
          internal_note: string | null
          payload: NonNullable<Json>
          payment_required_paise: number
          payment_verified_at: string | null
          reference_code: string
          school_id: string
          status: string
          submitted_at: string | null
          target_class_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          applicant_dob?: string | null
          applicant_name: string
          assigned_reviewer_id?: string | null
          client_request_id?: string | null
          contact_email?: string | null
          contact_phone: string
          created_at?: string
          enrolled_student_id?: string | null
          family_message?: string | null
          guardian_name?: string | null
          id?: string
          intake_id?: string | null
          internal_note?: string | null
          payload?: NonNullable<Json>
          payment_required_paise?: number
          payment_verified_at?: string | null
          reference_code: string
          school_id: string
          status?: string
          submitted_at?: string | null
          target_class_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          applicant_dob?: string | null
          applicant_name?: string
          assigned_reviewer_id?: string | null
          client_request_id?: string | null
          contact_email?: string | null
          contact_phone?: string
          created_at?: string
          enrolled_student_id?: string | null
          family_message?: string | null
          guardian_name?: string | null
          id?: string
          intake_id?: string | null
          internal_note?: string | null
          payload?: NonNullable<Json>
          payment_required_paise?: number
          payment_verified_at?: string | null
          reference_code?: string
          school_id?: string
          status?: string
          submitted_at?: string | null
          target_class_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "applications_assigned_reviewer_id_fkey"
            columns: ["assigned_reviewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_intake_id_fkey"
            columns: ["intake_id"]
            isOneToOne: false
            referencedRelation: "admission_intakes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "applications_school_id_enrolled_student_id_fkey"
            columns: ["school_id", "enrolled_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "applications_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_school_id_target_class_id_fkey"
            columns: ["school_id", "target_class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      approval_policies: {
        Row: {
          active: boolean
          domain: string
          id: string
          max_amount_paise: number | null
          requires_mfa: boolean
          role_code: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          domain: string
          id?: string
          max_amount_paise?: number | null
          requires_mfa?: boolean
          role_code: string
          school_id: string
        }
        Update: {
          active?: boolean
          domain?: string
          id?: string
          max_amount_paise?: number | null
          requires_mfa?: boolean
          role_code?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_policies_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_requests: {
        Row: {
          amount_paise: number | null
          branch_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          domain: string
          due_at: string | null
          entity_id: string
          entity_type: string
          entity_version: number
          id: string
          idempotency_key: string | null
          requester_profile_id: string
          school_id: string
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          amount_paise?: number | null
          branch_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          domain: string
          due_at?: string | null
          entity_id: string
          entity_type: string
          entity_version?: number
          id?: string
          idempotency_key?: string | null
          requester_profile_id: string
          school_id: string
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          amount_paise?: number | null
          branch_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          domain?: string
          due_at?: string | null
          entity_id?: string
          entity_type?: string
          entity_version?: number
          id?: string
          idempotency_key?: string | null
          requester_profile_id?: string
          school_id?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "approval_requests_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_requests_requester_profile_id_fkey"
            columns: ["requester_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_requests_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_custody_events: {
        Row: {
          asset_id: string
          created_at: string
          custodian_profile_id: string | null
          event_type: string
          evidence_ref: string | null
          from_location_id: string | null
          id: string
          reason: string | null
          recorded_by: string | null
          school_id: string
          to_location_id: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          created_at?: string
          custodian_profile_id?: string | null
          event_type: string
          evidence_ref?: string | null
          from_location_id?: string | null
          id?: string
          reason?: string | null
          recorded_by?: string | null
          school_id: string
          to_location_id?: string | null
        }
        Update: {
          asset_id?: string
          created_at?: string
          custodian_profile_id?: string | null
          event_type?: string
          evidence_ref?: string | null
          from_location_id?: string | null
          id?: string
          reason?: string | null
          recorded_by?: string | null
          school_id?: string
          to_location_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_custody_events_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "inventory_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_custody_events_custodian_profile_id_fkey"
            columns: ["custodian_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_custody_events_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_custody_events_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_custody_events_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_custody_events_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      assignment_submissions: {
        Row: {
          assignment_id: string
          feedback: string | null
          feedback_released_at: string | null
          file_mime: string | null
          file_name: string | null
          file_object_key: string | null
          file_size: number | null
          id: string
          idempotency_key: string | null
          is_late: boolean
          reviewed_by: string | null
          revision_no: number
          rubric_scores: Json | null
          school_id: string
          score: number | null
          status: string
          student_id: string
          submitted_at: string
          text_body: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          feedback?: string | null
          feedback_released_at?: string | null
          file_mime?: string | null
          file_name?: string | null
          file_object_key?: string | null
          file_size?: number | null
          id?: string
          idempotency_key?: string | null
          is_late?: boolean
          reviewed_by?: string | null
          revision_no?: number
          rubric_scores?: Json | null
          school_id: string
          score?: number | null
          status?: string
          student_id: string
          submitted_at?: string
          text_body?: string | null
          updated_at?: string
        }
        Update: {
          assignment_id?: string
          feedback?: string | null
          feedback_released_at?: string | null
          file_mime?: string | null
          file_name?: string | null
          file_object_key?: string | null
          file_size?: number | null
          id?: string
          idempotency_key?: string | null
          is_late?: boolean
          reviewed_by?: string | null
          revision_no?: number
          rubric_scores?: Json | null
          school_id?: string
          score?: number | null
          status?: string
          student_id?: string
          submitted_at?: string
          text_body?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignment_submissions_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_submissions_school_id_assignment_id_fkey"
            columns: ["school_id", "assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "assignment_submissions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_submissions_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      assignments: {
        Row: {
          allow_late: boolean
          allowed_mimes: string[]
          created_at: string
          due_at: string | null
          id: string
          instructions: string
          max_score: number | null
          reopen_reason: string | null
          rubric: NonNullable<Json>
          school_id: string
          section_id: string
          state: string
          subject_id: string
          teacher_profile_id: string
          title: string
          topic_id: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          allow_late?: boolean
          allowed_mimes?: string[]
          created_at?: string
          due_at?: string | null
          id?: string
          instructions?: string
          max_score?: number | null
          reopen_reason?: string | null
          rubric?: NonNullable<Json>
          school_id: string
          section_id: string
          state?: string
          subject_id: string
          teacher_profile_id: string
          title: string
          topic_id?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          allow_late?: boolean
          allowed_mimes?: string[]
          created_at?: string
          due_at?: string | null
          id?: string
          instructions?: string
          max_score?: number | null
          reopen_reason?: string | null
          rubric?: NonNullable<Json>
          school_id?: string
          section_id?: string
          state?: string
          subject_id?: string
          teacher_profile_id?: string
          title?: string
          topic_id?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "assignments_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "assignments_school_id_topic_id_fkey"
            columns: ["school_id", "topic_id"]
            isOneToOne: false
            referencedRelation: "lesson_topics"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "assignments_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_corrections: {
        Row: {
          approved_by: string | null
          enrolment_id: string
          entry_id: string
          id: string
          new_status: string
          prior_status: string
          reason: string
          recorded_at: string
          requested_by: string
          school_id: string
          session_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          enrolment_id: string
          entry_id: string
          id?: string
          new_status: string
          prior_status: string
          reason: string
          recorded_at?: string
          requested_by: string
          school_id: string
          session_id: string
          status?: string
        }
        Update: {
          approved_by?: string | null
          enrolment_id?: string
          entry_id?: string
          id?: string
          new_status?: string
          prior_status?: string
          reason?: string
          recorded_at?: string
          requested_by?: string
          school_id?: string
          session_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_corrections_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "attendance_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_school_id_enrolment_id_fkey"
            columns: ["school_id", "enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "attendance_corrections_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_school_id_session_id_fkey"
            columns: ["school_id", "session_id"]
            isOneToOne: false
            referencedRelation: "attendance_sessions"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      attendance_entries: {
        Row: {
          created_at: string
          enrolment_id: string
          id: string
          marked_by: string
          reason: string | null
          school_id: string
          session_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enrolment_id: string
          id?: string
          marked_by: string
          reason?: string | null
          school_id: string
          session_id: string
          status: string
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          enrolment_id?: string
          id?: string
          marked_by?: string
          reason?: string | null
          school_id?: string
          session_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_entries_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_entries_school_id_enrolment_id_fkey"
            columns: ["school_id", "enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "attendance_entries_school_id_session_id_fkey"
            columns: ["school_id", "session_id"]
            isOneToOne: false
            referencedRelation: "attendance_sessions"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      attendance_operations: {
        Row: {
          accepted_version: number
          action: string
          actor_profile_id: string
          created_at: string
          id: string
          operation_id: string
          request_hash: string
          response_json: NonNullable<Json>
          school_id: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_version: number
          action: string
          actor_profile_id: string
          created_at?: string
          id?: string
          operation_id: string
          request_hash: string
          response_json: NonNullable<Json>
          school_id: string
          session_id: string
        }
        Update: {
          accepted_version?: number
          action?: string
          actor_profile_id?: string
          created_at?: string
          id?: string
          operation_id?: string
          request_hash?: string
          response_json?: NonNullable<Json>
          school_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_operations_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_operations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_operations_school_id_session_id_fkey"
            columns: ["school_id", "session_id"]
            isOneToOne: false
            referencedRelation: "attendance_sessions"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      attendance_sessions: {
        Row: {
          attendance_mode: string
          cancelled_reason: string | null
          created_at: string
          finalised_at: string | null
          finalised_by: string | null
          id: string
          is_cancelled: boolean
          period: number | null
          policy_id: string | null
          roster_version: number
          school_id: string
          section_id: string
          session_date: string
          state: string
          subject_id: string | null
          timetable_entry_id: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          attendance_mode?: string
          cancelled_reason?: string | null
          created_at?: string
          finalised_at?: string | null
          finalised_by?: string | null
          id?: string
          is_cancelled?: boolean
          period?: number | null
          policy_id?: string | null
          roster_version?: number
          school_id: string
          section_id: string
          session_date: string
          state?: string
          subject_id?: string | null
          timetable_entry_id?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          attendance_mode?: string
          cancelled_reason?: string | null
          created_at?: string
          finalised_at?: string | null
          finalised_by?: string | null
          id?: string
          is_cancelled?: boolean
          period?: number | null
          policy_id?: string | null
          roster_version?: number
          school_id?: string
          section_id?: string
          session_date?: string
          state?: string
          subject_id?: string | null
          timetable_entry_id?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "att_sess_policy_fk"
            columns: ["school_id", "policy_id"]
            isOneToOne: false
            referencedRelation: "academic_policies"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "att_sess_subject_fk"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "att_sess_tte_fk"
            columns: ["school_id", "timetable_entry_id"]
            isOneToOne: false
            referencedRelation: "timetable_entries"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "attendance_sessions_finalised_by_fkey"
            columns: ["finalised_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_sessions_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      background_jobs: {
        Row: {
          created_at: string
          error_code: string | null
          id: string
          job_type: string
          lease_token: string | null
          lease_until: string | null
          max_retries: number
          owner_profile_id: string | null
          payload: NonNullable<Json>
          progress_pct: number
          result_summary: Json | null
          retry_count: number
          school_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_code?: string | null
          id?: string
          job_type: string
          lease_token?: string | null
          lease_until?: string | null
          max_retries?: number
          owner_profile_id?: string | null
          payload?: NonNullable<Json>
          progress_pct?: number
          result_summary?: Json | null
          retry_count?: number
          school_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          error_code?: string | null
          id?: string
          job_type?: string
          lease_token?: string | null
          lease_until?: string | null
          max_retries?: number
          owner_profile_id?: string | null
          payload?: NonNullable<Json>
          progress_pct?: number
          result_summary?: Json | null
          retry_count?: number
          school_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "background_jobs_owner_profile_id_fkey"
            columns: ["owner_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "background_jobs_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_credits: {
        Row: {
          amount_paise: number
          bank_narration: string | null
          confirm_note: string | null
          confirmed_by: string | null
          created_at: string
          destination_id: string
          entry_source: string
          exception_resolution: string | null
          exception_state: string
          id: string
          imported_by: string
          normalized_ref: string | null
          original_ref: string | null
          receiving_account_key: string
          reference_reliable: boolean
          resolved_at: string | null
          resolved_by: string | null
          school_id: string
          settled_at: string
          source_key: string
          statement_batch_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          bank_narration?: string | null
          confirm_note?: string | null
          confirmed_by?: string | null
          created_at?: string
          destination_id: string
          entry_source?: string
          exception_resolution?: string | null
          exception_state?: string
          id?: string
          imported_by: string
          normalized_ref?: string | null
          original_ref?: string | null
          receiving_account_key: string
          reference_reliable?: boolean
          resolved_at?: string | null
          resolved_by?: string | null
          school_id: string
          settled_at: string
          source_key: string
          statement_batch_id?: string | null
        }
        Update: {
          amount_paise?: number
          bank_narration?: string | null
          confirm_note?: string | null
          confirmed_by?: string | null
          created_at?: string
          destination_id?: string
          entry_source?: string
          exception_resolution?: string | null
          exception_state?: string
          id?: string
          imported_by?: string
          normalized_ref?: string | null
          original_ref?: string | null
          receiving_account_key?: string
          reference_reliable?: boolean
          resolved_at?: string | null
          resolved_by?: string | null
          school_id?: string
          settled_at?: string
          source_key?: string
          statement_batch_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_credits_batch_fk"
            columns: ["school_id", "statement_batch_id"]
            isOneToOne: false
            referencedRelation: "statement_batches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "bank_credits_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_credits_imported_by_fkey"
            columns: ["imported_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_credits_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_credits_school_id_destination_id_fkey"
            columns: ["school_id", "destination_id"]
            isOneToOne: false
            referencedRelation: "payment_destinations"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      billing_batch_items: {
        Row: {
          amount_paise: number
          attempt_count: number
          batch_id: string
          error_code: string | null
          error_message: string | null
          id: string
          invoice_id: string | null
          occurrence_key: string
          school_id: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_paise?: number
          attempt_count?: number
          batch_id: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          invoice_id?: string | null
          occurrence_key: string
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          amount_paise?: number
          attempt_count?: number
          batch_id?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          invoice_id?: string | null
          occurrence_key?: string
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_batch_items_school_id_batch_id_fkey"
            columns: ["school_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "billing_batches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "billing_batch_items_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_batch_items_school_id_invoice_id_fkey"
            columns: ["school_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "billing_batch_items_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      billing_batches: {
        Row: {
          academic_year_id: string
          approved_by: string | null
          batch_key: string
          billed_count: number
          branch_id: string | null
          class_id: string | null
          created_at: string
          created_by: string
          due_date: string
          excluded_count: number
          fee_plan_id: string | null
          id: string
          issued_at: string | null
          label: string
          period_label: string
          school_id: string
          skipped_existing_count: number
          status: string
          summary: NonNullable<Json>
          total_paise: number
          total_targeted: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          approved_by?: string | null
          batch_key: string
          billed_count?: number
          branch_id?: string | null
          class_id?: string | null
          created_at?: string
          created_by: string
          due_date: string
          excluded_count?: number
          fee_plan_id?: string | null
          id?: string
          issued_at?: string | null
          label: string
          period_label: string
          school_id: string
          skipped_existing_count?: number
          status?: string
          summary?: NonNullable<Json>
          total_paise?: number
          total_targeted?: number
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          approved_by?: string | null
          batch_key?: string
          billed_count?: number
          branch_id?: string | null
          class_id?: string | null
          created_at?: string
          created_by?: string
          due_date?: string
          excluded_count?: number
          fee_plan_id?: string | null
          id?: string
          issued_at?: string | null
          label?: string
          period_label?: string
          school_id?: string
          skipped_existing_count?: number
          status?: string
          summary?: NonNullable<Json>
          total_paise?: number
          total_targeted?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "billing_batches_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_batches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_batches_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "billing_batches_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "billing_batches_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "billing_batches_school_id_fee_plan_id_fkey"
            columns: ["school_id", "fee_plan_id"]
            isOneToOne: false
            referencedRelation: "fee_plans"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "billing_batches_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_answer_revisions: {
        Row: {
          action_label: string | null
          action_link: string | null
          actor_profile_id: string | null
          answer_text: string
          bot_answer_id: string
          id: string
          intent_key: string
          locale: string
          recorded_at: string
          review_note: string | null
          revision_no: number
          school_id: string
          source_type: string
          status: string
          trigger_phrases: string[]
        }
        ComputedFields: never
        Insert: {
          action_label?: string | null
          action_link?: string | null
          actor_profile_id?: string | null
          answer_text: string
          bot_answer_id: string
          id?: string
          intent_key: string
          locale: string
          recorded_at?: string
          review_note?: string | null
          revision_no: number
          school_id: string
          source_type: string
          status: string
          trigger_phrases?: string[]
        }
        Update: {
          action_label?: string | null
          action_link?: string | null
          actor_profile_id?: string | null
          answer_text?: string
          bot_answer_id?: string
          id?: string
          intent_key?: string
          locale?: string
          recorded_at?: string
          review_note?: string | null
          revision_no?: number
          school_id?: string
          source_type?: string
          status?: string
          trigger_phrases?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "bot_answer_revisions_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_answer_revisions_school_id_bot_answer_id_fkey"
            columns: ["school_id", "bot_answer_id"]
            isOneToOne: false
            referencedRelation: "bot_answers"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "bot_answer_revisions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_answers: {
        Row: {
          action_label: string | null
          action_link: string | null
          answer_text: string
          approved_by: string | null
          created_at: string
          created_by: string | null
          effective_from: string | null
          effective_until: string | null
          id: string
          intent_key: string
          locale: string
          priority: number
          publish_at: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          revision_no: number
          school_id: string
          source_ref: string | null
          source_type: string
          status: string
          superseded_by_id: string | null
          topic_label: string | null
          trigger_phrases: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_label?: string | null
          action_link?: string | null
          answer_text: string
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          intent_key: string
          locale: string
          priority?: number
          publish_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_no?: number
          school_id: string
          source_ref?: string | null
          source_type?: string
          status?: string
          superseded_by_id?: string | null
          topic_label?: string | null
          trigger_phrases: string[]
          updated_at?: string
        }
        Update: {
          action_label?: string | null
          action_link?: string | null
          answer_text?: string
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          intent_key?: string
          locale?: string
          priority?: number
          publish_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_no?: number
          school_id?: string
          source_ref?: string | null
          source_type?: string
          status?: string
          superseded_by_id?: string | null
          topic_label?: string | null
          trigger_phrases?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_answers_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_answers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_answers_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_answers_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_answers_superseded_by_id_fkey"
            columns: ["superseded_by_id"]
            isOneToOne: false
            referencedRelation: "bot_answers"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_handoff_actions: {
        Row: {
          action: string
          actor_profile_id: string | null
          handoff_id: string
          id: string
          note: string | null
          recorded_at: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_profile_id?: string | null
          handoff_id: string
          id?: string
          note?: string | null
          recorded_at?: string
          school_id: string
        }
        Update: {
          action?: string
          actor_profile_id?: string | null
          handoff_id?: string
          id?: string
          note?: string | null
          recorded_at?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_handoff_actions_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_handoff_actions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_handoff_actions_school_id_handoff_id_fkey"
            columns: ["school_id", "handoff_id"]
            isOneToOne: false
            referencedRelation: "bot_handoffs"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      bot_handoffs: {
        Row: {
          assigned_to: string | null
          automation_paused: boolean
          channel: string
          consent_at: string
          consent_recorded: boolean
          contact_name: string | null
          contact_phone_masked: string | null
          contact_ref_hash: string | null
          created_at: string
          department: string
          expires_at: string
          handoff_ref: string
          id: string
          idempotency_key: string | null
          locale: string
          school_id: string
          status: string
          summary: string
          topic: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          automation_paused?: boolean
          channel: string
          consent_at?: string
          consent_recorded: boolean
          contact_name?: string | null
          contact_phone_masked?: string | null
          contact_ref_hash?: string | null
          created_at?: string
          department?: string
          expires_at: string
          handoff_ref: string
          id?: string
          idempotency_key?: string | null
          locale: string
          school_id: string
          status?: string
          summary: string
          topic?: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          automation_paused?: boolean
          channel?: string
          consent_at?: string
          consent_recorded?: boolean
          contact_name?: string | null
          contact_phone_masked?: string | null
          contact_ref_hash?: string | null
          created_at?: string
          department?: string
          expires_at?: string
          handoff_ref?: string
          id?: string
          idempotency_key?: string | null
          locale?: string
          school_id?: string
          status?: string
          summary?: string
          topic?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_handoffs_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_handoffs_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_unresolved_stats: {
        Row: {
          category: string
          channel: string
          hit_count: number
          id: string
          locale: string
          outcome: string
          school_id: string
          stat_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          channel: string
          hit_count?: number
          id?: string
          locale: string
          outcome: string
          school_id: string
          stat_date: string
          updated_at?: string
        }
        Update: {
          category?: string
          channel?: string
          hit_count?: number
          id?: string
          locale?: string
          outcome?: string
          school_id?: string
          stat_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_unresolved_stats_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      branches: {
        Row: {
          code: string
          created_at: string
          id: string
          is_default: boolean
          name: string
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "branches_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          academic_year_id: string
          allocated_paise: number
          approved_at: string | null
          approved_by: string | null
          branch_id: string | null
          budget_head: string
          created_at: string
          created_by: string
          id: string
          label: string
          school_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          allocated_paise: number
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          budget_head: string
          created_at?: string
          created_by: string
          id?: string
          label: string
          school_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          allocated_paise?: number
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          budget_head?: string
          created_at?: string
          created_by?: string
          id?: string
          label?: string
          school_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "budgets_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "budgets_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "budgets_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_events: {
        Row: {
          academic_year_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          ends_on: string
          event_type: string
          id: string
          is_school_closed: boolean
          locale: string
          reviewed_by: string | null
          school_id: string
          starts_on: string
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_on: string
          event_type?: string
          id?: string
          is_school_closed?: boolean
          locale?: string
          reviewed_by?: string | null
          school_id: string
          starts_on: string
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_on?: string
          event_type?: string
          id?: string
          is_school_closed?: boolean
          locale?: string
          reviewed_by?: string | null
          school_id?: string
          starts_on?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "calendar_events_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_bank_deposits: {
        Row: {
          amount_paise: number
          bank_slip_ref_hash: string
          bank_slip_ref_masked: string
          branch_id: string | null
          cash_session_id: string | null
          created_at: string
          deposit_date: string
          deposited_by: string
          id: string
          note: string | null
          school_id: string
          status: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          bank_slip_ref_hash: string
          bank_slip_ref_masked: string
          branch_id?: string | null
          cash_session_id?: string | null
          created_at?: string
          deposit_date: string
          deposited_by: string
          id?: string
          note?: string | null
          school_id: string
          status?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          amount_paise?: number
          bank_slip_ref_hash?: string
          bank_slip_ref_masked?: string
          branch_id?: string | null
          cash_session_id?: string | null
          created_at?: string
          deposit_date?: string
          deposited_by?: string
          id?: string
          note?: string | null
          school_id?: string
          status?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_bank_deposits_deposited_by_fkey"
            columns: ["deposited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_bank_deposits_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "cash_bank_deposits_school_id_cash_session_id_fkey"
            columns: ["school_id", "cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "cash_bank_deposits_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_bank_deposits_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_handovers: {
        Row: {
          acknowledged_at: string
          amount_paise: number
          cash_session_id: string
          discrepancy_paise: number
          handed_over_by: string
          id: string
          note: string | null
          received_by: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          amount_paise: number
          cash_session_id: string
          discrepancy_paise?: number
          handed_over_by: string
          id?: string
          note?: string | null
          received_by: string
          school_id: string
        }
        Update: {
          acknowledged_at?: string
          amount_paise?: number
          cash_session_id?: string
          discrepancy_paise?: number
          handed_over_by?: string
          id?: string
          note?: string | null
          received_by?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_handovers_handed_over_by_fkey"
            columns: ["handed_over_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_handovers_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_handovers_school_id_cash_session_id_fkey"
            columns: ["school_id", "cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      cash_sessions: {
        Row: {
          branch_id: string | null
          cashier_profile_id: string
          closed_at: string | null
          counted_closing_paise: number | null
          expected_closing_paise: number
          handover_received_at: string | null
          handover_received_by: string | null
          id: string
          opened_at: string
          opening_paise: number
          school_id: string
          session_date: string
          status: string
          variance_note: string | null
          variance_paise: number | null
          version: number
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          cashier_profile_id: string
          closed_at?: string | null
          counted_closing_paise?: number | null
          expected_closing_paise?: number
          handover_received_at?: string | null
          handover_received_by?: string | null
          id?: string
          opened_at?: string
          opening_paise?: number
          school_id: string
          session_date: string
          status?: string
          variance_note?: string | null
          variance_paise?: number | null
          version?: number
        }
        Update: {
          branch_id?: string | null
          cashier_profile_id?: string
          closed_at?: string | null
          counted_closing_paise?: number | null
          expected_closing_paise?: number
          handover_received_at?: string | null
          handover_received_by?: string | null
          id?: string
          opened_at?: string
          opening_paise?: number
          school_id?: string
          session_date?: string
          status?: string
          variance_note?: string | null
          variance_paise?: number | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "cash_sessions_cashier_profile_id_fkey"
            columns: ["cashier_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_sessions_handover_received_by_fkey"
            columns: ["handover_received_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_sessions_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "cash_sessions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_requests: {
        Row: {
          certificate_type: string
          created_at: string
          id: string
          obligations_snapshot: NonNullable<Json>
          purpose: string
          rejection_reason: string | null
          requested_by: string
          reviewed_by: string | null
          school_id: string
          status: string
          student_id: string
          template_id: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          certificate_type: string
          created_at?: string
          id?: string
          obligations_snapshot?: NonNullable<Json>
          purpose: string
          rejection_reason?: string | null
          requested_by: string
          reviewed_by?: string | null
          school_id: string
          status?: string
          student_id: string
          template_id?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          certificate_type?: string
          created_at?: string
          id?: string
          obligations_snapshot?: NonNullable<Json>
          purpose?: string
          rejection_reason?: string | null
          requested_by?: string
          reviewed_by?: string | null
          school_id?: string
          status?: string
          student_id?: string
          template_id?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "certificate_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_requests_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_requests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_requests_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "certificate_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_serial_series: {
        Row: {
          certificate_type: string
          id: string
          next_number: number
          prefix: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          certificate_type: string
          id?: string
          next_number?: number
          prefix: string
          school_id: string
        }
        Update: {
          certificate_type?: string
          id?: string
          next_number?: number
          prefix?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificate_serial_series_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_templates: {
        Row: {
          approved_by: string | null
          body_template_en: string
          body_template_hi: string
          certificate_type: string
          code: string
          created_at: string
          id: string
          school_id: string
          status: string
          title_en: string
          title_hi: string
          version_no: number
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          body_template_en: string
          body_template_hi: string
          certificate_type: string
          code: string
          created_at?: string
          id?: string
          school_id: string
          status?: string
          title_en: string
          title_hi: string
          version_no?: number
        }
        Update: {
          approved_by?: string | null
          body_template_en?: string
          body_template_hi?: string
          certificate_type?: string
          code?: string
          created_at?: string
          id?: string
          school_id?: string
          status?: string
          title_en?: string
          title_hi?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "certificate_templates_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_templates_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_suppressions: {
        Row: {
          active: boolean
          channel: string
          cleared_at: string | null
          cleared_by: string | null
          cleared_reason: string | null
          destination_hash: string
          id: string
          profile_id: string | null
          reason: string
          school_id: string
          source: string
          suppressed_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          channel: string
          cleared_at?: string | null
          cleared_by?: string | null
          cleared_reason?: string | null
          destination_hash: string
          id?: string
          profile_id?: string | null
          reason: string
          school_id: string
          source: string
          suppressed_at?: string
        }
        Update: {
          active?: boolean
          channel?: string
          cleared_at?: string | null
          cleared_by?: string | null
          cleared_reason?: string | null
          destination_hash?: string
          id?: string
          profile_id?: string | null
          reason?: string
          school_id?: string
          source?: string
          suppressed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_suppressions_cleared_by_fkey"
            columns: ["cleared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_suppressions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_suppressions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      cheque_instruments: {
        Row: {
          amount_paise: number
          bank_credit_id: string | null
          bank_name: string
          bounce_reason: string | null
          bounced_at: string | null
          branch_name: string | null
          cheque_date: string
          cheque_number_hash: string
          cheque_number_masked: string
          cleared_at: string | null
          cleared_by: string | null
          created_at: string
          debtor_id: string
          id: string
          payment_id: string | null
          proposed_allocations: NonNullable<Json>
          receipt_id: string | null
          received_by: string
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          bank_credit_id?: string | null
          bank_name: string
          bounce_reason?: string | null
          bounced_at?: string | null
          branch_name?: string | null
          cheque_date: string
          cheque_number_hash: string
          cheque_number_masked: string
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          debtor_id: string
          id?: string
          payment_id?: string | null
          proposed_allocations: NonNullable<Json>
          receipt_id?: string | null
          received_by: string
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          amount_paise?: number
          bank_credit_id?: string | null
          bank_name?: string
          bounce_reason?: string | null
          bounced_at?: string | null
          branch_name?: string | null
          cheque_date?: string
          cheque_number_hash?: string
          cheque_number_masked?: string
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          debtor_id?: string
          id?: string
          payment_id?: string | null
          proposed_allocations?: NonNullable<Json>
          receipt_id?: string | null
          received_by?: string
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "cheque_instruments_cleared_by_fkey"
            columns: ["cleared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cheque_instruments_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cheque_instruments_school_id_bank_credit_id_fkey"
            columns: ["school_id", "bank_credit_id"]
            isOneToOne: false
            referencedRelation: "bank_credits"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "cheque_instruments_school_id_debtor_id_fkey"
            columns: ["school_id", "debtor_id"]
            isOneToOne: false
            referencedRelation: "debtor_accounts"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "cheque_instruments_school_id_payment_id_fkey"
            columns: ["school_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "cheque_instruments_school_id_receipt_id_fkey"
            columns: ["school_id", "receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      class_notices: {
        Row: {
          author_profile_id: string
          body: string
          id: string
          published_at: string
          reply_hours: string | null
          school_id: string
          section_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          author_profile_id: string
          body: string
          id?: string
          published_at?: string
          reply_hours?: string | null
          school_id: string
          section_id: string
          title: string
        }
        Update: {
          author_profile_id?: string
          body?: string
          id?: string
          published_at?: string
          reply_hours?: string | null
          school_id?: string
          section_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_notices_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_notices_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_notices_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      classes: {
        Row: {
          code: string
          created_at: string
          id: string
          name: string
          school_id: string
          sort_order: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          name: string
          school_id: string
          sort_order?: number
          updated_at?: string
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          name?: string
          school_id?: string
          sort_order?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "classes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      close_period_revisions: {
        Row: {
          action: string
          actor_profile_id: string
          bank_reconciliation_ref: string | null
          branch_id: string | null
          cash_count_applicable: boolean
          cash_count_na_reason: string | null
          cash_variance_paise: number | null
          close_period_id: string | null
          closing_bank_paise: number
          closing_cash_paise: number
          counted_cash_paise: number | null
          expected_cash_paise: number
          explanation: string | null
          id: string
          opening_bank_paise: number
          opening_cash_paise: number
          period_end: string
          period_start: string
          period_type: string
          recorded_at: string
          revision_no: number
          school_id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_profile_id: string
          bank_reconciliation_ref?: string | null
          branch_id?: string | null
          cash_count_applicable?: boolean
          cash_count_na_reason?: string | null
          cash_variance_paise?: number | null
          close_period_id?: string | null
          closing_bank_paise?: number
          closing_cash_paise?: number
          counted_cash_paise?: number | null
          expected_cash_paise?: number
          explanation?: string | null
          id?: string
          opening_bank_paise?: number
          opening_cash_paise?: number
          period_end: string
          period_start: string
          period_type: string
          recorded_at?: string
          revision_no: number
          school_id: string
          snapshot?: NonNullable<Json>
        }
        Update: {
          action?: string
          actor_profile_id?: string
          bank_reconciliation_ref?: string | null
          branch_id?: string | null
          cash_count_applicable?: boolean
          cash_count_na_reason?: string | null
          cash_variance_paise?: number | null
          close_period_id?: string | null
          closing_bank_paise?: number
          closing_cash_paise?: number
          counted_cash_paise?: number | null
          expected_cash_paise?: number
          explanation?: string | null
          id?: string
          opening_bank_paise?: number
          opening_cash_paise?: number
          period_end?: string
          period_start?: string
          period_type?: string
          recorded_at?: string
          revision_no?: number
          school_id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "close_period_revisions_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_period_revisions_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "close_period_revisions_school_id_close_period_id_fkey"
            columns: ["school_id", "close_period_id"]
            isOneToOne: false
            referencedRelation: "close_periods"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "close_period_revisions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      close_periods: {
        Row: {
          bank_reconciliation_ref: string | null
          branch_id: string | null
          cash_count_applicable: boolean
          cash_count_na_reason: string | null
          closed_at: string
          closed_by: string
          closing_bank_paise: number
          closing_cash_paise: number
          closing_paise: number
          counted_cash_paise: number | null
          expected_cash_paise: number
          id: string
          opening_bank_paise: number
          opening_cash_paise: number
          opening_paise: number
          period_end: string
          period_start: string
          period_type: string
          reclose_of_id: string | null
          reopen_approved_at: string | null
          reopen_approved_by: string | null
          reopen_reason: string | null
          reopen_requested_by: string | null
          reopened_at: string | null
          reopened_by: string | null
          revision_no: number
          school_id: string
          snapshot: NonNullable<Json>
          status: string
          unexplained_variance_paise: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          bank_reconciliation_ref?: string | null
          branch_id?: string | null
          cash_count_applicable?: boolean
          cash_count_na_reason?: string | null
          closed_at?: string
          closed_by: string
          closing_bank_paise?: number
          closing_cash_paise?: number
          closing_paise: number
          counted_cash_paise?: number | null
          expected_cash_paise?: number
          id?: string
          opening_bank_paise?: number
          opening_cash_paise?: number
          opening_paise: number
          period_end: string
          period_start: string
          period_type?: string
          reclose_of_id?: string | null
          reopen_approved_at?: string | null
          reopen_approved_by?: string | null
          reopen_reason?: string | null
          reopen_requested_by?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          revision_no?: number
          school_id: string
          snapshot?: NonNullable<Json>
          status?: string
          unexplained_variance_paise?: number
          updated_at?: string
          version?: number
        }
        Update: {
          bank_reconciliation_ref?: string | null
          branch_id?: string | null
          cash_count_applicable?: boolean
          cash_count_na_reason?: string | null
          closed_at?: string
          closed_by?: string
          closing_bank_paise?: number
          closing_cash_paise?: number
          closing_paise?: number
          counted_cash_paise?: number | null
          expected_cash_paise?: number
          id?: string
          opening_bank_paise?: number
          opening_cash_paise?: number
          opening_paise?: number
          period_end?: string
          period_start?: string
          period_type?: string
          reclose_of_id?: string | null
          reopen_approved_at?: string | null
          reopen_approved_by?: string | null
          reopen_reason?: string | null
          reopen_requested_by?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          revision_no?: number
          school_id?: string
          snapshot?: NonNullable<Json>
          status?: string
          unexplained_variance_paise?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "close_periods_branch_fk"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "close_periods_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_periods_reclose_of_id_fkey"
            columns: ["reclose_of_id"]
            isOneToOne: false
            referencedRelation: "close_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_periods_reopen_approved_by_fkey"
            columns: ["reopen_approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_periods_reopen_requested_by_fkey"
            columns: ["reopen_requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_periods_reopened_by_fkey"
            columns: ["reopened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_periods_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      club_event_attendance: {
        Row: {
          event_id: string
          id: string
          recorded_at: string
          recorded_by: string | null
          school_id: string
          status: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          recorded_at?: string
          recorded_by?: string | null
          school_id: string
          status: string
          student_id: string
        }
        Update: {
          event_id?: string
          id?: string
          recorded_at?: string
          recorded_by?: string | null
          school_id?: string
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_event_attendance_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "club_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_event_attendance_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_event_attendance_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_event_attendance_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      club_events: {
        Row: {
          club_id: string
          consent_form_id: string | null
          created_at: string
          event_date: string
          id: string
          school_id: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          consent_form_id?: string | null
          created_at?: string
          event_date: string
          id?: string
          school_id: string
          status?: string
          title: string
        }
        Update: {
          club_id?: string
          consent_form_id?: string | null
          created_at?: string
          event_date?: string
          id?: string
          school_id?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_events_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_events_consent_form_id_fkey"
            columns: ["consent_form_id"]
            isOneToOne: false
            referencedRelation: "consent_forms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_events_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      club_memberships: {
        Row: {
          club_id: string
          created_at: string
          id: string
          participation_consent: boolean
          photo_consent_withdrawn_at: string | null
          publicity_consent: boolean
          school_id: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          id?: string
          participation_consent?: boolean
          photo_consent_withdrawn_at?: string | null
          publicity_consent?: boolean
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          club_id?: string
          created_at?: string
          id?: string
          participation_consent?: boolean
          photo_consent_withdrawn_at?: string | null
          publicity_consent?: boolean
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_memberships_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_memberships_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_memberships_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          capacity: number
          code: string
          created_at: string
          id: string
          name: string
          requires_guardian_consent: boolean
          school_id: string
          sponsor_profile_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          capacity?: number
          code: string
          created_at?: string
          id?: string
          name: string
          requires_guardian_consent?: boolean
          school_id: string
          sponsor_profile_id?: string | null
          status?: string
        }
        Update: {
          capacity?: number
          code?: string
          created_at?: string
          id?: string
          name?: string
          requires_guardian_consent?: boolean
          school_id?: string
          sponsor_profile_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "clubs_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clubs_sponsor_profile_id_fkey"
            columns: ["sponsor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cms_campaigns: {
        Row: {
          audience: string
          body: string
          created_at: string
          created_by: string | null
          cta_label: string | null
          cta_link: string | null
          dismiss_key: string
          ends_at: string | null
          frequency_hours: number
          id: string
          kind: string
          locale: string
          reviewed_by: string | null
          school_id: string
          starts_at: string | null
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          audience?: string
          body: string
          created_at?: string
          created_by?: string | null
          cta_label?: string | null
          cta_link?: string | null
          dismiss_key: string
          ends_at?: string | null
          frequency_hours?: number
          id?: string
          kind?: string
          locale?: string
          reviewed_by?: string | null
          school_id: string
          starts_at?: string | null
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          audience?: string
          body?: string
          created_at?: string
          created_by?: string | null
          cta_label?: string | null
          cta_link?: string | null
          dismiss_key?: string
          ends_at?: string | null
          frequency_hours?: number
          id?: string
          kind?: string
          locale?: string
          reviewed_by?: string | null
          school_id?: string
          starts_at?: string | null
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "cms_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cms_campaigns_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cms_campaigns_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      cms_media_assets: {
        Row: {
          alt_en: string
          alt_hi: string | null
          approved_at: string | null
          approved_by: string | null
          bucket_id: string
          byte_size: number
          caption_en: string | null
          caption_hi: string | null
          category: string
          consent_reference: string | null
          consent_verified: boolean
          created_at: string
          height: number | null
          id: string
          mime_type: string
          object_key: string
          original_bucket_id: string | null
          original_object_key: string | null
          school_id: string
          sha256: string | null
          status: string
          updated_at: string
          uploaded_by: string | null
          usage_count: number
          version: number
          visibility: string
          width: number | null
          year_label: string | null
        }
        ComputedFields: never
        Insert: {
          alt_en?: string
          alt_hi?: string | null
          approved_at?: string | null
          approved_by?: string | null
          bucket_id: string
          byte_size: number
          caption_en?: string | null
          caption_hi?: string | null
          category?: string
          consent_reference?: string | null
          consent_verified?: boolean
          created_at?: string
          height?: number | null
          id?: string
          mime_type: string
          object_key: string
          original_bucket_id?: string | null
          original_object_key?: string | null
          school_id: string
          sha256?: string | null
          status?: string
          updated_at?: string
          uploaded_by?: string | null
          usage_count?: number
          version?: number
          visibility?: string
          width?: number | null
          year_label?: string | null
        }
        Update: {
          alt_en?: string
          alt_hi?: string | null
          approved_at?: string | null
          approved_by?: string | null
          bucket_id?: string
          byte_size?: number
          caption_en?: string | null
          caption_hi?: string | null
          category?: string
          consent_reference?: string | null
          consent_verified?: boolean
          created_at?: string
          height?: number | null
          id?: string
          mime_type?: string
          object_key?: string
          original_bucket_id?: string | null
          original_object_key?: string | null
          school_id?: string
          sha256?: string | null
          status?: string
          updated_at?: string
          uploaded_by?: string | null
          usage_count?: number
          version?: number
          visibility?: string
          width?: number | null
          year_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cms_media_assets_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cms_media_assets_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cms_media_assets_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      communication_broadcasts: {
        Row: {
          action_link: string | null
          approved_at: string | null
          approved_by: string | null
          audience_eligible_count: number
          audience_excluded_count: number
          audience_kind: string
          body_en: string
          body_hi: string | null
          category: string
          channels: string[]
          content_version: number
          created_at: string
          created_by: string
          exclusion_breakdown: NonNullable<Json>
          id: string
          idempotency_key: string | null
          review_note: string | null
          scheduled_for: string | null
          school_id: string
          sent_at: string | null
          status: string
          target_role_code: string | null
          target_section_id: string | null
          title_en: string
          title_hi: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          approved_at?: string | null
          approved_by?: string | null
          audience_eligible_count?: number
          audience_excluded_count?: number
          audience_kind: string
          body_en: string
          body_hi?: string | null
          category?: string
          channels?: string[]
          content_version?: number
          created_at?: string
          created_by: string
          exclusion_breakdown?: NonNullable<Json>
          id?: string
          idempotency_key?: string | null
          review_note?: string | null
          scheduled_for?: string | null
          school_id: string
          sent_at?: string | null
          status?: string
          target_role_code?: string | null
          target_section_id?: string | null
          title_en: string
          title_hi?: string | null
          updated_at?: string
        }
        Update: {
          action_link?: string | null
          approved_at?: string | null
          approved_by?: string | null
          audience_eligible_count?: number
          audience_excluded_count?: number
          audience_kind?: string
          body_en?: string
          body_hi?: string | null
          category?: string
          channels?: string[]
          content_version?: number
          created_at?: string
          created_by?: string
          exclusion_breakdown?: NonNullable<Json>
          id?: string
          idempotency_key?: string | null
          review_note?: string | null
          scheduled_for?: string | null
          school_id?: string
          sent_at?: string | null
          status?: string
          target_role_code?: string | null
          target_section_id?: string | null
          title_en?: string
          title_hi?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "communication_broadcasts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_broadcasts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_broadcasts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_broadcasts_school_id_target_section_id_fkey"
            columns: ["school_id", "target_section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      communication_manual_logs: {
        Row: {
          action: string
          actor_profile_id: string
          broadcast_id: string | null
          id: string
          locale: string
          note: string | null
          outbox_id: string | null
          recorded_at: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_profile_id: string
          broadcast_id?: string | null
          id?: string
          locale: string
          note?: string | null
          outbox_id?: string | null
          recorded_at?: string
          school_id: string
        }
        Update: {
          action?: string
          actor_profile_id?: string
          broadcast_id?: string | null
          id?: string
          locale?: string
          note?: string | null
          outbox_id?: string | null
          recorded_at?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "communication_manual_logs_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_manual_logs_school_id_broadcast_id_fkey"
            columns: ["school_id", "broadcast_id"]
            isOneToOne: false
            referencedRelation: "communication_broadcasts"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "communication_manual_logs_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_manual_logs_school_id_outbox_id_fkey"
            columns: ["school_id", "outbox_id"]
            isOneToOne: false
            referencedRelation: "notification_outbox"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      consent_forms: {
        Row: {
          activity_details: string
          created_at: string
          created_by: string
          deadline_at: string | null
          id: string
          school_id: string
          section_id: string | null
          status: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          activity_details: string
          created_at?: string
          created_by: string
          deadline_at?: string | null
          id?: string
          school_id: string
          section_id?: string | null
          status?: string
          title: string
          version?: number
        }
        Update: {
          activity_details?: string
          created_at?: string
          created_by?: string
          deadline_at?: string | null
          id?: string
          school_id?: string
          section_id?: string | null
          status?: string
          title?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "consent_forms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_forms_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_forms_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      consent_responses: {
        Row: {
          decision: string
          form_id: string
          form_version: number
          id: string
          note: string | null
          responded_at: string
          responder_profile_id: string
          school_id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          decision: string
          form_id: string
          form_version?: number
          id?: string
          note?: string | null
          responded_at?: string
          responder_profile_id: string
          school_id: string
          student_id: string
        }
        Update: {
          decision?: string
          form_id?: string
          form_version?: number
          id?: string
          note?: string | null
          responded_at?: string
          responder_profile_id?: string
          school_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consent_responses_responder_profile_id_fkey"
            columns: ["responder_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_responses_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_responses_school_id_form_id_fkey"
            columns: ["school_id", "form_id"]
            isOneToOne: false
            referencedRelation: "consent_forms"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "consent_responses_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      counselling_cases: {
        Row: {
          case_ref: string
          created_at: string
          document_object_key: string | null
          family_summary_released: boolean
          family_summary_safe: string | null
          follow_up_date: string | null
          id: string
          intake_category: string
          owner_profile_id: string
          private_note: string
          school_id: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_ref: string
          created_at?: string
          document_object_key?: string | null
          family_summary_released?: boolean
          family_summary_safe?: string | null
          follow_up_date?: string | null
          id?: string
          intake_category: string
          owner_profile_id: string
          private_note: string
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          case_ref?: string
          created_at?: string
          document_object_key?: string | null
          family_summary_released?: boolean
          family_summary_safe?: string | null
          follow_up_date?: string | null
          id?: string
          intake_category?: string
          owner_profile_id?: string
          private_note?: string
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "counselling_cases_owner_profile_id_fkey"
            columns: ["owner_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counselling_cases_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counselling_cases_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      debtor_accounts: {
        Row: {
          application_id: string | null
          created_at: string
          id: string
          school_id: string
          status: string
          student_id: string | null
        }
        ComputedFields: never
        Insert: {
          application_id?: string | null
          created_at?: string
          id?: string
          school_id: string
          status?: string
          student_id?: string | null
        }
        Update: {
          application_id?: string | null
          created_at?: string
          id?: string
          school_id?: string
          status?: string
          student_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "debtor_accounts_school_id_application_id_fkey"
            columns: ["school_id", "application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "debtor_accounts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debtor_accounts_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      debtor_credit_usages: {
        Row: {
          amount_paise: number
          created_at: string
          created_by: string
          debtor_id: string
          id: string
          invoice_id: string | null
          refund_id: string | null
          school_id: string
          source_payment_id: string
          usage_type: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          created_at?: string
          created_by: string
          debtor_id: string
          id?: string
          invoice_id?: string | null
          refund_id?: string | null
          school_id: string
          source_payment_id: string
          usage_type: string
        }
        Update: {
          amount_paise?: number
          created_at?: string
          created_by?: string
          debtor_id?: string
          id?: string
          invoice_id?: string | null
          refund_id?: string | null
          school_id?: string
          source_payment_id?: string
          usage_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "debtor_credit_usages_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debtor_credit_usages_school_id_debtor_id_fkey"
            columns: ["school_id", "debtor_id"]
            isOneToOne: false
            referencedRelation: "debtor_accounts"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "debtor_credit_usages_school_id_invoice_id_fkey"
            columns: ["school_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "debtor_credit_usages_school_id_source_payment_id_fkey"
            columns: ["school_id", "source_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      delegations: {
        Row: {
          branch_id: string | null
          created_at: string
          delegate_profile_id: string
          expires_at: string
          grantor_profile_id: string
          id: string
          permission_code: string
          reason: string
          revoked_at: string | null
          school_id: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          created_at?: string
          delegate_profile_id: string
          expires_at: string
          grantor_profile_id: string
          id?: string
          permission_code: string
          reason: string
          revoked_at?: string | null
          school_id: string
          starts_at?: string
        }
        Update: {
          branch_id?: string | null
          created_at?: string
          delegate_profile_id?: string
          expires_at?: string
          grantor_profile_id?: string
          id?: string
          permission_code?: string
          reason?: string
          revoked_at?: string | null
          school_id?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delegations_delegate_profile_id_fkey"
            columns: ["delegate_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_grantor_profile_id_fkey"
            columns: ["grantor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "delegations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_documents: {
        Row: {
          byte_size: number
          created_at: string
          doc_type: string
          employee_id: string
          expires_on: string | null
          file_name: string
          id: string
          mime_type: string
          object_key: string
          school_id: string
          sha256_hex: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          byte_size: number
          created_at?: string
          doc_type: string
          employee_id: string
          expires_on?: string | null
          file_name: string
          id?: string
          mime_type: string
          object_key: string
          school_id: string
          sha256_hex: string
          uploaded_by?: string | null
        }
        Update: {
          byte_size?: number
          created_at?: string
          doc_type?: string
          employee_id?: string
          expires_on?: string | null
          file_name?: string
          id?: string
          mime_type?: string
          object_key?: string
          school_id?: string
          sha256_hex?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_documents_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_documents_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_salary_assignments: {
        Row: {
          amount_paise: number
          approved_by: string | null
          component_id: string
          created_at: string
          effective_from: string
          effective_until: string | null
          employee_id: string
          id: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          approved_by?: string | null
          component_id: string
          created_at?: string
          effective_from: string
          effective_until?: string | null
          employee_id: string
          id?: string
          school_id: string
        }
        Update: {
          amount_paise?: number
          approved_by?: string | null
          component_id?: string
          created_at?: string
          effective_from?: string
          effective_until?: string | null
          employee_id?: string
          id?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_salary_assignments_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_assignments_component_id_fkey"
            columns: ["component_id"]
            isOneToOne: false
            referencedRelation: "salary_components"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_assignments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          appointment_terms_safe: string | null
          branch_id: string | null
          created_at: string
          created_by: string | null
          credential_expires_on: string | null
          department_id: string | null
          designation: string
          employee_no: string
          employment_type: string
          exited_on: string | null
          full_name: string
          id: string
          joined_on: string | null
          profile_id: string | null
          reporting_to_employee_id: string | null
          school_id: string
          shift_id: string | null
          source_application_id: string | null
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          appointment_terms_safe?: string | null
          branch_id?: string | null
          created_at?: string
          created_by?: string | null
          credential_expires_on?: string | null
          department_id?: string | null
          designation: string
          employee_no: string
          employment_type?: string
          exited_on?: string | null
          full_name: string
          id?: string
          joined_on?: string | null
          profile_id?: string | null
          reporting_to_employee_id?: string | null
          school_id: string
          shift_id?: string | null
          source_application_id?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          appointment_terms_safe?: string | null
          branch_id?: string | null
          created_at?: string
          created_by?: string | null
          credential_expires_on?: string | null
          department_id?: string | null
          designation?: string
          employee_no?: string
          employment_type?: string
          exited_on?: string | null
          full_name?: string
          id?: string
          joined_on?: string | null
          profile_id?: string | null
          reporting_to_employee_id?: string | null
          school_id?: string
          shift_id?: string | null
          source_application_id?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employees_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "hr_departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_reporting_to_employee_id_fkey"
            columns: ["reporting_to_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "hr_shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_source_application_id_fkey"
            columns: ["source_application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      enquiries: {
        Row: {
          assigned_to: string | null
          category: string
          created_at: string
          email: string | null
          id: string
          message: string
          name: string
          phone: string
          reference_code: string
          resolution_note: string | null
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          category?: string
          created_at?: string
          email?: string | null
          id?: string
          message: string
          name: string
          phone: string
          reference_code: string
          resolution_note?: string | null
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          assigned_to?: string | null
          category?: string
          created_at?: string
          email?: string | null
          id?: string
          message?: string
          name?: string
          phone?: string
          reference_code?: string
          resolution_note?: string | null
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "enquiries_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enquiries_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      enrolments: {
        Row: {
          academic_year_id: string
          branch_id: string | null
          class_id: string | null
          created_at: string
          effective_from: string
          effective_to: string | null
          exit_reason: string | null
          id: string
          roll_no: number | null
          school_id: string
          section_id: string
          source_enrolment_id: string | null
          status: string
          student_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          branch_id?: string | null
          class_id?: string | null
          created_at?: string
          effective_from: string
          effective_to?: string | null
          exit_reason?: string | null
          id?: string
          roll_no?: number | null
          school_id: string
          section_id: string
          source_enrolment_id?: string | null
          status?: string
          student_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          branch_id?: string | null
          class_id?: string | null
          created_at?: string
          effective_from?: string
          effective_to?: string | null
          exit_reason?: string | null
          id?: string
          roll_no?: number | null
          school_id?: string
          section_id?: string
          source_enrolment_id?: string | null
          status?: string
          student_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "enrolments_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "enrolments_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "enrolments_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "fk_enrolments_branch"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "fk_enrolments_class"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "fk_enrolments_source"
            columns: ["school_id", "source_enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      exam_seating: {
        Row: {
          attendance_status: string
          enrolment_id: string
          id: string
          paper_id: string
          school_id: string
          seat_label: string
        }
        ComputedFields: never
        Insert: {
          attendance_status?: string
          enrolment_id: string
          id?: string
          paper_id: string
          school_id: string
          seat_label: string
        }
        Update: {
          attendance_status?: string
          enrolment_id?: string
          id?: string
          paper_id?: string
          school_id?: string
          seat_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_seating_school_id_enrolment_id_fkey"
            columns: ["school_id", "enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "exam_seating_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_seating_school_id_paper_id_fkey"
            columns: ["school_id", "paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      examinations: {
        Row: {
          academic_year_id: string
          created_at: string
          grading_version_id: string
          id: string
          name: string
          published_at: string | null
          school_id: string
          state: string
          term_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          created_at?: string
          grading_version_id: string
          id?: string
          name: string
          published_at?: string | null
          school_id: string
          state?: string
          term_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          created_at?: string
          grading_version_id?: string
          id?: string
          name?: string
          published_at?: string | null
          school_id?: string
          state?: string
          term_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "examinations_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "examinations_school_id_grading_version_id_fkey"
            columns: ["school_id", "grading_version_id"]
            isOneToOne: false
            referencedRelation: "grading_versions"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "examinations_school_id_term_id_fkey"
            columns: ["school_id", "term_id"]
            isOneToOne: false
            referencedRelation: "terms"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      expense_vouchers: {
        Row: {
          amount_paise: number
          approved_at: string | null
          approved_by: string | null
          branch_id: string | null
          budget_head: string
          created_at: string
          created_by: string
          description: string
          expense_date: string
          id: string
          payee_name: string
          posted_at: string | null
          school_id: string
          status: string
          voucher_no: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          budget_head: string
          created_at?: string
          created_by: string
          description: string
          expense_date: string
          id?: string
          payee_name: string
          posted_at?: string | null
          school_id: string
          status?: string
          voucher_no: string
        }
        Update: {
          amount_paise?: number
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          budget_head?: string
          created_at?: string
          created_by?: string
          description?: string
          expense_date?: string
          id?: string
          payee_name?: string
          posted_at?: string | null
          school_id?: string
          status?: string
          voucher_no?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_vouchers_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_vouchers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_vouchers_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "expense_vouchers_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      faculty_profiles: {
        Row: {
          bio: string | null
          consent_verified: boolean
          created_at: string
          created_by: string | null
          department: string
          designation: string
          display_name: string
          id: string
          media_asset_id: string | null
          qualification: string | null
          school_id: string
          sort_order: number
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          bio?: string | null
          consent_verified?: boolean
          created_at?: string
          created_by?: string | null
          department?: string
          designation: string
          display_name: string
          id?: string
          media_asset_id?: string | null
          qualification?: string | null
          school_id: string
          sort_order?: number
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          bio?: string | null
          consent_verified?: boolean
          created_at?: string
          created_by?: string | null
          department?: string
          designation?: string
          display_name?: string
          id?: string
          media_asset_id?: string | null
          qualification?: string | null
          school_id?: string
          sort_order?: number
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "faculty_profiles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faculty_profiles_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faculty_profiles_school_id_media_asset_id_fkey"
            columns: ["school_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "cms_media_assets"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      family_case_messages: {
        Row: {
          attachment_object_key: string | null
          author_profile_id: string
          body: string
          case_id: string
          created_at: string
          id: string
          is_staff_internal: boolean
          school_id: string
        }
        ComputedFields: never
        Insert: {
          attachment_object_key?: string | null
          author_profile_id: string
          body: string
          case_id: string
          created_at?: string
          id?: string
          is_staff_internal?: boolean
          school_id: string
        }
        Update: {
          attachment_object_key?: string | null
          author_profile_id?: string
          body?: string
          case_id?: string
          created_at?: string
          id?: string
          is_staff_internal?: boolean
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "family_case_messages_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "family_case_messages_school_id_case_id_fkey"
            columns: ["school_id", "case_id"]
            isOneToOne: false
            referencedRelation: "family_cases"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "family_case_messages_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      family_cases: {
        Row: {
          acknowledged_at: string | null
          appeal_note: string | null
          appeal_reviewed_by: string | null
          appeal_status: string | null
          assigned_to: string | null
          case_ref: string
          category: string
          closed_at: string | null
          created_at: string
          due_at: string | null
          escalated_at: string | null
          escalated_to: string | null
          feedback_note: string | null
          feedback_rating: number | null
          id: string
          implicated_profile_ids: string[]
          is_confidential: boolean
          opened_by: string
          school_id: string
          status: string
          student_id: string | null
          subject: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          appeal_note?: string | null
          appeal_reviewed_by?: string | null
          appeal_status?: string | null
          assigned_to?: string | null
          case_ref: string
          category: string
          closed_at?: string | null
          created_at?: string
          due_at?: string | null
          escalated_at?: string | null
          escalated_to?: string | null
          feedback_note?: string | null
          feedback_rating?: number | null
          id?: string
          implicated_profile_ids?: string[]
          is_confidential?: boolean
          opened_by: string
          school_id: string
          status?: string
          student_id?: string | null
          subject: string
          updated_at?: string
          version?: number
        }
        Update: {
          acknowledged_at?: string | null
          appeal_note?: string | null
          appeal_reviewed_by?: string | null
          appeal_status?: string | null
          assigned_to?: string | null
          case_ref?: string
          category?: string
          closed_at?: string | null
          created_at?: string
          due_at?: string | null
          escalated_at?: string | null
          escalated_to?: string | null
          feedback_note?: string | null
          feedback_rating?: number | null
          id?: string
          implicated_profile_ids?: string[]
          is_confidential?: boolean
          opened_by?: string
          school_id?: string
          status?: string
          student_id?: string | null
          subject?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "family_cases_appeal_reviewed_by_fkey"
            columns: ["appeal_reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "family_cases_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "family_cases_escalated_to_fkey"
            columns: ["escalated_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "family_cases_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "family_cases_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "family_cases_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          created_at: string
          description: string | null
          enabled: boolean
          id: string
          key: string
          school_id: string
          updated_at: string
          updated_by: string | null
          version: number
          wind_down_reason: string | null
          wind_down_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          key: string
          school_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          wind_down_reason?: string | null
          wind_down_started_at?: string | null
        }
        Update: {
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          key?: string
          school_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          wind_down_reason?: string | null
          wind_down_started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feature_flags_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feature_flags_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_plan_items: {
        Row: {
          amount_paise: number
          billing_months: number[] | null
          due_note: string | null
          effective_from: string | null
          effective_until: string | null
          fee_head: string
          fee_plan_id: string
          frequency: string
          id: string
          occurrence_code: string | null
          school_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          billing_months?: number[] | null
          due_note?: string | null
          effective_from?: string | null
          effective_until?: string | null
          fee_head: string
          fee_plan_id: string
          frequency?: string
          id?: string
          occurrence_code?: string | null
          school_id: string
          sort_order?: number
        }
        Update: {
          amount_paise?: number
          billing_months?: number[] | null
          due_note?: string | null
          effective_from?: string | null
          effective_until?: string | null
          fee_head?: string
          fee_plan_id?: string
          frequency?: string
          id?: string
          occurrence_code?: string | null
          school_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_plan_items_school_id_fee_plan_id_fkey"
            columns: ["school_id", "fee_plan_id"]
            isOneToOne: false
            referencedRelation: "fee_plans"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      fee_plans: {
        Row: {
          academic_year_id: string
          allow_unapplied_credit: boolean
          applicable_group: string
          approved_at: string | null
          approved_by: string | null
          branch_id: string | null
          class_id: string
          created_at: string
          created_by: string | null
          effective_from: string | null
          effective_until: string | null
          id: string
          label: string
          late_fee_rule: Json | null
          locale: string
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          revision_no: number
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          allow_unapplied_credit?: boolean
          applicable_group?: string
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          class_id: string
          created_at?: string
          created_by?: string | null
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          label: string
          late_fee_rule?: Json | null
          locale?: string
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_no?: number
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          allow_unapplied_credit?: boolean
          applicable_group?: string
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          class_id?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          label?: string
          late_fee_rule?: Json | null
          locale?: string
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_no?: number
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_plans_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_plans_branch_fk"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "fee_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_plans_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_plans_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "fee_plans_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "fee_plans_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_charge_intents: {
        Row: {
          amount_paise: number
          approved_by: string | null
          created_at: string
          description: string
          fee_head: string
          id: string
          occurrence_key: string
          posted_invoice_id: string | null
          proposed_by: string
          school_id: string
          source_id: string
          source_type: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          approved_by?: string | null
          created_at?: string
          description: string
          fee_head: string
          id?: string
          occurrence_key: string
          posted_invoice_id?: string | null
          proposed_by: string
          school_id: string
          source_id: string
          source_type: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          amount_paise?: number
          approved_by?: string | null
          created_at?: string
          description?: string
          fee_head?: string
          id?: string
          occurrence_key?: string
          posted_invoice_id?: string | null
          proposed_by?: string
          school_id?: string
          source_id?: string
          source_type?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_charge_intents_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_charge_intents_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_charge_intents_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_charge_intents_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      goods_receipt_lines: {
        Row: {
          accepted_qty: number
          delivered_qty: number
          goods_receipt_id: string
          id: string
          po_line_id: string
          rejected_qty: number
          rejection_reason: string | null
          school_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_qty: number
          delivered_qty: number
          goods_receipt_id: string
          id?: string
          po_line_id: string
          rejected_qty?: number
          rejection_reason?: string | null
          school_id: string
        }
        Update: {
          accepted_qty?: number
          delivered_qty?: number
          goods_receipt_id?: string
          id?: string
          po_line_id?: string
          rejected_qty?: number
          rejection_reason?: string | null
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goods_receipt_lines_goods_receipt_id_fkey"
            columns: ["goods_receipt_id"]
            isOneToOne: false
            referencedRelation: "goods_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_lines_po_line_id_fkey"
            columns: ["po_line_id"]
            isOneToOne: false
            referencedRelation: "purchase_order_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_lines_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      goods_receipts: {
        Row: {
          created_at: string
          id: string
          location_id: string
          note: string | null
          po_id: string
          receipt_no: string
          received_by: string
          received_on: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          location_id: string
          note?: string | null
          po_id: string
          receipt_no: string
          received_by: string
          received_on: string
          school_id: string
        }
        Update: {
          created_at?: string
          id?: string
          location_id?: string
          note?: string | null
          po_id?: string
          receipt_no?: string
          received_by?: string
          received_on?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goods_receipts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipts_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipts_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      grading_versions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          code: string
          created_by: string | null
          description: string | null
          effective_from: string
          id: string
          rules: NonNullable<Json>
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          code: string
          created_by?: string | null
          description?: string | null
          effective_from: string
          id?: string
          rules: NonNullable<Json>
          school_id: string
          status?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          code?: string
          created_by?: string | null
          description?: string | null
          effective_from?: string
          id?: string
          rules?: NonNullable<Json>
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "grading_versions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grading_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grading_versions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      guardian_student_links: {
        Row: {
          created_at: string
          ends_at: string | null
          evidence_object_key: string | null
          guardian_id: string
          id: string
          notes_private: string | null
          relationship: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          school_id: string
          scopes: string[]
          starts_at: string
          student_id: string
          updated_at: string
          verified_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ends_at?: string | null
          evidence_object_key?: string | null
          guardian_id: string
          id?: string
          notes_private?: string | null
          relationship: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          school_id: string
          scopes?: string[]
          starts_at?: string
          student_id: string
          updated_at?: string
          verified_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          ends_at?: string | null
          evidence_object_key?: string | null
          guardian_id?: string
          id?: string
          notes_private?: string | null
          relationship?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          school_id?: string
          scopes?: string[]
          starts_at?: string
          student_id?: string
          updated_at?: string
          verified_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "guardian_student_links_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guardian_student_links_school_id_guardian_id_fkey"
            columns: ["school_id", "guardian_id"]
            isOneToOne: false
            referencedRelation: "guardians"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "guardian_student_links_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "guardian_student_links_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      guardians: {
        Row: {
          created_at: string
          custody_restrictions: string | null
          email_candidate: string | null
          full_name: string
          id: string
          phone_candidate: string | null
          profile_id: string | null
          rejection_reason: string | null
          relationship_hint: string | null
          school_id: string
          updated_at: string
          verification_status: string
          verified_at: string | null
          verified_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custody_restrictions?: string | null
          email_candidate?: string | null
          full_name: string
          id?: string
          phone_candidate?: string | null
          profile_id?: string | null
          rejection_reason?: string | null
          relationship_hint?: string | null
          school_id: string
          updated_at?: string
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          custody_restrictions?: string | null
          email_candidate?: string | null
          full_name?: string
          id?: string
          phone_candidate?: string | null
          profile_id?: string | null
          rejection_reason?: string | null
          relationship_hint?: string | null
          school_id?: string
          updated_at?: string
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "guardians_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guardians_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guardians_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      health_visits: {
        Row: {
          clinical_note_private: string
          complaint_category: string
          created_at: string
          document_object_key: string | null
          family_summary_released: boolean
          family_summary_safe: string | null
          follow_up_action_private: string | null
          id: string
          recorded_by: string
          school_id: string
          student_id: string
          updated_at: string
          visit_date: string
        }
        ComputedFields: never
        Insert: {
          clinical_note_private: string
          complaint_category: string
          created_at?: string
          document_object_key?: string | null
          family_summary_released?: boolean
          family_summary_safe?: string | null
          follow_up_action_private?: string | null
          id?: string
          recorded_by: string
          school_id: string
          student_id: string
          updated_at?: string
          visit_date: string
        }
        Update: {
          clinical_note_private?: string
          complaint_category?: string
          created_at?: string
          document_object_key?: string | null
          family_summary_released?: boolean
          family_summary_safe?: string | null
          follow_up_action_private?: string | null
          id?: string
          recorded_by?: string
          school_id?: string
          student_id?: string
          updated_at?: string
          visit_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_visits_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_visits_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_visits_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_allocations: {
        Row: {
          allocated_by: string | null
          allocated_from: string
          allocated_until: string | null
          bed_id: string
          created_at: string
          id: string
          monthly_fee_paise: number
          school_id: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allocated_by?: string | null
          allocated_from: string
          allocated_until?: string | null
          bed_id: string
          created_at?: string
          id?: string
          monthly_fee_paise?: number
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          allocated_by?: string | null
          allocated_from?: string
          allocated_until?: string | null
          bed_id?: string
          created_at?: string
          id?: string
          monthly_fee_paise?: number
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hostel_allocations_allocated_by_fkey"
            columns: ["allocated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_allocations_bed_id_fkey"
            columns: ["bed_id"]
            isOneToOne: false
            referencedRelation: "hostel_beds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_allocations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_allocations_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_beds: {
        Row: {
          bed_code: string
          id: string
          room_id: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          bed_code: string
          id?: string
          room_id: string
          school_id: string
          status?: string
        }
        Update: {
          bed_code?: string
          id?: string
          room_id?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hostel_beds_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "hostel_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_beds_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_buildings: {
        Row: {
          branch_id: string | null
          code: string
          id: string
          name: string
          school_id: string
          status: string
          warden_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          code: string
          id?: string
          name: string
          school_id: string
          status?: string
          warden_profile_id?: string | null
        }
        Update: {
          branch_id?: string | null
          code?: string
          id?: string
          name?: string
          school_id?: string
          status?: string
          warden_profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hostel_buildings_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_buildings_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_buildings_warden_profile_id_fkey"
            columns: ["warden_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_leave_passes: {
        Row: {
          allocation_id: string
          approved_by: string | null
          created_at: string
          guardian_approved: boolean
          id: string
          out_actual_at: string | null
          out_planned_at: string
          reason_safe: string | null
          return_actual_at: string | null
          return_planned_at: string
          school_id: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allocation_id: string
          approved_by?: string | null
          created_at?: string
          guardian_approved?: boolean
          id?: string
          out_actual_at?: string | null
          out_planned_at: string
          reason_safe?: string | null
          return_actual_at?: string | null
          return_planned_at: string
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          allocation_id?: string
          approved_by?: string | null
          created_at?: string
          guardian_approved?: boolean
          id?: string
          out_actual_at?: string | null
          out_planned_at?: string
          reason_safe?: string | null
          return_actual_at?: string | null
          return_planned_at?: string
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hostel_leave_passes_allocation_id_fkey"
            columns: ["allocation_id"]
            isOneToOne: false
            referencedRelation: "hostel_allocations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_leave_passes_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_leave_passes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_leave_passes_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_roll_calls: {
        Row: {
          building_id: string
          id: string
          incident_note_safe: string | null
          recorded_at: string
          recorded_by: string | null
          roll_date: string
          school_id: string
          session_kind: string
          status: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          building_id: string
          id?: string
          incident_note_safe?: string | null
          recorded_at?: string
          recorded_by?: string | null
          roll_date: string
          school_id: string
          session_kind?: string
          status: string
          student_id: string
        }
        Update: {
          building_id?: string
          id?: string
          incident_note_safe?: string | null
          recorded_at?: string
          recorded_by?: string | null
          roll_date?: string
          school_id?: string
          session_kind?: string
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hostel_roll_calls_building_id_fkey"
            columns: ["building_id"]
            isOneToOne: false
            referencedRelation: "hostel_buildings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_roll_calls_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_roll_calls_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_roll_calls_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_rooms: {
        Row: {
          building_id: string
          capacity: number
          id: string
          room_no: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          building_id: string
          capacity: number
          id?: string
          room_no: string
          school_id: string
          status?: string
        }
        Update: {
          building_id?: string
          capacity?: number
          id?: string
          room_no?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hostel_rooms_building_id_fkey"
            columns: ["building_id"]
            isOneToOne: false
            referencedRelation: "hostel_buildings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_rooms_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_departments: {
        Row: {
          branch_id: string | null
          code: string
          created_at: string
          head_profile_id: string | null
          id: string
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          code: string
          created_at?: string
          head_profile_id?: string | null
          id?: string
          name: string
          school_id: string
          status?: string
        }
        Update: {
          branch_id?: string | null
          code?: string
          created_at?: string
          head_profile_id?: string | null
          id?: string
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hr_departments_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_departments_head_profile_id_fkey"
            columns: ["head_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_departments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_shifts: {
        Row: {
          code: string
          created_at: string
          ends_time: string
          id: string
          name: string
          school_id: string
          starts_time: string
          status: string
          weekly_off_days: number[]
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          ends_time: string
          id?: string
          name: string
          school_id: string
          starts_time: string
          status?: string
          weekly_off_days?: number[]
        }
        Update: {
          code?: string
          created_at?: string
          ends_time?: string
          id?: string
          name?: string
          school_id?: string
          starts_time?: string
          status?: string
          weekly_off_days?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "hr_shifts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          actor_profile_id: string
          created_at: string
          id: string
          idem_key: string
          operation: string
          payload_hash: string
          response_body: NonNullable<Json>
          response_status: number
          school_id: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id: string
          created_at?: string
          id?: string
          idem_key: string
          operation: string
          payload_hash: string
          response_body: NonNullable<Json>
          response_status: number
          school_id: string
        }
        Update: {
          actor_profile_id?: string
          created_at?: string
          id?: string
          idem_key?: string
          operation?: string
          payload_hash?: string
          response_body?: NonNullable<Json>
          response_status?: number
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "idempotency_keys_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "idempotency_keys_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_messages: {
        Row: {
          action_link: string | null
          body: string
          category: string
          created_at: string
          event_id: string | null
          event_key: string
          id: string
          quarantined: boolean
          read_at: string | null
          recipient_profile_id: string
          required_scope: string | null
          school_id: string
          student_id: string | null
          subject_type: string
          title: string
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          body: string
          category?: string
          created_at?: string
          event_id?: string | null
          event_key: string
          id?: string
          quarantined?: boolean
          read_at?: string | null
          recipient_profile_id: string
          required_scope?: string | null
          school_id: string
          student_id?: string | null
          subject_type?: string
          title: string
        }
        Update: {
          action_link?: string | null
          body?: string
          category?: string
          created_at?: string
          event_id?: string | null
          event_key?: string
          id?: string
          quarantined?: boolean
          read_at?: string | null
          recipient_profile_id?: string
          required_scope?: string | null
          school_id?: string
          student_id?: string | null
          subject_type?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_messages_recipient_profile_id_fkey"
            columns: ["recipient_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_messages_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_messages_student_fk"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      inventory_assets: {
        Row: {
          asset_tag: string
          created_at: string
          custodian_profile_id: string | null
          id: string
          item_id: string
          location_id: string | null
          school_id: string
          serial_no: string | null
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          asset_tag: string
          created_at?: string
          custodian_profile_id?: string | null
          id?: string
          item_id: string
          location_id?: string | null
          school_id: string
          serial_no?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          asset_tag?: string
          created_at?: string
          custodian_profile_id?: string | null
          id?: string
          item_id?: string
          location_id?: string | null
          school_id?: string
          serial_no?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "inventory_assets_custodian_profile_id_fkey"
            columns: ["custodian_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_assets_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_assets_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_assets_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_items: {
        Row: {
          created_at: string
          id: string
          item_kind: string
          name: string
          reorder_level: number
          school_id: string
          sku: string
          status: string
          store_product_id: string | null
          unit: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_kind?: string
          name: string
          reorder_level?: number
          school_id: string
          sku: string
          status?: string
          store_product_id?: string | null
          unit?: string
        }
        Update: {
          created_at?: string
          id?: string
          item_kind?: string
          name?: string
          reorder_level?: number
          school_id?: string
          sku?: string
          status?: string
          store_product_id?: string | null
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_store_product_id_fkey"
            columns: ["store_product_id"]
            isOneToOne: false
            referencedRelation: "store_products"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_locations: {
        Row: {
          branch_id: string | null
          code: string
          id: string
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          code: string
          id?: string
          name: string
          school_id: string
          status?: string
        }
        Update: {
          branch_id?: string | null
          code?: string
          id?: string
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_locations_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_locations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_suppliers: {
        Row: {
          code: string
          contact_phone_masked: string | null
          gstin_masked: string | null
          id: string
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          code: string
          contact_phone_masked?: string | null
          gstin_masked?: string | null
          id?: string
          name: string
          school_id: string
          status?: string
        }
        Update: {
          code?: string
          contact_phone_masked?: string | null
          gstin_masked?: string | null
          id?: string
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_suppliers_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          channel: string
          consumed_at: string | null
          created_at: string
          created_by: string
          expires_at: string
          id: string
          intended_contact: string
          intended_role_id: string
          school_id: string
          student_link_payload: Json | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          consumed_at?: string | null
          created_at?: string
          created_by: string
          expires_at: string
          id?: string
          intended_contact: string
          intended_role_id: string
          school_id: string
          student_link_payload?: Json | null
          token_hash: string
        }
        Update: {
          channel?: string
          consumed_at?: string | null
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          intended_contact?: string
          intended_role_id?: string
          school_id?: string
          student_link_payload?: Json | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_intended_role_id_fkey"
            columns: ["intended_role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_adjustments: {
        Row: {
          amount_paise: number
          applied_at: string | null
          approved_by: string | null
          created_at: string
          created_by: string
          credit_note_excess_paise: number
          id: string
          invoice_id: string
          kind: string
          reason: string
          school_id: string
          sign: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          applied_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by: string
          credit_note_excess_paise?: number
          id?: string
          invoice_id: string
          kind: string
          reason: string
          school_id: string
          sign: string
          status?: string
        }
        Update: {
          amount_paise?: number
          applied_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string
          credit_note_excess_paise?: number
          id?: string
          invoice_id?: string
          kind?: string
          reason?: string
          school_id?: string
          sign?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_adjustments_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_adjustments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_adjustments_school_id_invoice_id_fkey"
            columns: ["school_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      invoice_lines: {
        Row: {
          amount_paise: number
          description: string | null
          fee_head: string
          id: string
          invoice_id: string
          occurrence_key: string | null
          school_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          description?: string | null
          fee_head: string
          id?: string
          invoice_id: string
          occurrence_key?: string | null
          school_id: string
        }
        Update: {
          amount_paise?: number
          description?: string | null
          fee_head?: string
          id?: string
          invoice_id?: string
          occurrence_key?: string | null
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_lines_school_id_invoice_id_fkey"
            columns: ["school_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      invoices: {
        Row: {
          academic_year_id: string
          billing_batch_id: string | null
          billing_key: string
          concession_paise: number
          created_at: string
          debtor_id: string
          description: string | null
          due_date: string
          fee_plan_id: string | null
          id: string
          period_label: string | null
          school_id: string
          source_type: string
          state: string
          total_paise: number
          updated_at: string
          version: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          billing_batch_id?: string | null
          billing_key: string
          concession_paise?: number
          created_at?: string
          debtor_id: string
          description?: string | null
          due_date: string
          fee_plan_id?: string | null
          id?: string
          period_label?: string | null
          school_id: string
          source_type?: string
          state?: string
          total_paise: number
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          academic_year_id?: string
          billing_batch_id?: string | null
          billing_key?: string
          concession_paise?: number
          created_at?: string
          debtor_id?: string
          description?: string | null
          due_date?: string
          fee_plan_id?: string | null
          id?: string
          period_label?: string | null
          school_id?: string
          source_type?: string
          state?: string
          total_paise?: number
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_batch_fk"
            columns: ["school_id", "billing_batch_id"]
            isOneToOne: false
            referencedRelation: "billing_batches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "invoices_plan_fk"
            columns: ["school_id", "fee_plan_id"]
            isOneToOne: false
            referencedRelation: "fee_plans"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "invoices_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "invoices_school_id_debtor_id_fkey"
            columns: ["school_id", "debtor_id"]
            isOneToOne: false
            referencedRelation: "debtor_accounts"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "invoices_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      issued_certificates: {
        Row: {
          certificate_type: string
          created_at: string
          id: string
          issued_by: string
          issued_on: string
          pdf_attempts: number
          pdf_error: string | null
          pdf_object_key: string | null
          pdf_status: string
          pdf_updated_at: string | null
          replaces_certificate_id: string | null
          request_id: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          school_id: string
          serial_no: string
          snapshot_json: NonNullable<Json>
          student_id: string
          template_snapshot: NonNullable<Json>
          verification_code_hash: string
        }
        ComputedFields: never
        Insert: {
          certificate_type: string
          created_at?: string
          id?: string
          issued_by: string
          issued_on: string
          pdf_attempts?: number
          pdf_error?: string | null
          pdf_object_key?: string | null
          pdf_status?: string
          pdf_updated_at?: string | null
          replaces_certificate_id?: string | null
          request_id: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          school_id: string
          serial_no: string
          snapshot_json?: NonNullable<Json>
          student_id: string
          template_snapshot?: NonNullable<Json>
          verification_code_hash: string
        }
        Update: {
          certificate_type?: string
          created_at?: string
          id?: string
          issued_by?: string
          issued_on?: string
          pdf_attempts?: number
          pdf_error?: string | null
          pdf_object_key?: string | null
          pdf_status?: string
          pdf_updated_at?: string | null
          replaces_certificate_id?: string | null
          request_id?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          school_id?: string
          serial_no?: string
          snapshot_json?: NonNullable<Json>
          student_id?: string
          template_snapshot?: NonNullable<Json>
          verification_code_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "issued_certificates_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issued_certificates_replaces_certificate_id_fkey"
            columns: ["replaces_certificate_id"]
            isOneToOne: false
            referencedRelation: "issued_certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issued_certificates_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "certificate_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issued_certificates_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issued_certificates_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issued_certificates_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      job_applications: {
        Row: {
          applicant_name: string
          contact_email: string | null
          contact_phone: string
          created_at: string
          id: string
          internal_note: string | null
          reference_code: string
          resume_bytes: number | null
          resume_mime: string | null
          resume_object_key: string | null
          resume_sha256: string | null
          reviewed_by: string | null
          school_id: string
          status: string
          summary: string | null
          updated_at: string
          vacancy_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          applicant_name: string
          contact_email?: string | null
          contact_phone: string
          created_at?: string
          id?: string
          internal_note?: string | null
          reference_code: string
          resume_bytes?: number | null
          resume_mime?: string | null
          resume_object_key?: string | null
          resume_sha256?: string | null
          reviewed_by?: string | null
          school_id: string
          status?: string
          summary?: string | null
          updated_at?: string
          vacancy_id: string
          version?: number
        }
        Update: {
          applicant_name?: string
          contact_email?: string | null
          contact_phone?: string
          created_at?: string
          id?: string
          internal_note?: string | null
          reference_code?: string
          resume_bytes?: number | null
          resume_mime?: string | null
          resume_object_key?: string | null
          resume_sha256?: string | null
          reviewed_by?: string | null
          school_id?: string
          status?: string
          summary?: string | null
          updated_at?: string
          vacancy_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_school_id_vacancy_id_fkey"
            columns: ["school_id", "vacancy_id"]
            isOneToOne: false
            referencedRelation: "job_vacancies"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      job_vacancies: {
        Row: {
          closes_on: string | null
          created_at: string
          created_by: string | null
          department: string
          description: string
          employment_type: string
          id: string
          opens_on: string | null
          qualifications: string | null
          school_id: string
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          closes_on?: string | null
          created_at?: string
          created_by?: string | null
          department: string
          description: string
          employment_type?: string
          id?: string
          opens_on?: string | null
          qualifications?: string | null
          school_id: string
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          closes_on?: string | null
          created_at?: string
          created_by?: string | null
          department?: string
          description?: string
          employment_type?: string
          id?: string
          opens_on?: string | null
          qualifications?: string | null
          school_id?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_vacancies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_vacancies_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_entries: {
        Row: {
          entry_ref: string
          id: string
          memo: string | null
          posted_at: string
          posted_by: string
          posted_date: string
          school_id: string
          settled_date: string | null
          source_id: string
          source_type: string
        }
        ComputedFields: never
        Insert: {
          entry_ref: string
          id?: string
          memo?: string | null
          posted_at?: string
          posted_by: string
          posted_date: string
          school_id: string
          settled_date?: string | null
          source_id: string
          source_type: string
        }
        Update: {
          entry_ref?: string
          id?: string
          memo?: string | null
          posted_at?: string
          posted_by?: string
          posted_date?: string
          school_id?: string
          settled_date?: string | null
          source_id?: string
          source_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_posted_by_fkey"
            columns: ["posted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_entries_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_lines: {
        Row: {
          account_code: string
          credit_paise: number
          debit_paise: number
          id: string
          journal_entry_id: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          credit_paise?: number
          debit_paise?: number
          id?: string
          journal_entry_id: string
          school_id: string
        }
        Update: {
          account_code?: string
          credit_paise?: number
          debit_paise?: number
          id?: string
          journal_entry_id?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_lines_school_id_journal_entry_id_fkey"
            columns: ["school_id", "journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      lesson_plans: {
        Row: {
          content: string
          created_at: string
          id: string
          is_template: boolean
          planned_date: string | null
          school_id: string
          section_id: string
          status: string
          subject_id: string
          teacher_profile_id: string
          title: string
          topic_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          is_template?: boolean
          planned_date?: string | null
          school_id: string
          section_id: string
          status?: string
          subject_id: string
          teacher_profile_id: string
          title: string
          topic_id?: string | null
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_template?: boolean
          planned_date?: string | null
          school_id?: string
          section_id?: string
          status?: string
          subject_id?: string
          teacher_profile_id?: string
          title?: string
          topic_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_plans_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_plans_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "lesson_plans_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "lesson_plans_school_id_topic_id_fkey"
            columns: ["school_id", "topic_id"]
            isOneToOne: false
            referencedRelation: "lesson_topics"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "lesson_plans_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_topics: {
        Row: {
          academic_year_id: string
          class_id: string
          code: string
          covered_on: string | null
          id: string
          is_covered: boolean
          school_id: string
          sort_order: number
          subject_id: string
          summary: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          class_id: string
          code: string
          covered_on?: string | null
          id?: string
          is_covered?: boolean
          school_id: string
          sort_order?: number
          subject_id: string
          summary?: string | null
          title: string
        }
        Update: {
          academic_year_id?: string
          class_id?: string
          code?: string
          covered_on?: string | null
          id?: string
          is_covered?: boolean
          school_id?: string
          sort_order?: number
          subject_id?: string
          summary?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_topics_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "lesson_topics_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "lesson_topics_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_topics_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      library_copies: {
        Row: {
          accession_no: string
          acquisition_source: string | null
          availability: string
          barcode: string
          condition: string
          created_at: string
          id: string
          replacement_cost_paise: number
          school_id: string
          shelf_location: string | null
          title_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          accession_no: string
          acquisition_source?: string | null
          availability?: string
          barcode: string
          condition?: string
          created_at?: string
          id?: string
          replacement_cost_paise?: number
          school_id: string
          shelf_location?: string | null
          title_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          accession_no?: string
          acquisition_source?: string | null
          availability?: string
          barcode?: string
          condition?: string
          created_at?: string
          id?: string
          replacement_cost_paise?: number
          school_id?: string
          shelf_location?: string | null
          title_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_copies_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_copies_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: false
            referencedRelation: "library_titles"
            referencedColumns: ["id"]
          },
        ]
      }
      library_holds: {
        Row: {
          copy_id: string | null
          created_at: string
          expires_on: string | null
          id: string
          queue_position: number
          requester_profile_id: string
          requester_student_id: string | null
          school_id: string
          status: string
          title_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          copy_id?: string | null
          created_at?: string
          expires_on?: string | null
          id?: string
          queue_position?: number
          requester_profile_id: string
          requester_student_id?: string | null
          school_id: string
          status?: string
          title_id: string
          updated_at?: string
        }
        Update: {
          copy_id?: string | null
          created_at?: string
          expires_on?: string | null
          id?: string
          queue_position?: number
          requester_profile_id?: string
          requester_student_id?: string | null
          school_id?: string
          status?: string
          title_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_holds_copy_id_fkey"
            columns: ["copy_id"]
            isOneToOne: false
            referencedRelation: "library_copies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_holds_requester_profile_id_fkey"
            columns: ["requester_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_holds_requester_student_id_fkey"
            columns: ["requester_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_holds_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_holds_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: false
            referencedRelation: "library_titles"
            referencedColumns: ["id"]
          },
        ]
      }
      library_loans: {
        Row: {
          borrower_profile_id: string
          borrower_student_id: string | null
          charge_intent_id: string | null
          copy_id: string
          created_at: string
          due_on: string
          id: string
          issued_by: string | null
          issued_on: string
          note: string | null
          renewal_count: number
          returned_at: string | null
          returned_by: string | null
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          borrower_profile_id: string
          borrower_student_id?: string | null
          charge_intent_id?: string | null
          copy_id: string
          created_at?: string
          due_on: string
          id?: string
          issued_by?: string | null
          issued_on: string
          note?: string | null
          renewal_count?: number
          returned_at?: string | null
          returned_by?: string | null
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          borrower_profile_id?: string
          borrower_student_id?: string | null
          charge_intent_id?: string | null
          copy_id?: string
          created_at?: string
          due_on?: string
          id?: string
          issued_by?: string | null
          issued_on?: string
          note?: string | null
          renewal_count?: number
          returned_at?: string | null
          returned_by?: string | null
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_loans_borrower_profile_id_fkey"
            columns: ["borrower_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_loans_borrower_student_id_fkey"
            columns: ["borrower_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_loans_copy_id_fkey"
            columns: ["copy_id"]
            isOneToOne: false
            referencedRelation: "library_copies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_loans_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_loans_returned_by_fkey"
            columns: ["returned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_loans_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      library_stocktake_lines: {
        Row: {
          copy_id: string
          id: string
          note: string | null
          observed_status: string
          scanned_at: string
          school_id: string
          stocktake_id: string
        }
        ComputedFields: never
        Insert: {
          copy_id: string
          id?: string
          note?: string | null
          observed_status: string
          scanned_at?: string
          school_id: string
          stocktake_id: string
        }
        Update: {
          copy_id?: string
          id?: string
          note?: string | null
          observed_status?: string
          scanned_at?: string
          school_id?: string
          stocktake_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_stocktake_lines_copy_id_fkey"
            columns: ["copy_id"]
            isOneToOne: false
            referencedRelation: "library_copies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_stocktake_lines_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_stocktake_lines_stocktake_id_fkey"
            columns: ["stocktake_id"]
            isOneToOne: false
            referencedRelation: "library_stocktakes"
            referencedColumns: ["id"]
          },
        ]
      }
      library_stocktakes: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          label: string
          school_id: string
          started_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          label: string
          school_id: string
          started_by?: string | null
          status?: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          label?: string
          school_id?: string
          started_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_stocktakes_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_stocktakes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_stocktakes_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      library_titles: {
        Row: {
          authors: string
          category: string | null
          created_at: string
          edition: string | null
          id: string
          isbn: string | null
          language: string
          publisher: string | null
          school_id: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          authors: string
          category?: string | null
          created_at?: string
          edition?: string | null
          id?: string
          isbn?: string | null
          language?: string
          publisher?: string | null
          school_id: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          authors?: string
          category?: string | null
          created_at?: string
          edition?: string | null
          id?: string
          isbn?: string | null
          language?: string
          publisher?: string | null
          school_id?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_titles_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      marks: {
        Row: {
          created_at: string
          enrolment_id: string
          entered_by: string
          id: string
          outcome: string
          paper_id: string
          reason: string | null
          revision: number
          school_id: string
          score: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enrolment_id: string
          entered_by: string
          id?: string
          outcome: string
          paper_id: string
          reason?: string | null
          revision?: number
          school_id: string
          score?: number | null
        }
        Update: {
          created_at?: string
          enrolment_id?: string
          entered_by?: string
          id?: string
          outcome?: string
          paper_id?: string
          reason?: string | null
          revision?: number
          school_id?: string
          score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "marks_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marks_school_id_enrolment_id_fkey"
            columns: ["school_id", "enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "marks_school_id_paper_id_fkey"
            columns: ["school_id", "paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      memberships: {
        Row: {
          branch_id: string | null
          created_at: string
          granted_by: string | null
          id: string
          profile_id: string
          role_id: string
          school_id: string
          status: string
          updated_at: string
          valid_from: string
          valid_to: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          created_at?: string
          granted_by?: string | null
          id?: string
          profile_id: string
          role_id: string
          school_id: string
          status?: string
          updated_at?: string
          valid_from?: string
          valid_to?: string | null
          version?: number
        }
        Update: {
          branch_id?: string | null
          created_at?: string
          granted_by?: string | null
          id?: string
          profile_id?: string
          role_id?: string
          school_id?: string
          status?: string
          updated_at?: string
          valid_from?: string
          valid_to?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "memberships_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "memberships_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      migration_batches: {
        Row: {
          checkpoint_group: number
          checksum_sha256: string
          committed_at: string | null
          conflict_count: number
          create_count: number
          created_at: string
          created_by: string
          created_count: number
          duplicate_count: number
          excluded_count: number
          id: string
          link_count: number
          mapping_version: string | null
          matched_count: number
          mode: string
          plan_digest: string | null
          reject_count: number
          rejected_count: number
          school_id: string
          snapshot_taken_at: string | null
          source: string
          source_session: string | null
          status: string
          summary_json: NonNullable<Json>
          target_schema_version: string | null
          total_rows: number
          unchanged_count: number
          unresolved_count: number
          update_count: number
        }
        ComputedFields: never
        Insert: {
          checkpoint_group?: number
          checksum_sha256: string
          committed_at?: string | null
          conflict_count?: number
          create_count?: number
          created_at?: string
          created_by: string
          created_count?: number
          duplicate_count?: number
          excluded_count?: number
          id?: string
          link_count?: number
          mapping_version?: string | null
          matched_count?: number
          mode?: string
          plan_digest?: string | null
          reject_count?: number
          rejected_count?: number
          school_id: string
          snapshot_taken_at?: string | null
          source: string
          source_session?: string | null
          status?: string
          summary_json?: NonNullable<Json>
          target_schema_version?: string | null
          total_rows?: number
          unchanged_count?: number
          unresolved_count?: number
          update_count?: number
        }
        Update: {
          checkpoint_group?: number
          checksum_sha256?: string
          committed_at?: string | null
          conflict_count?: number
          create_count?: number
          created_at?: string
          created_by?: string
          created_count?: number
          duplicate_count?: number
          excluded_count?: number
          id?: string
          link_count?: number
          mapping_version?: string | null
          matched_count?: number
          mode?: string
          plan_digest?: string | null
          reject_count?: number
          rejected_count?: number
          school_id?: string
          snapshot_taken_at?: string | null
          source?: string
          source_session?: string | null
          status?: string
          summary_json?: NonNullable<Json>
          target_schema_version?: string | null
          total_rows?: number
          unchanged_count?: number
          unresolved_count?: number
          update_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "migration_batches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "migration_batches_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      migration_mapping_versions: {
        Row: {
          created_at: string
          created_by: string | null
          digest_sha256: string
          id: string
          mapping_json: NonNullable<Json>
          school_id: string
          source_system: string
          version_tag: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          digest_sha256: string
          id?: string
          mapping_json: NonNullable<Json>
          school_id: string
          source_system: string
          version_tag: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          digest_sha256?: string
          id?: string
          mapping_json?: NonNullable<Json>
          school_id?: string
          source_system?: string
          version_tag?: string
        }
        Relationships: [
          {
            foreignKeyName: "migration_mapping_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "migration_mapping_versions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      migration_merge_reviews: {
        Row: {
          applied_at: string | null
          approved_at: string | null
          approved_by: string | null
          created_at: string
          dependency_preview: NonNullable<Json>
          id: string
          proposed_by: string
          reason: string
          reverted_at: string | null
          school_id: string
          source_student_id: string
          status: string
          target_student_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          dependency_preview?: NonNullable<Json>
          id?: string
          proposed_by: string
          reason: string
          reverted_at?: string | null
          school_id: string
          source_student_id: string
          status?: string
          target_student_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          applied_at?: string | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          dependency_preview?: NonNullable<Json>
          id?: string
          proposed_by?: string
          reason?: string
          reverted_at?: string | null
          school_id?: string
          source_student_id?: string
          status?: string
          target_student_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "migration_merge_reviews_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "migration_merge_reviews_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "migration_merge_reviews_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "migration_merge_reviews_school_id_source_student_id_fkey"
            columns: ["school_id", "source_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "migration_merge_reviews_school_id_target_student_id_fkey"
            columns: ["school_id", "target_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      migration_staging_rows: {
        Row: {
          batch_id: string
          checkpoint_group: number | null
          decided_at: string | null
          decided_by: string | null
          decision_reason: string | null
          decision_status: string
          field_errors: NonNullable<Json>
          id: string
          raw_data: NonNullable<Json>
          reason: string | null
          row_hash: string
          school_id: string
          source_key: string
          source_session: string
          target_student_id: string | null
          terminal_label: string | null
          validation_status: string
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          checkpoint_group?: number | null
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          decision_status?: string
          field_errors?: NonNullable<Json>
          id?: string
          raw_data: NonNullable<Json>
          reason?: string | null
          row_hash: string
          school_id: string
          source_key: string
          source_session?: string
          target_student_id?: string | null
          terminal_label?: string | null
          validation_status: string
        }
        Update: {
          batch_id?: string
          checkpoint_group?: number | null
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          decision_status?: string
          field_errors?: NonNullable<Json>
          id?: string
          raw_data?: NonNullable<Json>
          reason?: string | null
          row_hash?: string
          school_id?: string
          source_key?: string
          source_session?: string
          target_student_id?: string | null
          terminal_label?: string | null
          validation_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_mig_staging_target_student"
            columns: ["school_id", "target_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "migration_staging_rows_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "migration_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "migration_staging_rows_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mobile_push_devices: {
        Row: {
          app_kind: string
          app_version: string
          created_at: string
          device_key_hash: string
          device_label: string
          id: string
          last_seen_at: string
          platform: string
          profile_id: string
          push_opt_in: boolean
          push_token_hash: string | null
          revoked_at: string | null
          school_id: string
        }
        ComputedFields: never
        Insert: {
          app_kind: string
          app_version?: string
          created_at?: string
          device_key_hash: string
          device_label: string
          id?: string
          last_seen_at?: string
          platform: string
          profile_id: string
          push_opt_in?: boolean
          push_token_hash?: string | null
          revoked_at?: string | null
          school_id: string
        }
        Update: {
          app_kind?: string
          app_version?: string
          created_at?: string
          device_key_hash?: string
          device_label?: string
          id?: string
          last_seen_at?: string
          platform?: string
          profile_id?: string
          push_opt_in?: boolean
          push_token_hash?: string | null
          revoked_at?: string | null
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mobile_push_devices_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mobile_push_devices_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      notices: {
        Row: {
          action_link: string | null
          body: string
          category: string
          created_at: string
          created_by: string | null
          expire_at: string | null
          id: string
          locale: string
          publish_at: string | null
          reviewed_by: string | null
          school_id: string
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          body: string
          category?: string
          created_at?: string
          created_by?: string | null
          expire_at?: string | null
          id?: string
          locale?: string
          publish_at?: string | null
          reviewed_by?: string | null
          school_id: string
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          action_link?: string | null
          body?: string
          category?: string
          created_at?: string
          created_by?: string | null
          expire_at?: string | null
          id?: string
          locale?: string
          publish_at?: string | null
          reviewed_by?: string | null
          school_id?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "notices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notices_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notices_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_attempts: {
        Row: {
          attempt_no: number
          completed_at: string
          error_code: string | null
          id: string
          lease_token: string | null
          outbox_id: string
          outcome: string
          provider_message_id: string | null
          school_id: string
          started_at: string
          worker_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_no: number
          completed_at?: string
          error_code?: string | null
          id?: string
          lease_token?: string | null
          outbox_id: string
          outcome: string
          provider_message_id?: string | null
          school_id: string
          started_at?: string
          worker_id: string
        }
        Update: {
          attempt_no?: number
          completed_at?: string
          error_code?: string | null
          id?: string
          lease_token?: string | null
          outbox_id?: string
          outcome?: string
          provider_message_id?: string | null
          school_id?: string
          started_at?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_attempts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_attempts_school_id_outbox_id_fkey"
            columns: ["school_id", "outbox_id"]
            isOneToOne: false
            referencedRelation: "notification_outbox"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      notification_consents: {
        Row: {
          channel: string
          consented: boolean
          contact_hash: string | null
          id: string
          profile_id: string | null
          purpose: string
          recorded_at: string
          recorded_by: string | null
          school_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          consented: boolean
          contact_hash?: string | null
          id?: string
          profile_id?: string | null
          purpose: string
          recorded_at?: string
          recorded_by?: string | null
          school_id: string
          source: string
        }
        Update: {
          channel?: string
          consented?: boolean
          contact_hash?: string | null
          id?: string
          profile_id?: string | null
          purpose?: string
          recorded_at?: string
          recorded_by?: string | null
          school_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_consents_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_consents_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_consents_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_delivery_events: {
        Row: {
          event_status: string
          event_ts: string
          id: string
          outbox_id: string | null
          provider: string
          provider_message_id: string
          received_at: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          event_status: string
          event_ts: string
          id?: string
          outbox_id?: string | null
          provider: string
          provider_message_id: string
          received_at?: string
          school_id: string
        }
        Update: {
          event_status?: string
          event_ts?: string
          id?: string
          outbox_id?: string | null
          provider?: string
          provider_message_id?: string
          received_at?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_delivery_events_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_delivery_events_school_id_outbox_id_fkey"
            columns: ["school_id", "outbox_id"]
            isOneToOne: false
            referencedRelation: "notification_outbox"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      notification_outbox: {
        Row: {
          attempts: number
          category: string
          channel: string
          created_at: string
          destination_hash: string | null
          event_id: string
          id: string
          last_error: string | null
          lease_owner: string | null
          lease_token: string | null
          lease_until: string | null
          max_attempts: number
          next_attempt_at: string
          payload: NonNullable<Json>
          pre_activation: boolean
          provider_message_id: string | null
          recipient_id: string
          required_scope: string | null
          school_id: string
          status: string
          student_id: string | null
          template_key: string
          template_version: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          category?: string
          channel: string
          created_at?: string
          destination_hash?: string | null
          event_id: string
          id?: string
          last_error?: string | null
          lease_owner?: string | null
          lease_token?: string | null
          lease_until?: string | null
          max_attempts?: number
          next_attempt_at?: string
          payload?: NonNullable<Json>
          pre_activation?: boolean
          provider_message_id?: string | null
          recipient_id: string
          required_scope?: string | null
          school_id: string
          status?: string
          student_id?: string | null
          template_key: string
          template_version?: number
          updated_at?: string
        }
        Update: {
          attempts?: number
          category?: string
          channel?: string
          created_at?: string
          destination_hash?: string | null
          event_id?: string
          id?: string
          last_error?: string | null
          lease_owner?: string | null
          lease_token?: string | null
          lease_until?: string | null
          max_attempts?: number
          next_attempt_at?: string
          payload?: NonNullable<Json>
          pre_activation?: boolean
          provider_message_id?: string | null
          recipient_id?: string
          required_scope?: string | null
          school_id?: string
          status?: string
          student_id?: string | null
          template_key?: string
          template_version?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_outbox_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_outbox_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_outbox_student_fk"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          category: string
          channel: string
          created_at: string
          digest_enabled: boolean
          enabled: boolean
          id: string
          preferred_locale: string | null
          profile_id: string | null
          quiet_hours_end: string | null
          quiet_hours_start: string | null
          school_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          channel: string
          created_at?: string
          digest_enabled?: boolean
          enabled?: boolean
          id?: string
          preferred_locale?: string | null
          profile_id?: string | null
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          school_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          category?: string
          channel?: string
          created_at?: string
          digest_enabled?: boolean
          enabled?: boolean
          id?: string
          preferred_locale?: string | null
          profile_id?: string | null
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          school_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_preferences_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_templates: {
        Row: {
          allowed_variables: string[]
          approved_at: string | null
          approved_by: string | null
          category: string
          channel: string
          created_at: string
          created_by: string | null
          effective_from: string | null
          effective_until: string | null
          html_template: string | null
          id: string
          locale: string
          provider_template_name: string | null
          review_note: string | null
          school_id: string
          status: string
          subject_template: string | null
          template_key: string
          text_template: string
          updated_at: string
          version_no: number
        }
        ComputedFields: never
        Insert: {
          allowed_variables?: string[]
          approved_at?: string | null
          approved_by?: string | null
          category?: string
          channel: string
          created_at?: string
          created_by?: string | null
          effective_from?: string | null
          effective_until?: string | null
          html_template?: string | null
          id?: string
          locale: string
          provider_template_name?: string | null
          review_note?: string | null
          school_id: string
          status?: string
          subject_template?: string | null
          template_key: string
          text_template: string
          updated_at?: string
          version_no?: number
        }
        Update: {
          allowed_variables?: string[]
          approved_at?: string | null
          approved_by?: string | null
          category?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string | null
          effective_until?: string | null
          html_template?: string | null
          id?: string
          locale?: string
          provider_template_name?: string | null
          review_note?: string | null
          school_id?: string
          status?: string
          subject_template?: string | null
          template_key?: string
          text_template?: string
          updated_at?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "notification_templates_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_templates_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      opening_balances: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          branch_id: string | null
          created_at: string
          created_by: string
          effective_date: string
          id: string
          opening_bank_paise: number
          opening_cash_paise: number
          reason: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          created_at?: string
          created_by: string
          effective_date: string
          id?: string
          opening_bank_paise?: number
          opening_cash_paise?: number
          reason: string
          school_id: string
          status?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          branch_id?: string | null
          created_at?: string
          created_by?: string
          effective_date?: string
          id?: string
          opening_bank_paise?: number
          opening_cash_paise?: number
          reason?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "opening_balances_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opening_balances_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opening_balances_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "opening_balances_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      page_revisions: {
        Row: {
          author_id: string
          blocks: NonNullable<Json>
          created_at: string
          expire_at: string | null
          id: string
          page_id: string
          previous_revision_id: string | null
          publish_at: string | null
          review_note: string | null
          reviewed_by: string | null
          revision_no: number
          school_id: string
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          author_id: string
          blocks?: NonNullable<Json>
          created_at?: string
          expire_at?: string | null
          id?: string
          page_id: string
          previous_revision_id?: string | null
          publish_at?: string | null
          review_note?: string | null
          reviewed_by?: string | null
          revision_no: number
          school_id: string
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          author_id?: string
          blocks?: NonNullable<Json>
          created_at?: string
          expire_at?: string | null
          id?: string
          page_id?: string
          previous_revision_id?: string | null
          publish_at?: string | null
          review_note?: string | null
          reviewed_by?: string | null
          revision_no?: number
          school_id?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "page_revisions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_revisions_previous_revision_id_fkey"
            columns: ["previous_revision_id"]
            isOneToOne: false
            referencedRelation: "page_revisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_revisions_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_revisions_school_id_page_id_fkey"
            columns: ["school_id", "page_id"]
            isOneToOne: false
            referencedRelation: "pages"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      pages: {
        Row: {
          created_at: string
          id: string
          is_system: boolean
          locale: string
          published_revision_id: string | null
          school_id: string
          seo_description: string | null
          seo_title: string | null
          slug: string
          summary: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_system?: boolean
          locale?: string
          published_revision_id?: string | null
          school_id: string
          seo_description?: string | null
          seo_title?: string | null
          slug: string
          summary?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          is_system?: boolean
          locale?: string
          published_revision_id?: string | null
          school_id?: string
          seo_description?: string | null
          seo_title?: string | null
          slug?: string
          summary?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "pages_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      papers: {
        Row: {
          component_code: string
          component_type: string
          ends_at: string | null
          exam_date: string | null
          examination_id: string
          id: string
          invigilator_profile_id: string | null
          max_score: number
          pass_score: number | null
          room_id: string | null
          school_id: string
          section_id: string
          starts_at: string | null
          subject_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          component_code?: string
          component_type?: string
          ends_at?: string | null
          exam_date?: string | null
          examination_id: string
          id?: string
          invigilator_profile_id?: string | null
          max_score: number
          pass_score?: number | null
          room_id?: string | null
          school_id: string
          section_id: string
          starts_at?: string | null
          subject_id: string
          weight?: number
        }
        Update: {
          component_code?: string
          component_type?: string
          ends_at?: string | null
          exam_date?: string | null
          examination_id?: string
          id?: string
          invigilator_profile_id?: string | null
          max_score?: number
          pass_score?: number | null
          room_id?: string | null
          school_id?: string
          section_id?: string
          starts_at?: string | null
          subject_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "papers_invigilator_profile_id_fkey"
            columns: ["invigilator_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "papers_room_fk"
            columns: ["school_id", "room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "papers_school_id_examination_id_fkey"
            columns: ["school_id", "examination_id"]
            isOneToOne: false
            referencedRelation: "examinations"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "papers_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "papers_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      payment_allocations: {
        Row: {
          amount_paise: number
          created_at: string
          id: string
          invoice_id: string
          payment_id: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          created_at?: string
          id?: string
          invoice_id: string
          payment_id: string
          school_id: string
        }
        Update: {
          amount_paise?: number
          created_at?: string
          id?: string
          invoice_id?: string
          payment_id?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_allocations_school_id_invoice_id_fkey"
            columns: ["school_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_school_id_payment_id_fkey"
            columns: ["school_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      payment_claims: {
        Row: {
          amount_paise: number
          clarification_note: string | null
          clarification_response: string | null
          created_at: string
          id: string
          idempotency_key: string | null
          instruction_id: string
          matched_credit_id: string | null
          method: string
          normalized_ref: string
          original_ref: string
          proof_intent_id: string | null
          proof_object_key: string | null
          review_reason: string | null
          reviewed_by: string | null
          school_id: string
          status: string
          submitted_by: string | null
          submitted_by_application_id: string | null
          tracking_code: string
          transaction_id: string | null
          transfer_date: string
          updated_at: string
          version: number
          withdrawn_at: string | null
          withdrawn_reason: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          clarification_note?: string | null
          clarification_response?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          instruction_id: string
          matched_credit_id?: string | null
          method?: string
          normalized_ref: string
          original_ref: string
          proof_intent_id?: string | null
          proof_object_key?: string | null
          review_reason?: string | null
          reviewed_by?: string | null
          school_id: string
          status?: string
          submitted_by?: string | null
          submitted_by_application_id?: string | null
          tracking_code: string
          transaction_id?: string | null
          transfer_date: string
          updated_at?: string
          version?: number
          withdrawn_at?: string | null
          withdrawn_reason?: string | null
        }
        Update: {
          amount_paise?: number
          clarification_note?: string | null
          clarification_response?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          instruction_id?: string
          matched_credit_id?: string | null
          method?: string
          normalized_ref?: string
          original_ref?: string
          proof_intent_id?: string | null
          proof_object_key?: string | null
          review_reason?: string | null
          reviewed_by?: string | null
          school_id?: string
          status?: string
          submitted_by?: string | null
          submitted_by_application_id?: string | null
          tracking_code?: string
          transaction_id?: string | null
          transfer_date?: string
          updated_at?: string
          version?: number
          withdrawn_at?: string | null
          withdrawn_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_claims_app_fk"
            columns: ["school_id", "submitted_by_application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_claims_proof_intent_fk"
            columns: ["school_id", "proof_intent_id"]
            isOneToOne: false
            referencedRelation: "payment_proof_intents"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_school_id_instruction_id_fkey"
            columns: ["school_id", "instruction_id"]
            isOneToOne: false
            referencedRelation: "payment_instructions"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_claims_school_id_matched_credit_id_fkey"
            columns: ["school_id", "matched_credit_id"]
            isOneToOne: false
            referencedRelation: "bank_credits"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_claims_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_destinations: {
        Row: {
          account_number_masked: string
          account_number_ref: string
          allowed_modes: string[]
          approved_at: string | null
          approved_by: string | null
          bank_confirmation_ref: string | null
          bank_name: string
          beneficiary_name: string
          branch_id: string | null
          branch_label: string | null
          created_at: string
          created_by: string
          disable_reason: string | null
          disabled_at: string | null
          disabled_by: string | null
          effective_from: string
          effective_to: string | null
          help_contact: string | null
          id: string
          ifsc_code: string
          reauth_confirmed_at: string | null
          receiving_account_key: string
          reference_instructions: string
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          school_id: string
          status: string
          supersedes_id: string | null
          updated_at: string
          upi_id: string | null
          upi_qr_payload: string | null
          version: number
          version_no: number
        }
        ComputedFields: never
        Insert: {
          account_number_masked: string
          account_number_ref: string
          allowed_modes?: string[]
          approved_at?: string | null
          approved_by?: string | null
          bank_confirmation_ref?: string | null
          bank_name: string
          beneficiary_name: string
          branch_id?: string | null
          branch_label?: string | null
          created_at?: string
          created_by: string
          disable_reason?: string | null
          disabled_at?: string | null
          disabled_by?: string | null
          effective_from: string
          effective_to?: string | null
          help_contact?: string | null
          id?: string
          ifsc_code: string
          reauth_confirmed_at?: string | null
          receiving_account_key: string
          reference_instructions: string
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          school_id: string
          status?: string
          supersedes_id?: string | null
          updated_at?: string
          upi_id?: string | null
          upi_qr_payload?: string | null
          version?: number
          version_no?: number
        }
        Update: {
          account_number_masked?: string
          account_number_ref?: string
          allowed_modes?: string[]
          approved_at?: string | null
          approved_by?: string | null
          bank_confirmation_ref?: string | null
          bank_name?: string
          beneficiary_name?: string
          branch_id?: string | null
          branch_label?: string | null
          created_at?: string
          created_by?: string
          disable_reason?: string | null
          disabled_at?: string | null
          disabled_by?: string | null
          effective_from?: string
          effective_to?: string | null
          help_contact?: string | null
          id?: string
          ifsc_code?: string
          reauth_confirmed_at?: string | null
          receiving_account_key?: string
          reference_instructions?: string
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          school_id?: string
          status?: string
          supersedes_id?: string | null
          updated_at?: string
          upi_id?: string | null
          upi_qr_payload?: string | null
          version?: number
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "payment_destinations_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_destinations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_destinations_disabled_by_fkey"
            columns: ["disabled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_destinations_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_destinations_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_destinations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_destinations_supersedes_fk"
            columns: ["school_id", "supersedes_id"]
            isOneToOne: false
            referencedRelation: "payment_destinations"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      payment_instructions: {
        Row: {
          allowed_modes: string[]
          amount_paise: number
          created_at: string
          created_by: string | null
          created_by_application_id: string | null
          debtor_id: string
          destination_id: string
          destination_version_no: number
          expires_at: string
          id: string
          instruction_ref: string
          policy_version: string
          proposed_allocations: NonNullable<Json>
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          allowed_modes?: string[]
          amount_paise: number
          created_at?: string
          created_by?: string | null
          created_by_application_id?: string | null
          debtor_id: string
          destination_id: string
          destination_version_no?: number
          expires_at: string
          id?: string
          instruction_ref: string
          policy_version?: string
          proposed_allocations: NonNullable<Json>
          school_id: string
          status?: string
        }
        Update: {
          allowed_modes?: string[]
          amount_paise?: number
          created_at?: string
          created_by?: string | null
          created_by_application_id?: string | null
          debtor_id?: string
          destination_id?: string
          destination_version_no?: number
          expires_at?: string
          id?: string
          instruction_ref?: string
          policy_version?: string
          proposed_allocations?: NonNullable<Json>
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_instructions_app_fk"
            columns: ["school_id", "created_by_application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_instructions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_instructions_school_id_debtor_id_fkey"
            columns: ["school_id", "debtor_id"]
            isOneToOne: false
            referencedRelation: "debtor_accounts"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_instructions_school_id_destination_id_fkey"
            columns: ["school_id", "destination_id"]
            isOneToOne: false
            referencedRelation: "payment_destinations"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      payment_proof_intents: {
        Row: {
          created_at: string
          expires_at: string
          finalized_at: string | null
          id: string
          instruction_id: string
          mime_type: string
          object_key: string
          original_filename: string
          scan_status: string
          school_id: string
          sha256_hex: string
          size_bytes: number
          uploader_application_id: string | null
          uploader_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          finalized_at?: string | null
          id?: string
          instruction_id: string
          mime_type: string
          object_key: string
          original_filename: string
          scan_status?: string
          school_id: string
          sha256_hex: string
          size_bytes: number
          uploader_application_id?: string | null
          uploader_profile_id?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string
          finalized_at?: string | null
          id?: string
          instruction_id?: string
          mime_type?: string
          object_key?: string
          original_filename?: string
          scan_status?: string
          school_id?: string
          sha256_hex?: string
          size_bytes?: number
          uploader_application_id?: string | null
          uploader_profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_proof_intents_school_id_instruction_id_fkey"
            columns: ["school_id", "instruction_id"]
            isOneToOne: false
            referencedRelation: "payment_instructions"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_proof_intents_school_id_uploader_application_id_fkey"
            columns: ["school_id", "uploader_application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payment_proof_intents_uploader_profile_id_fkey"
            columns: ["uploader_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_paise: number
          cash_session_id: string | null
          claim_id: string | null
          credit_id: string | null
          debtor_id: string
          id: string
          mode: string
          posted_at: string
          posted_by: string
          reference_masked: string | null
          school_id: string
          settled_at: string
          unapplied_credit_paise: number
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          cash_session_id?: string | null
          claim_id?: string | null
          credit_id?: string | null
          debtor_id: string
          id?: string
          mode: string
          posted_at?: string
          posted_by: string
          reference_masked?: string | null
          school_id: string
          settled_at: string
          unapplied_credit_paise?: number
        }
        Update: {
          amount_paise?: number
          cash_session_id?: string | null
          claim_id?: string | null
          credit_id?: string | null
          debtor_id?: string
          id?: string
          mode?: string
          posted_at?: string
          posted_by?: string
          reference_masked?: string | null
          school_id?: string
          settled_at?: string
          unapplied_credit_paise?: number
        }
        Relationships: [
          {
            foreignKeyName: "payments_cash_session_fk"
            columns: ["school_id", "cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payments_posted_by_fkey"
            columns: ["posted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_school_id_claim_id_fkey"
            columns: ["school_id", "claim_id"]
            isOneToOne: false
            referencedRelation: "payment_claims"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payments_school_id_credit_id_fkey"
            columns: ["school_id", "credit_id"]
            isOneToOne: false
            referencedRelation: "bank_credits"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "payments_school_id_debtor_id_fkey"
            columns: ["school_id", "debtor_id"]
            isOneToOne: false
            referencedRelation: "debtor_accounts"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      payroll_policies: {
        Row: {
          approved_at: string | null
          approved_by_accounts: string | null
          approved_by_hr: string | null
          attendance_cutoff_day: number
          created_at: string
          id: string
          notes_safe: string | null
          rounding_unit_paise: number
          school_id: string
          status: string
          version_code: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by_accounts?: string | null
          approved_by_hr?: string | null
          attendance_cutoff_day?: number
          created_at?: string
          id?: string
          notes_safe?: string | null
          rounding_unit_paise?: number
          school_id: string
          status?: string
          version_code: string
        }
        Update: {
          approved_at?: string | null
          approved_by_accounts?: string | null
          approved_by_hr?: string | null
          attendance_cutoff_day?: number
          created_at?: string
          id?: string
          notes_safe?: string | null
          rounding_unit_paise?: number
          school_id?: string
          status?: string
          version_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_policies_approved_by_accounts_fkey"
            columns: ["approved_by_accounts"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_policies_approved_by_hr_fkey"
            columns: ["approved_by_hr"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_policies_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_run_items: {
        Row: {
          allowance_total_paise: number
          base_pay_paise: number
          created_at: string
          deduction_lines: NonNullable<Json>
          deduction_total_paise: number
          earning_lines: NonNullable<Json>
          employee_id: string
          employee_profile_id: string | null
          gross_paise: number
          id: string
          net_paise: number
          related_item_id: string | null
          rounding_paise: number
          run_id: string
          school_id: string
          slip_released: boolean
          source_snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          allowance_total_paise?: number
          base_pay_paise?: number
          created_at?: string
          deduction_lines?: NonNullable<Json>
          deduction_total_paise?: number
          earning_lines?: NonNullable<Json>
          employee_id: string
          employee_profile_id?: string | null
          gross_paise?: number
          id?: string
          net_paise?: number
          related_item_id?: string | null
          rounding_paise?: number
          run_id: string
          school_id: string
          slip_released?: boolean
          source_snapshot?: NonNullable<Json>
        }
        Update: {
          allowance_total_paise?: number
          base_pay_paise?: number
          created_at?: string
          deduction_lines?: NonNullable<Json>
          deduction_total_paise?: number
          earning_lines?: NonNullable<Json>
          employee_id?: string
          employee_profile_id?: string | null
          gross_paise?: number
          id?: string
          net_paise?: number
          related_item_id?: string | null
          rounding_paise?: number
          run_id?: string
          school_id?: string
          slip_released?: boolean
          source_snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "payroll_run_items_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_items_employee_profile_id_fkey"
            columns: ["employee_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_items_related_item_id_fkey"
            columns: ["related_item_id"]
            isOneToOne: false
            referencedRelation: "payroll_run_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_items_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_runs: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          attendance_cutoff_date: string
          bank_export_test_only: boolean
          bank_settled: boolean
          branch_id: string | null
          created_at: string
          id: string
          locked_at: string | null
          period_month: string
          policy_id: string
          prepared_by: string | null
          released_at: string | null
          released_by: string | null
          replaces_run_id: string | null
          return_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          revision_no: number
          run_kind: string
          school_id: string
          status: string
          total_deductions_paise: number
          total_gross_paise: number
          total_net_paise: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          attendance_cutoff_date: string
          bank_export_test_only?: boolean
          bank_settled?: boolean
          branch_id?: string | null
          created_at?: string
          id?: string
          locked_at?: string | null
          period_month: string
          policy_id: string
          prepared_by?: string | null
          released_at?: string | null
          released_by?: string | null
          replaces_run_id?: string | null
          return_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_no?: number
          run_kind?: string
          school_id: string
          status?: string
          total_deductions_paise?: number
          total_gross_paise?: number
          total_net_paise?: number
          updated_at?: string
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          attendance_cutoff_date?: string
          bank_export_test_only?: boolean
          bank_settled?: boolean
          branch_id?: string | null
          created_at?: string
          id?: string
          locked_at?: string | null
          period_month?: string
          policy_id?: string
          prepared_by?: string | null
          released_at?: string | null
          released_by?: string | null
          replaces_run_id?: string | null
          return_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_no?: number
          run_kind?: string
          school_id?: string
          status?: string
          total_deductions_paise?: number
          total_gross_paise?: number
          total_net_paise?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "payroll_runs_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_policy_id_fkey"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "payroll_policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_prepared_by_fkey"
            columns: ["prepared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_released_by_fkey"
            columns: ["released_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_replaces_run_id_fkey"
            columns: ["replaces_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      period_slots: {
        Row: {
          academic_year_id: string
          day_of_week: number
          ends_at: string
          id: string
          kind: string
          label: string
          school_id: string
          slot_order: number
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          day_of_week: number
          ends_at: string
          id?: string
          kind?: string
          label: string
          school_id: string
          slot_order: number
          starts_at: string
        }
        Update: {
          academic_year_id?: string
          day_of_week?: number
          ends_at?: string
          id?: string
          kind?: string
          label?: string
          school_id?: string
          slot_order?: number
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "period_slots_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "period_slots_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          code: string
          description: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          description?: string | null
          id?: string
        }
        Update: {
          code?: string
          description?: string | null
          id?: string
        }
        Relationships: []
      }
      pickup_authorisations: {
        Row: {
          approved_by: string | null
          collector_name: string
          contact_phone_masked: string | null
          created_at: string
          guardian_id: string | null
          id: string
          id_evidence_ref_masked: string | null
          id_evidence_type: string
          is_restricted: boolean
          relationship: string
          requires_second_review: boolean
          restriction_instruction_safe: string | null
          revoked_by: string | null
          revoked_reason: string | null
          school_id: string
          status: string
          student_id: string
          updated_at: string
          valid_from: string
          valid_until: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          collector_name: string
          contact_phone_masked?: string | null
          created_at?: string
          guardian_id?: string | null
          id?: string
          id_evidence_ref_masked?: string | null
          id_evidence_type: string
          is_restricted?: boolean
          relationship: string
          requires_second_review?: boolean
          restriction_instruction_safe?: string | null
          revoked_by?: string | null
          revoked_reason?: string | null
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
          valid_from: string
          valid_until: string
          version?: number
        }
        Update: {
          approved_by?: string | null
          collector_name?: string
          contact_phone_masked?: string | null
          created_at?: string
          guardian_id?: string | null
          id?: string
          id_evidence_ref_masked?: string | null
          id_evidence_type?: string
          is_restricted?: boolean
          relationship?: string
          requires_second_review?: boolean
          restriction_instruction_safe?: string | null
          revoked_by?: string | null
          revoked_reason?: string | null
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
          valid_from?: string
          valid_until?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "pickup_authorisations_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_authorisations_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "guardians"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_authorisations_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_authorisations_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_authorisations_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_handovers: {
        Row: {
          authorisation_id: string | null
          collector_name: string
          completed_at: string | null
          conflict_flags: string[]
          created_at: string
          handover_date: string
          hold_reason: string | null
          id: string
          idempotency_key: string | null
          resolved_by: string | null
          resolved_note: string | null
          school_id: string
          status: string
          student_id: string
          updated_at: string
          verification_method: string
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          authorisation_id?: string | null
          collector_name: string
          completed_at?: string | null
          conflict_flags?: string[]
          created_at?: string
          handover_date: string
          hold_reason?: string | null
          id?: string
          idempotency_key?: string | null
          resolved_by?: string | null
          resolved_note?: string | null
          school_id: string
          status?: string
          student_id: string
          updated_at?: string
          verification_method: string
          verified_by?: string | null
        }
        Update: {
          authorisation_id?: string | null
          collector_name?: string
          completed_at?: string | null
          conflict_flags?: string[]
          created_at?: string
          handover_date?: string
          hold_reason?: string | null
          id?: string
          idempotency_key?: string | null
          resolved_by?: string | null
          resolved_note?: string | null
          school_id?: string
          status?: string
          student_id?: string
          updated_at?: string
          verification_method?: string
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pickup_handovers_authorisation_id_fkey"
            columns: ["authorisation_id"]
            isOneToOne: false
            referencedRelation: "pickup_authorisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_handovers_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_handovers_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_handovers_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_handovers_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          auth_user_id: string
          created_at: string
          display_name: string
          id: string
          locale: string
          login_id: string | null
          sessions_invalidated_at: string | null
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          created_at?: string
          display_name: string
          id?: string
          locale?: string
          login_id?: string | null
          sessions_invalidated_at?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          auth_user_id?: string
          created_at?: string
          display_name?: string
          id?: string
          locale?: string
          login_id?: string | null
          sessions_invalidated_at?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      ptm_slots: {
        Row: {
          booked_at: string | null
          booked_by_profile_id: string | null
          booked_student_id: string | null
          ends_at: string
          id: string
          room_label: string | null
          school_id: string
          slot_date: string
          starts_at: string
          status: string
          teacher_profile_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          booked_at?: string | null
          booked_by_profile_id?: string | null
          booked_student_id?: string | null
          ends_at: string
          id?: string
          room_label?: string | null
          school_id: string
          slot_date: string
          starts_at: string
          status?: string
          teacher_profile_id: string
          version?: number
        }
        Update: {
          booked_at?: string | null
          booked_by_profile_id?: string | null
          booked_student_id?: string | null
          ends_at?: string
          id?: string
          room_label?: string | null
          school_id?: string
          slot_date?: string
          starts_at?: string
          status?: string
          teacher_profile_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "ptm_slots_booked_by_profile_id_fkey"
            columns: ["booked_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ptm_slots_school_id_booked_student_id_fkey"
            columns: ["school_id", "booked_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "ptm_slots_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ptm_slots_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      publications: {
        Row: {
          body: string
          category: string
          created_at: string
          created_by: string | null
          effective_on: string | null
          expires_on: string | null
          file_bytes: number | null
          file_mime: string | null
          file_object_key: string | null
          id: string
          locale: string
          pub_type: string
          reviewed_by: string | null
          revision_no: number
          school_id: string
          sort_order: number
          status: string
          summary: string | null
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body?: string
          category?: string
          created_at?: string
          created_by?: string | null
          effective_on?: string | null
          expires_on?: string | null
          file_bytes?: number | null
          file_mime?: string | null
          file_object_key?: string | null
          id?: string
          locale?: string
          pub_type: string
          reviewed_by?: string | null
          revision_no?: number
          school_id: string
          sort_order?: number
          status?: string
          summary?: string | null
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          body?: string
          category?: string
          created_at?: string
          created_by?: string | null
          effective_on?: string | null
          expires_on?: string | null
          file_bytes?: number | null
          file_mime?: string | null
          file_object_key?: string | null
          id?: string
          locale?: string
          pub_type?: string
          reviewed_by?: string | null
          revision_no?: number
          school_id?: string
          sort_order?: number
          status?: string
          summary?: string | null
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "publications_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publications_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_lines: {
        Row: {
          accepted_qty: number
          id: string
          item_id: string
          ordered_qty: number
          po_id: string
          school_id: string
          unit_price_paise: number
        }
        ComputedFields: never
        Insert: {
          accepted_qty?: number
          id?: string
          item_id: string
          ordered_qty: number
          po_id: string
          school_id: string
          unit_price_paise: number
        }
        Update: {
          accepted_qty?: number
          id?: string
          item_id?: string
          ordered_qty?: number
          po_id?: string
          school_id?: string
          unit_price_paise?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          approved_by: string | null
          budget_id: string | null
          committed_paise: number
          created_at: string
          created_by: string
          id: string
          po_no: string
          recognised_paise: number
          released_commitment_paise: number
          requisition_id: string | null
          school_id: string
          status: string
          supplier_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          budget_id?: string | null
          committed_paise: number
          created_at?: string
          created_by: string
          id?: string
          po_no: string
          recognised_paise?: number
          released_commitment_paise?: number
          requisition_id?: string | null
          school_id: string
          status?: string
          supplier_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          approved_by?: string | null
          budget_id?: string | null
          committed_paise?: number
          created_at?: string
          created_by?: string
          id?: string
          po_no?: string
          recognised_paise?: number
          released_commitment_paise?: number
          requisition_id?: string | null
          school_id?: string
          status?: string
          supplier_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_requisition_id_fkey"
            columns: ["requisition_id"]
            isOneToOne: false
            referencedRelation: "purchase_requisitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "inventory_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_requisitions: {
        Row: {
          approved_by: string | null
          budget_id: string | null
          created_at: string
          estimated_paise: number
          id: string
          purpose: string
          req_no: string
          requested_by: string
          school_id: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          budget_id?: string | null
          created_at?: string
          estimated_paise?: number
          id?: string
          purpose: string
          req_no: string
          requested_by: string
          school_id: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          approved_by?: string | null
          budget_id?: string | null
          created_at?: string
          estimated_paise?: number
          id?: string
          purpose?: string
          req_no?: string
          requested_by?: string
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_requisitions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_requisitions_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_requisitions_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_requisitions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_attempts: {
        Row: {
          answers: NonNullable<Json>
          attempt_no: number
          id: string
          max_score: number | null
          needs_teacher_review: boolean
          quiz_id: string
          school_id: string
          score: number | null
          status: string
          student_id: string
          submitted_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          attempt_no: number
          id?: string
          max_score?: number | null
          needs_teacher_review?: boolean
          quiz_id: string
          school_id: string
          score?: number | null
          status?: string
          student_id: string
          submitted_at?: string
        }
        Update: {
          answers?: NonNullable<Json>
          attempt_no?: number
          id?: string
          max_score?: number | null
          needs_teacher_review?: boolean
          quiz_id?: string
          school_id?: string
          score?: number | null
          status?: string
          student_id?: string
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_school_id_quiz_id_fkey"
            columns: ["school_id", "quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "quiz_attempts_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      quiz_questions: {
        Row: {
          approved_by: string | null
          class_id: string
          correct_answer: string | null
          created_at: string
          created_by: string
          explanation: string | null
          id: string
          max_marks: number
          options: NonNullable<Json>
          prompt: string
          question_type: string
          school_id: string
          status: string
          subject_id: string
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          class_id: string
          correct_answer?: string | null
          created_at?: string
          created_by: string
          explanation?: string | null
          id?: string
          max_marks?: number
          options?: NonNullable<Json>
          prompt: string
          question_type: string
          school_id: string
          status?: string
          subject_id: string
          topic_id?: string | null
        }
        Update: {
          approved_by?: string | null
          class_id?: string
          correct_answer?: string | null
          created_at?: string
          created_by?: string
          explanation?: string | null
          id?: string
          max_marks?: number
          options?: NonNullable<Json>
          prompt?: string
          question_type?: string
          school_id?: string
          status?: string
          subject_id?: string
          topic_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quiz_questions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_questions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_questions_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "quiz_questions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_questions_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "quiz_questions_school_id_topic_id_fkey"
            columns: ["school_id", "topic_id"]
            isOneToOne: false
            referencedRelation: "lesson_topics"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      quizzes: {
        Row: {
          attempt_limit: number
          available_from: string | null
          available_until: string | null
          created_at: string
          created_by: string
          id: string
          instructions: string
          is_practice: boolean
          question_ids: string[]
          release_answers_at: string | null
          school_id: string
          section_id: string
          status: string
          subject_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          attempt_limit?: number
          available_from?: string | null
          available_until?: string | null
          created_at?: string
          created_by: string
          id?: string
          instructions?: string
          is_practice?: boolean
          question_ids?: string[]
          release_answers_at?: string | null
          school_id: string
          section_id: string
          status?: string
          subject_id: string
          title: string
        }
        Update: {
          attempt_limit?: number
          available_from?: string | null
          available_until?: string | null
          created_at?: string
          created_by?: string
          id?: string
          instructions?: string
          is_practice?: boolean
          question_ids?: string[]
          release_answers_at?: string | null
          school_id?: string
          section_id?: string
          status?: string
          subject_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quizzes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quizzes_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "quizzes_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      re_evaluation_requests: {
        Row: {
          created_at: string
          decision_note: string | null
          enrolment_id: string
          examination_id: string
          id: string
          new_outcome: string | null
          new_report_id: string | null
          new_score: number | null
          paper_id: string
          reason: string
          requested_by: string
          resolved_at: string | null
          reviewed_by: string | null
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision_note?: string | null
          enrolment_id: string
          examination_id: string
          id?: string
          new_outcome?: string | null
          new_report_id?: string | null
          new_score?: number | null
          paper_id: string
          reason: string
          requested_by: string
          resolved_at?: string | null
          reviewed_by?: string | null
          school_id: string
          status?: string
        }
        Update: {
          created_at?: string
          decision_note?: string | null
          enrolment_id?: string
          examination_id?: string
          id?: string
          new_outcome?: string | null
          new_report_id?: string | null
          new_score?: number | null
          paper_id?: string
          reason?: string
          requested_by?: string
          resolved_at?: string | null
          reviewed_by?: string | null
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "re_evaluation_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "re_evaluation_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "re_evaluation_requests_school_id_enrolment_id_fkey"
            columns: ["school_id", "enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "re_evaluation_requests_school_id_examination_id_fkey"
            columns: ["school_id", "examination_id"]
            isOneToOne: false
            referencedRelation: "examinations"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "re_evaluation_requests_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "re_evaluation_requests_school_id_paper_id_fkey"
            columns: ["school_id", "paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      receipt_sequences: {
        Row: {
          last_serial: number
          school_id: string
          series: string
        }
        ComputedFields: never
        Insert: {
          last_serial?: number
          school_id: string
          series: string
        }
        Update: {
          last_serial?: number
          school_id?: string
          series?: string
        }
        Relationships: [
          {
            foreignKeyName: "receipt_sequences_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      receipts: {
        Row: {
          id: string
          issued_at: string
          payment_id: string
          school_id: string
          serial: number
          series: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          id?: string
          issued_at?: string
          payment_id: string
          school_id: string
          serial: number
          series: string
          snapshot: NonNullable<Json>
        }
        Update: {
          id?: string
          issued_at?: string
          payment_id?: string
          school_id?: string
          serial?: number
          series?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "receipts_school_id_payment_id_fkey"
            columns: ["school_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      refunds: {
        Row: {
          amount_paise: number
          approved_at: string | null
          approved_by: string | null
          bank_debit_ref: string | null
          bank_debited_at: string | null
          debit_confirmed_at: string | null
          debit_confirmed_by: string | null
          debtor_id: string | null
          decline_reason: string | null
          id: string
          payment_id: string
          reason: string
          requested_at: string
          requested_by: string
          reversal_id: string | null
          school_id: string
          status: string
          unapplied_credit_only: boolean
          version: number
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          approved_at?: string | null
          approved_by?: string | null
          bank_debit_ref?: string | null
          bank_debited_at?: string | null
          debit_confirmed_at?: string | null
          debit_confirmed_by?: string | null
          debtor_id?: string | null
          decline_reason?: string | null
          id?: string
          payment_id: string
          reason: string
          requested_at?: string
          requested_by: string
          reversal_id?: string | null
          school_id: string
          status?: string
          unapplied_credit_only?: boolean
          version?: number
        }
        Update: {
          amount_paise?: number
          approved_at?: string | null
          approved_by?: string | null
          bank_debit_ref?: string | null
          bank_debited_at?: string | null
          debit_confirmed_at?: string | null
          debit_confirmed_by?: string | null
          debtor_id?: string | null
          decline_reason?: string | null
          id?: string
          payment_id?: string
          reason?: string
          requested_at?: string
          requested_by?: string
          reversal_id?: string | null
          school_id?: string
          status?: string
          unapplied_credit_only?: boolean
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "refunds_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_debit_confirmed_by_fkey"
            columns: ["debit_confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_debtor_fk"
            columns: ["school_id", "debtor_id"]
            isOneToOne: false
            referencedRelation: "debtor_accounts"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "refunds_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_reversal_fk"
            columns: ["school_id", "reversal_id"]
            isOneToOne: false
            referencedRelation: "reversals"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "refunds_school_id_payment_id_fkey"
            columns: ["school_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      report_snapshots: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          enrolment_id: string
          examination_id: string
          id: string
          is_current: boolean
          pdf_object_key: string | null
          policy_snapshot: NonNullable<Json>
          released_at: string | null
          released_by: string | null
          revision: number
          revision_reason: string | null
          school_id: string
          school_snapshot: NonNullable<Json>
          snapshot: NonNullable<Json>
          state: string
          superseded_by_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          enrolment_id: string
          examination_id: string
          id?: string
          is_current?: boolean
          pdf_object_key?: string | null
          policy_snapshot?: NonNullable<Json>
          released_at?: string | null
          released_by?: string | null
          revision?: number
          revision_reason?: string | null
          school_id: string
          school_snapshot?: NonNullable<Json>
          snapshot: NonNullable<Json>
          state?: string
          superseded_by_id?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          enrolment_id?: string
          examination_id?: string
          id?: string
          is_current?: boolean
          pdf_object_key?: string | null
          policy_snapshot?: NonNullable<Json>
          released_at?: string | null
          released_by?: string | null
          revision?: number
          revision_reason?: string | null
          school_id?: string
          school_snapshot?: NonNullable<Json>
          snapshot?: NonNullable<Json>
          state?: string
          superseded_by_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "report_snapshots_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_snapshots_released_by_fkey"
            columns: ["released_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_snapshots_school_id_enrolment_id_fkey"
            columns: ["school_id", "enrolment_id"]
            isOneToOne: false
            referencedRelation: "enrolments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "report_snapshots_school_id_examination_id_fkey"
            columns: ["school_id", "examination_id"]
            isOneToOne: false
            referencedRelation: "examinations"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      restricted_access_logs: {
        Row: {
          access_action: string
          actor_profile_id: string
          created_at: string
          domain: string
          id: string
          purpose: string
          record_id: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          access_action: string
          actor_profile_id: string
          created_at?: string
          domain: string
          id?: string
          purpose: string
          record_id: string
          school_id: string
        }
        Update: {
          access_action?: string
          actor_profile_id?: string
          created_at?: string
          domain?: string
          id?: string
          purpose?: string
          record_id?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "restricted_access_logs_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restricted_access_logs_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      reversal_allocations: {
        Row: {
          amount_paise: number
          created_at: string
          id: string
          invoice_id: string
          reversal_id: string
          school_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          created_at?: string
          id?: string
          invoice_id: string
          reversal_id: string
          school_id: string
        }
        Update: {
          amount_paise?: number
          created_at?: string
          id?: string
          invoice_id?: string
          reversal_id?: string
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reversal_allocations_school_id_invoice_id_fkey"
            columns: ["school_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "reversal_allocations_school_id_reversal_id_fkey"
            columns: ["school_id", "reversal_id"]
            isOneToOne: false
            referencedRelation: "reversals"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      reversals: {
        Row: {
          amount_paise: number
          approved_at: string | null
          approved_by: string | null
          created_by: string
          decline_reason: string | null
          id: string
          payment_id: string
          posted_at: string | null
          reason: string
          replacement_payment_id: string | null
          requested_at: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          approved_at?: string | null
          approved_by?: string | null
          created_by: string
          decline_reason?: string | null
          id?: string
          payment_id: string
          posted_at?: string | null
          reason: string
          replacement_payment_id?: string | null
          requested_at?: string
          school_id: string
          status?: string
        }
        Update: {
          amount_paise?: number
          approved_at?: string | null
          approved_by?: string | null
          created_by?: string
          decline_reason?: string | null
          id?: string
          payment_id?: string
          posted_at?: string | null
          reason?: string
          replacement_payment_id?: string | null
          requested_at?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reversals_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reversals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reversals_replacement_fk"
            columns: ["school_id", "replacement_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "reversals_school_id_payment_id_fkey"
            columns: ["school_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          permission_id: string
          role_id: string
        }
        ComputedFields: never
        Insert: {
          permission_id: string
          role_id: string
        }
        Update: {
          permission_id?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          code: string
          description: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          code?: string
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      rooms: {
        Row: {
          branch_id: string | null
          capacity: number
          code: string
          created_at: string
          id: string
          kind: string
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          capacity: number
          code: string
          created_at?: string
          id?: string
          kind?: string
          name: string
          school_id: string
          status?: string
        }
        Update: {
          branch_id?: string | null
          capacity?: number
          code?: string
          created_at?: string
          id?: string
          kind?: string
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "rooms_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_components: {
        Row: {
          code: string
          default_amount_paise: number
          effective_from: string
          effective_until: string | null
          id: string
          kind: string
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          code: string
          default_amount_paise?: number
          effective_from: string
          effective_until?: string | null
          id?: string
          kind: string
          name: string
          school_id: string
          status?: string
        }
        Update: {
          code?: string
          default_amount_paise?: number
          effective_from?: string
          effective_until?: string | null
          id?: string
          kind?: string
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_components_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      school_settings_private: {
        Row: {
          additional_locales: string[]
          allow_unapplied_credit: boolean
          created_at: string
          currency: string
          default_locale: string
          domain: string
          excess_credit_policy_approved: boolean
          excess_credit_policy_approved_at: string | null
          excess_credit_policy_approved_by: string | null
          external_activation_at: string | null
          external_delivery_enabled: boolean
          id: string
          mfa_enforced_for_staff: boolean
          quiet_hours_end: string | null
          quiet_hours_start: string | null
          receipt_series_bank: string | null
          receipt_series_cash: string | null
          school_id: string
          short_name: string
          smtp_reply_department: string | null
          smtp_sender_label: string | null
          strict_offline_mode: boolean
          timezone: string
          updated_at: string
          updated_by: string | null
          version: number
          whatsapp_window_hours: number
        }
        ComputedFields: never
        Insert: {
          additional_locales?: string[]
          allow_unapplied_credit?: boolean
          created_at?: string
          currency?: string
          default_locale?: string
          domain: string
          excess_credit_policy_approved?: boolean
          excess_credit_policy_approved_at?: string | null
          excess_credit_policy_approved_by?: string | null
          external_activation_at?: string | null
          external_delivery_enabled?: boolean
          id?: string
          mfa_enforced_for_staff?: boolean
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          receipt_series_bank?: string | null
          receipt_series_cash?: string | null
          school_id: string
          short_name: string
          smtp_reply_department?: string | null
          smtp_sender_label?: string | null
          strict_offline_mode?: boolean
          timezone?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          whatsapp_window_hours?: number
        }
        Update: {
          additional_locales?: string[]
          allow_unapplied_credit?: boolean
          created_at?: string
          currency?: string
          default_locale?: string
          domain?: string
          excess_credit_policy_approved?: boolean
          excess_credit_policy_approved_at?: string | null
          excess_credit_policy_approved_by?: string | null
          external_activation_at?: string | null
          external_delivery_enabled?: boolean
          id?: string
          mfa_enforced_for_staff?: boolean
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          receipt_series_bank?: string | null
          receipt_series_cash?: string | null
          school_id?: string
          short_name?: string
          smtp_reply_department?: string | null
          smtp_sender_label?: string | null
          strict_offline_mode?: boolean
          timezone?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          whatsapp_window_hours?: number
        }
        Relationships: [
          {
            foreignKeyName: "school_settings_private_excess_credit_policy_approved_by_fkey"
            columns: ["excess_credit_policy_approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_settings_private_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_settings_private_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      school_settings_public: {
        Row: {
          academic_session: string | null
          affiliation_code: string | null
          block_city: string | null
          country: string
          created_at: string
          district: string | null
          domain: string | null
          draft_payload: Json | null
          draft_updated_at: string | null
          draft_updated_by: string | null
          email: string | null
          id: string
          office_hours: string | null
          phone: string | null
          pin_code: string | null
          principal_name: string | null
          road: string | null
          school_id: string
          school_name: string
          short_name: string | null
          social_links: NonNullable<Json>
          state: string | null
          status: string
          updated_at: string
          updated_by: string | null
          version: number
          village: string | null
        }
        ComputedFields: never
        Insert: {
          academic_session?: string | null
          affiliation_code?: string | null
          block_city?: string | null
          country?: string
          created_at?: string
          district?: string | null
          domain?: string | null
          draft_payload?: Json | null
          draft_updated_at?: string | null
          draft_updated_by?: string | null
          email?: string | null
          id?: string
          office_hours?: string | null
          phone?: string | null
          pin_code?: string | null
          principal_name?: string | null
          road?: string | null
          school_id: string
          school_name: string
          short_name?: string | null
          social_links?: NonNullable<Json>
          state?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          village?: string | null
        }
        Update: {
          academic_session?: string | null
          affiliation_code?: string | null
          block_city?: string | null
          country?: string
          created_at?: string
          district?: string | null
          domain?: string | null
          draft_payload?: Json | null
          draft_updated_at?: string | null
          draft_updated_by?: string | null
          email?: string | null
          id?: string
          office_hours?: string | null
          phone?: string | null
          pin_code?: string | null
          principal_name?: string | null
          road?: string | null
          school_id?: string
          school_name?: string
          short_name?: string | null
          social_links?: NonNullable<Json>
          state?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          village?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "school_settings_public_draft_updated_by_fkey"
            columns: ["draft_updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_settings_public_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_settings_public_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      schools: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
          status: string
          timezone: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
          status?: string
          timezone?: string
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
          status?: string
          timezone?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      seat_quotas: {
        Row: {
          academic_year_id: string
          class_id: string
          created_at: string
          enrolled_seats: number
          held_seats: number
          id: string
          reserved_seats: number
          school_id: string
          total_seats: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          class_id: string
          created_at?: string
          enrolled_seats?: number
          held_seats?: number
          id?: string
          reserved_seats?: number
          school_id: string
          total_seats: number
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          class_id?: string
          created_at?: string
          enrolled_seats?: number
          held_seats?: number
          id?: string
          reserved_seats?: number
          school_id?: string
          total_seats?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "seat_quotas_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "seat_quotas_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      sections: {
        Row: {
          capacity: number
          class_id: string
          created_at: string
          id: string
          name: string
          school_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          capacity?: number
          class_id: string
          created_at?: string
          id?: string
          name: string
          school_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          capacity?: number
          class_id?: string
          created_at?: string
          id?: string
          name?: string
          school_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "sections_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      source_crosswalks: {
        Row: {
          batch_id: string | null
          created_at: string
          field_provenance: NonNullable<Json>
          id: string
          school_id: string
          source_entity: string
          source_id: string
          source_session: string
          source_system: string
          target_id: string
          target_table: string
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          created_at?: string
          field_provenance?: NonNullable<Json>
          id?: string
          school_id: string
          source_entity: string
          source_id: string
          source_session?: string
          source_system: string
          target_id: string
          target_table: string
        }
        Update: {
          batch_id?: string | null
          created_at?: string
          field_provenance?: NonNullable<Json>
          id?: string
          school_id?: string
          source_entity?: string
          source_id?: string
          source_session?: string
          source_system?: string
          target_id?: string
          target_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "source_crosswalks_school_id_batch_id_fkey"
            columns: ["school_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "migration_batches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "source_crosswalks_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_attendance_entries: {
        Row: {
          approved_by: string | null
          check_in_at: string | null
          check_out_at: string | null
          correction_reason: string | null
          created_at: string
          employee_id: string
          id: string
          recorded_by: string | null
          school_id: string
          source_leave_id: string | null
          status: string
          updated_at: string
          version: number
          work_date: string
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          check_in_at?: string | null
          check_out_at?: string | null
          correction_reason?: string | null
          created_at?: string
          employee_id: string
          id?: string
          recorded_by?: string | null
          school_id: string
          source_leave_id?: string | null
          status: string
          updated_at?: string
          version?: number
          work_date: string
        }
        Update: {
          approved_by?: string | null
          check_in_at?: string | null
          check_out_at?: string | null
          correction_reason?: string | null
          created_at?: string
          employee_id?: string
          id?: string
          recorded_by?: string | null
          school_id?: string
          source_leave_id?: string | null
          status?: string
          updated_at?: string
          version?: number
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_attendance_entries_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_entries_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_entries_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_entries_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_entries_source_leave_id_fkey"
            columns: ["source_leave_id"]
            isOneToOne: false
            referencedRelation: "teacher_leave_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_exit_checklists: {
        Row: {
          access_revoked_at: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          effective_on: string
          employee_id: string
          exit_reason: string
          id: string
          initiated_by: string | null
          items_json: NonNullable<Json>
          open_approvals_count: number
          open_assets_count: number
          open_cases_count: number
          open_classes_count: number
          open_loans_count: number
          school_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_revoked_at?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          effective_on: string
          employee_id: string
          exit_reason: string
          id?: string
          initiated_by?: string | null
          items_json?: NonNullable<Json>
          open_approvals_count?: number
          open_assets_count?: number
          open_cases_count?: number
          open_classes_count?: number
          open_loans_count?: number
          school_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          access_revoked_at?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          effective_on?: string
          employee_id?: string
          exit_reason?: string
          id?: string
          initiated_by?: string | null
          items_json?: NonNullable<Json>
          open_approvals_count?: number
          open_assets_count?: number
          open_cases_count?: number
          open_classes_count?: number
          open_loans_count?: number
          school_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_exit_checklists_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_exit_checklists_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_exit_checklists_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_exit_checklists_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_leave_balances: {
        Row: {
          allocated_days: number
          employee_id: string
          id: string
          leave_type_id: string
          period_year: number
          school_id: string
          updated_at: string
          used_days: number
          version: number
        }
        ComputedFields: never
        Insert: {
          allocated_days?: number
          employee_id: string
          id?: string
          leave_type_id: string
          period_year: number
          school_id: string
          updated_at?: string
          used_days?: number
          version?: number
        }
        Update: {
          allocated_days?: number
          employee_id?: string
          id?: string
          leave_type_id?: string
          period_year?: number
          school_id?: string
          updated_at?: string
          used_days?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "staff_leave_balances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leave_balances_leave_type_id_fkey"
            columns: ["leave_type_id"]
            isOneToOne: false
            referencedRelation: "staff_leave_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leave_balances_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_leave_types: {
        Row: {
          annual_quota_days: number
          code: string
          id: string
          is_paid: boolean
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          annual_quota_days?: number
          code: string
          id?: string
          is_paid?: boolean
          name: string
          school_id: string
          status?: string
        }
        Update: {
          annual_quota_days?: number
          code?: string
          id?: string
          is_paid?: boolean
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_leave_types_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      statement_batches: {
        Row: {
          committed_at: string | null
          committed_by: string | null
          created_at: string
          credit_rows: number
          debit_rows: number
          destination_id: string
          duplicate_rows: number
          error_rows: number
          filename_safe: string
          id: string
          imported_by: string
          receiving_account_key: string
          school_id: string
          source_sha256: string
          status: string
          total_credit_paise: number
          total_rows: number
        }
        ComputedFields: never
        Insert: {
          committed_at?: string | null
          committed_by?: string | null
          created_at?: string
          credit_rows?: number
          debit_rows?: number
          destination_id: string
          duplicate_rows?: number
          error_rows?: number
          filename_safe: string
          id?: string
          imported_by: string
          receiving_account_key: string
          school_id: string
          source_sha256: string
          status?: string
          total_credit_paise?: number
          total_rows?: number
        }
        Update: {
          committed_at?: string | null
          committed_by?: string | null
          created_at?: string
          credit_rows?: number
          debit_rows?: number
          destination_id?: string
          duplicate_rows?: number
          error_rows?: number
          filename_safe?: string
          id?: string
          imported_by?: string
          receiving_account_key?: string
          school_id?: string
          source_sha256?: string
          status?: string
          total_credit_paise?: number
          total_rows?: number
        }
        Relationships: [
          {
            foreignKeyName: "statement_batches_committed_by_fkey"
            columns: ["committed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_batches_imported_by_fkey"
            columns: ["imported_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_batches_school_id_destination_id_fkey"
            columns: ["school_id", "destination_id"]
            isOneToOne: false
            referencedRelation: "payment_destinations"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "statement_batches_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      statement_rows: {
        Row: {
          amount_paise: number | null
          batch_id: string
          direction: string
          error_message: string | null
          id: string
          narration: string | null
          normalized_ref: string | null
          raw_ref: string | null
          row_date: string | null
          row_no: number
          school_id: string
          source_key: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_paise?: number | null
          batch_id: string
          direction: string
          error_message?: string | null
          id?: string
          narration?: string | null
          normalized_ref?: string | null
          raw_ref?: string | null
          row_date?: string | null
          row_no: number
          school_id: string
          source_key?: string | null
          status: string
        }
        Update: {
          amount_paise?: number | null
          batch_id?: string
          direction?: string
          error_message?: string | null
          id?: string
          narration?: string | null
          normalized_ref?: string | null
          raw_ref?: string | null
          row_date?: string | null
          row_no?: number
          school_id?: string
          source_key?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "statement_rows_school_id_batch_id_fkey"
            columns: ["school_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "statement_batches"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          created_at: string
          id: string
          item_id: string
          location_id: string
          movement_type: string
          qty: number
          reason: string | null
          recorded_by: string | null
          reference_id: string
          reference_type: string
          reviewed_by: string | null
          school_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          location_id: string
          movement_type: string
          qty: number
          reason?: string | null
          recorded_by?: string | null
          reference_id: string
          reference_type: string
          reviewed_by?: string | null
          school_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          location_id?: string
          movement_type?: string
          qty?: number
          reason?: string | null
          recorded_by?: string | null
          reference_id?: string
          reference_type?: string
          reviewed_by?: string | null
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      store_order_items: {
        Row: {
          id: string
          order_id: string
          product_id: string
          qty: number
          school_id: string
          unit_price_paise: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          order_id: string
          product_id: string
          qty: number
          school_id: string
          unit_price_paise: number
        }
        Update: {
          id?: string
          order_id?: string
          product_id?: string
          qty?: number
          school_id?: string
          unit_price_paise?: number
        }
        Relationships: [
          {
            foreignKeyName: "store_order_items_school_id_order_id_fkey"
            columns: ["school_id", "order_id"]
            isOneToOne: false
            referencedRelation: "store_orders"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "store_order_items_school_id_product_id_fkey"
            columns: ["school_id", "product_id"]
            isOneToOne: false
            referencedRelation: "store_products"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      store_orders: {
        Row: {
          cancelled_at: string | null
          created_at: string
          fulfilled_at: string | null
          fulfilled_by: string | null
          id: string
          idempotency_key: string
          note: string | null
          order_ref: string
          profile_id: string
          school_id: string
          status: string
          total_paise: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          fulfilled_at?: string | null
          fulfilled_by?: string | null
          id?: string
          idempotency_key: string
          note?: string | null
          order_ref: string
          profile_id: string
          school_id: string
          status?: string
          total_paise: number
          updated_at?: string
          version?: number
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          fulfilled_at?: string | null
          fulfilled_by?: string | null
          id?: string
          idempotency_key?: string
          note?: string | null
          order_ref?: string
          profile_id?: string
          school_id?: string
          status?: string
          total_paise?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "store_orders_fulfilled_by_fkey"
            columns: ["fulfilled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_orders_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_orders_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      store_products: {
        Row: {
          category: string
          created_at: string
          description: string | null
          id: string
          media_asset_id: string | null
          name: string
          reserved_qty: number
          school_id: string
          sku: string
          status: string
          stock_qty: number
          unit_price_paise: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          media_asset_id?: string | null
          name: string
          reserved_qty?: number
          school_id: string
          sku: string
          status?: string
          stock_qty?: number
          unit_price_paise: number
          updated_at?: string
          version?: number
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          media_asset_id?: string | null
          name?: string
          reserved_qty?: number
          school_id?: string
          sku?: string
          status?: string
          stock_qty?: number
          unit_price_paise?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "store_products_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_products_school_id_media_asset_id_fkey"
            columns: ["school_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "cms_media_assets"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      student_documents: {
        Row: {
          archived_at: string | null
          byte_size: number
          created_at: string
          doc_type: string
          file_name: string
          id: string
          mime_type: string
          object_key: string
          scan_status: string
          school_id: string
          sha256_hex: string
          student_id: string
          updated_at: string
          uploaded_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          byte_size: number
          created_at?: string
          doc_type: string
          file_name: string
          id?: string
          mime_type: string
          object_key: string
          scan_status?: string
          school_id: string
          sha256_hex: string
          student_id: string
          updated_at?: string
          uploaded_by?: string | null
          version?: number
        }
        Update: {
          archived_at?: string | null
          byte_size?: number
          created_at?: string
          doc_type?: string
          file_name?: string
          id?: string
          mime_type?: string
          object_key?: string
          scan_status?: string
          school_id?: string
          sha256_hex?: string
          student_id?: string
          updated_at?: string
          uploaded_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_documents_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "student_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_emergency_contacts: {
        Row: {
          action_instruction_safe: string | null
          contact_name: string
          id: string
          phone_masked: string
          priority: number
          relationship: string
          school_id: string
          student_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          action_instruction_safe?: string | null
          contact_name: string
          id?: string
          phone_masked: string
          priority?: number
          relationship: string
          school_id: string
          student_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          action_instruction_safe?: string | null
          contact_name?: string
          id?: string
          phone_masked?: string
          priority?: number
          relationship?: string
          school_id?: string
          student_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_emergency_contacts_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_emergency_contacts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_emergency_contacts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_events: {
        Row: {
          actor_profile_id: string | null
          effective_date: string | null
          event_type: string
          id: string
          idempotency_key: string | null
          occurred_at: string
          reason: string | null
          redacted_diff: NonNullable<Json>
          school_id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id?: string | null
          effective_date?: string | null
          event_type: string
          id?: string
          idempotency_key?: string | null
          occurred_at?: string
          reason?: string | null
          redacted_diff?: NonNullable<Json>
          school_id: string
          student_id: string
        }
        Update: {
          actor_profile_id?: string | null
          effective_date?: string | null
          event_type?: string
          id?: string
          idempotency_key?: string | null
          occurred_at?: string
          reason?: string | null
          redacted_diff?: NonNullable<Json>
          school_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_events_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_events_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      student_group_memberships: {
        Row: {
          academic_year_id: string
          branch_id: string | null
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          group_code: string
          id: string
          school_id: string
          status: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          branch_id?: string | null
          created_at?: string
          created_by?: string | null
          effective_from: string
          effective_to?: string | null
          group_code: string
          id?: string
          school_id: string
          status?: string
          student_id: string
        }
        Update: {
          academic_year_id?: string
          branch_id?: string | null
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          group_code?: string
          id?: string
          school_id?: string
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_group_memberships_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_group_memberships_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "student_group_memberships_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "student_group_memberships_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_group_memberships_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      student_leave_requests: {
        Row: {
          created_at: string
          decision_note: string | null
          ends_on: string
          evidence_object_key: string | null
          id: string
          reason: string
          requested_by: string
          reviewed_at: string | null
          reviewed_by: string | null
          school_id: string
          starts_on: string
          status: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision_note?: string | null
          ends_on: string
          evidence_object_key?: string | null
          id?: string
          reason: string
          requested_by: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          school_id: string
          starts_on: string
          status?: string
          student_id: string
        }
        Update: {
          created_at?: string
          decision_note?: string | null
          ends_on?: string
          evidence_object_key?: string | null
          id?: string
          reason?: string
          requested_by?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          school_id?: string
          starts_on?: string
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_leave_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_leave_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_leave_requests_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_leave_requests_school_id_student_id_fkey"
            columns: ["school_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      students: {
        Row: {
          address_json: Json | null
          admission_date: string | null
          admission_no: string
          admission_source: string | null
          branch_id: string | null
          contacts_json: NonNullable<Json>
          created_at: string
          dob: string | null
          external_refs: NonNullable<Json>
          full_name: string
          gender: string | null
          id: string
          leaving_date: string | null
          leaving_reason: string | null
          merged_into_student_id: string | null
          previous_school: string | null
          profile_id: string | null
          school_id: string
          sr_no: string | null
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          address_json?: Json | null
          admission_date?: string | null
          admission_no: string
          admission_source?: string | null
          branch_id?: string | null
          contacts_json?: NonNullable<Json>
          created_at?: string
          dob?: string | null
          external_refs?: NonNullable<Json>
          full_name: string
          gender?: string | null
          id?: string
          leaving_date?: string | null
          leaving_reason?: string | null
          merged_into_student_id?: string | null
          previous_school?: string | null
          profile_id?: string | null
          school_id: string
          sr_no?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          address_json?: Json | null
          admission_date?: string | null
          admission_no?: string
          admission_source?: string | null
          branch_id?: string | null
          contacts_json?: NonNullable<Json>
          created_at?: string
          dob?: string | null
          external_refs?: NonNullable<Json>
          full_name?: string
          gender?: string | null
          id?: string
          leaving_date?: string | null
          leaving_reason?: string | null
          merged_into_student_id?: string | null
          previous_school?: string | null
          profile_id?: string | null
          school_id?: string
          sr_no?: string | null
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "fk_students_merged_into"
            columns: ["school_id", "merged_into_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "students_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_school_id_branch_id_fkey"
            columns: ["school_id", "branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "students_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      subject_offerings: {
        Row: {
          academic_year_id: string
          class_id: string
          elective_group: string | null
          id: string
          is_elective: boolean
          requires_lab: boolean
          school_id: string
          subject_id: string
          weekly_periods: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          class_id: string
          elective_group?: string | null
          id?: string
          is_elective?: boolean
          requires_lab?: boolean
          school_id: string
          subject_id: string
          weekly_periods?: number
        }
        Update: {
          academic_year_id?: string
          class_id?: string
          elective_group?: string | null
          id?: string
          is_elective?: boolean
          requires_lab?: boolean
          school_id?: string
          subject_id?: string
          weekly_periods?: number
        }
        Relationships: [
          {
            foreignKeyName: "subject_offerings_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "subject_offerings_school_id_class_id_fkey"
            columns: ["school_id", "class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "subject_offerings_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subject_offerings_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      subjects: {
        Row: {
          code: string
          created_at: string
          id: string
          name: string
          school_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          name: string
          school_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          name?: string
          school_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "subjects_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      substitutions: {
        Row: {
          created_at: string
          id: string
          leave_request_id: string | null
          published_at: string | null
          published_by: string | null
          reason: string | null
          school_id: string
          status: string
          substitute_date: string
          substitute_profile_id: string
          timetable_entry_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          leave_request_id?: string | null
          published_at?: string | null
          published_by?: string | null
          reason?: string | null
          school_id: string
          status?: string
          substitute_date: string
          substitute_profile_id: string
          timetable_entry_id: string
        }
        Update: {
          created_at?: string
          id?: string
          leave_request_id?: string | null
          published_at?: string | null
          published_by?: string | null
          reason?: string | null
          school_id?: string
          status?: string
          substitute_date?: string
          substitute_profile_id?: string
          timetable_entry_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "substitutions_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitutions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitutions_school_id_leave_request_id_fkey"
            columns: ["school_id", "leave_request_id"]
            isOneToOne: false
            referencedRelation: "teacher_leave_requests"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "substitutions_school_id_timetable_entry_id_fkey"
            columns: ["school_id", "timetable_entry_id"]
            isOneToOne: false
            referencedRelation: "timetable_entries"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "substitutions_substitute_profile_id_fkey"
            columns: ["substitute_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_availability: {
        Row: {
          academic_year_id: string
          day_of_week: number
          id: string
          is_available: boolean
          period_slot_id: string
          reason: string | null
          school_id: string
          teacher_profile_id: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          day_of_week: number
          id?: string
          is_available?: boolean
          period_slot_id: string
          reason?: string | null
          school_id: string
          teacher_profile_id: string
        }
        Update: {
          academic_year_id?: string
          day_of_week?: number
          id?: string
          is_available?: boolean
          period_slot_id?: string
          reason?: string | null
          school_id?: string
          teacher_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_availability_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "teacher_availability_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_availability_school_id_period_slot_id_fkey"
            columns: ["school_id", "period_slot_id"]
            isOneToOne: false
            referencedRelation: "period_slots"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "teacher_availability_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_leave_requests: {
        Row: {
          created_at: string
          decision_note: string | null
          ends_on: string
          id: string
          reason: string
          reviewed_at: string | null
          reviewed_by: string | null
          school_id: string
          starts_on: string
          status: string
          teacher_profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision_note?: string | null
          ends_on: string
          id?: string
          reason: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          school_id: string
          starts_on: string
          status?: string
          teacher_profile_id: string
        }
        Update: {
          created_at?: string
          decision_note?: string | null
          ends_on?: string
          id?: string
          reason?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          school_id?: string
          starts_on?: string
          status?: string
          teacher_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_leave_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_leave_requests_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_leave_requests_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teaching_assignments: {
        Row: {
          academic_year_id: string
          created_at: string
          id: string
          is_class_teacher: boolean
          is_substitute: boolean
          profile_id: string
          school_id: string
          section_id: string
          status: string
          subject_id: string | null
          updated_at: string
          valid_from: string
          valid_to: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          created_at?: string
          id?: string
          is_class_teacher?: boolean
          is_substitute?: boolean
          profile_id: string
          school_id: string
          section_id: string
          status?: string
          subject_id?: string | null
          updated_at?: string
          valid_from?: string
          valid_to?: string | null
          version?: number
        }
        Update: {
          academic_year_id?: string
          created_at?: string
          id?: string
          is_class_teacher?: boolean
          is_substitute?: boolean
          profile_id?: string
          school_id?: string
          section_id?: string
          status?: string
          subject_id?: string | null
          updated_at?: string
          valid_from?: string
          valid_to?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "teaching_assignments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teaching_assignments_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "teaching_assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teaching_assignments_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "teaching_assignments_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      terms: {
        Row: {
          academic_year_id: string
          created_at: string
          ends_on: string
          id: string
          name: string
          school_id: string
          sort_order: number
          starts_on: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          created_at?: string
          ends_on: string
          id?: string
          name: string
          school_id: string
          sort_order?: number
          starts_on: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_year_id?: string
          created_at?: string
          ends_on?: string
          id?: string
          name?: string
          school_id?: string
          sort_order?: number
          starts_on?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "terms_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      timetable_entries: {
        Row: {
          cancel_reason: string | null
          created_at: string
          day_of_week: number
          id: string
          is_fixed: boolean
          period_slot_id: string
          room_id: string | null
          school_id: string
          section_id: string
          status: string
          subject_id: string
          teacher_profile_id: string
          version_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          created_at?: string
          day_of_week: number
          id?: string
          is_fixed?: boolean
          period_slot_id: string
          room_id?: string | null
          school_id: string
          section_id: string
          status?: string
          subject_id: string
          teacher_profile_id: string
          version_id: string
        }
        Update: {
          cancel_reason?: string | null
          created_at?: string
          day_of_week?: number
          id?: string
          is_fixed?: boolean
          period_slot_id?: string
          room_id?: string | null
          school_id?: string
          section_id?: string
          status?: string
          subject_id?: string
          teacher_profile_id?: string
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "timetable_entries_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_entries_school_id_period_slot_id_fkey"
            columns: ["school_id", "period_slot_id"]
            isOneToOne: false
            referencedRelation: "period_slots"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "timetable_entries_school_id_room_id_fkey"
            columns: ["school_id", "room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "timetable_entries_school_id_section_id_fkey"
            columns: ["school_id", "section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "timetable_entries_school_id_subject_id_fkey"
            columns: ["school_id", "subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "timetable_entries_school_id_version_id_fkey"
            columns: ["school_id", "version_id"]
            isOneToOne: false
            referencedRelation: "timetable_versions"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "timetable_entries_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_versions: {
        Row: {
          academic_year_id: string
          approved_by: string | null
          created_at: string
          created_by: string
          effective_from: string
          effective_to: string | null
          id: string
          label: string
          published_at: string | null
          school_id: string
          status: string
          updated_at: string
          version: number
          version_no: number
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          approved_by?: string | null
          created_at?: string
          created_by: string
          effective_from: string
          effective_to?: string | null
          id?: string
          label: string
          published_at?: string | null
          school_id: string
          status?: string
          updated_at?: string
          version?: number
          version_no: number
        }
        Update: {
          academic_year_id?: string
          approved_by?: string | null
          created_at?: string
          created_by?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          label?: string
          published_at?: string | null
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_versions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_versions_school_id_academic_year_id_fkey"
            columns: ["school_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["school_id", "id"]
          },
          {
            foreignKeyName: "timetable_versions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_assignments: {
        Row: {
          created_at: string
          created_by: string | null
          direction: string
          effective_from: string
          effective_until: string | null
          id: string
          route_id: string
          school_id: string
          status: string
          stop_id: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          direction: string
          effective_from: string
          effective_until?: string | null
          id?: string
          route_id: string
          school_id: string
          status?: string
          stop_id: string
          student_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          direction?: string
          effective_from?: string
          effective_until?: string | null
          id?: string
          route_id?: string
          school_id?: string
          status?: string
          stop_id?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "transport_assignments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_assignments_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "transport_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_assignments_stop_id_fkey"
            columns: ["stop_id"]
            isOneToOne: false
            referencedRelation: "transport_stops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_assignments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_location_pings: {
        Row: {
          id: string
          lat: number
          lng: number
          recorded_at: string
          school_id: string
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          lat: number
          lng: number
          recorded_at?: string
          school_id: string
          trip_id: string
        }
        Update: {
          id?: string
          lat?: number
          lng?: number
          recorded_at?: string
          school_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transport_location_pings_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_location_pings_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "transport_trips"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_route_stops: {
        Row: {
          eta_time: string | null
          id: string
          route_id: string
          school_id: string
          stop_id: string
          stop_order: number
        }
        ComputedFields: never
        Insert: {
          eta_time?: string | null
          id?: string
          route_id: string
          school_id: string
          stop_id: string
          stop_order: number
        }
        Update: {
          eta_time?: string | null
          id?: string
          route_id?: string
          school_id?: string
          stop_id?: string
          stop_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "transport_route_stops_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "transport_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_route_stops_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_route_stops_stop_id_fkey"
            columns: ["stop_id"]
            isOneToOne: false
            referencedRelation: "transport_stops"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_routes: {
        Row: {
          attendant_profile_id: string | null
          created_at: string
          direction: string
          driver_profile_id: string | null
          effective_capacity: number
          effective_from: string
          effective_until: string | null
          id: string
          monthly_fee_paise: number
          name: string
          route_code: string
          school_id: string
          status: string
          vehicle_id: string | null
          version_no: number
        }
        ComputedFields: never
        Insert: {
          attendant_profile_id?: string | null
          created_at?: string
          direction: string
          driver_profile_id?: string | null
          effective_capacity: number
          effective_from: string
          effective_until?: string | null
          id?: string
          monthly_fee_paise?: number
          name: string
          route_code: string
          school_id: string
          status?: string
          vehicle_id?: string | null
          version_no?: number
        }
        Update: {
          attendant_profile_id?: string | null
          created_at?: string
          direction?: string
          driver_profile_id?: string | null
          effective_capacity?: number
          effective_from?: string
          effective_until?: string | null
          id?: string
          monthly_fee_paise?: number
          name?: string
          route_code?: string
          school_id?: string
          status?: string
          vehicle_id?: string | null
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "transport_routes_attendant_profile_id_fkey"
            columns: ["attendant_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_routes_driver_profile_id_fkey"
            columns: ["driver_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_routes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_routes_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "transport_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_staff_assignments: {
        Row: {
          created_at: string
          duty_role: string
          id: string
          licence_expires_on: string | null
          licence_no_masked: string | null
          profile_id: string
          school_id: string
          status: string
          valid_from: string
          valid_until: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duty_role: string
          id?: string
          licence_expires_on?: string | null
          licence_no_masked?: string | null
          profile_id: string
          school_id: string
          status?: string
          valid_from: string
          valid_until?: string | null
          vehicle_id: string
        }
        Update: {
          created_at?: string
          duty_role?: string
          id?: string
          licence_expires_on?: string | null
          licence_no_masked?: string | null
          profile_id?: string
          school_id?: string
          status?: string
          valid_from?: string
          valid_until?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transport_staff_assignments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_staff_assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_staff_assignments_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "transport_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_stops: {
        Row: {
          code: string
          id: string
          landmark: string | null
          name: string
          school_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          landmark?: string | null
          name: string
          school_id: string
          status?: string
        }
        Update: {
          code?: string
          id?: string
          landmark?: string | null
          name?: string
          school_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "transport_stops_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_trip_events: {
        Row: {
          event_type: string
          id: string
          note_safe: string | null
          recorded_at: string
          recorded_by: string | null
          school_id: string
          stop_id: string | null
          student_id: string | null
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          event_type: string
          id?: string
          note_safe?: string | null
          recorded_at?: string
          recorded_by?: string | null
          school_id: string
          stop_id?: string | null
          student_id?: string | null
          trip_id: string
        }
        Update: {
          event_type?: string
          id?: string
          note_safe?: string | null
          recorded_at?: string
          recorded_by?: string | null
          school_id?: string
          stop_id?: string | null
          student_id?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transport_trip_events_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trip_events_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trip_events_stop_id_fkey"
            columns: ["stop_id"]
            isOneToOne: false
            referencedRelation: "transport_stops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trip_events_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trip_events_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "transport_trips"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_trips: {
        Row: {
          closed_at: string | null
          created_at: string
          direction: string
          driver_profile_id: string | null
          exception_note: string | null
          id: string
          replacement_vehicle_id: string | null
          roster_expires_at: string
          roster_snapshot: NonNullable<Json>
          route_id: string
          school_id: string
          started_at: string | null
          status: string
          trip_date: string
          updated_at: string
          vehicle_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          direction: string
          driver_profile_id?: string | null
          exception_note?: string | null
          id?: string
          replacement_vehicle_id?: string | null
          roster_expires_at: string
          roster_snapshot?: NonNullable<Json>
          route_id: string
          school_id: string
          started_at?: string | null
          status?: string
          trip_date: string
          updated_at?: string
          vehicle_id: string
          version?: number
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          direction?: string
          driver_profile_id?: string | null
          exception_note?: string | null
          id?: string
          replacement_vehicle_id?: string | null
          roster_expires_at?: string
          roster_snapshot?: NonNullable<Json>
          route_id?: string
          school_id?: string
          started_at?: string | null
          status?: string
          trip_date?: string
          updated_at?: string
          vehicle_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "transport_trips_driver_profile_id_fkey"
            columns: ["driver_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trips_replacement_vehicle_id_fkey"
            columns: ["replacement_vehicle_id"]
            isOneToOne: false
            referencedRelation: "transport_vehicles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trips_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "transport_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trips_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_trips_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "transport_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_vehicles: {
        Row: {
          capacity: number
          created_at: string
          fitness_expires_on: string | null
          id: string
          insurance_expires_on: string | null
          label: string
          permit_expires_on: string | null
          school_id: string
          status: string
          updated_at: string
          vehicle_no: string
          version: number
        }
        ComputedFields: never
        Insert: {
          capacity: number
          created_at?: string
          fitness_expires_on?: string | null
          id?: string
          insurance_expires_on?: string | null
          label: string
          permit_expires_on?: string | null
          school_id: string
          status?: string
          updated_at?: string
          vehicle_no: string
          version?: number
        }
        Update: {
          capacity?: number
          created_at?: string
          fitness_expires_on?: string | null
          id?: string
          insurance_expires_on?: string | null
          label?: string
          permit_expires_on?: string | null
          school_id?: string
          status?: string
          updated_at?: string
          vehicle_no?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "transport_vehicles_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_invoices: {
        Row: {
          amount_paise: number
          created_at: string
          created_by: string
          id: string
          invoice_date: string
          invoice_no: string
          po_id: string | null
          school_id: string
          status: string
          supplier_id: string
          voucher_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          created_at?: string
          created_by: string
          id?: string
          invoice_date: string
          invoice_no: string
          po_id?: string | null
          school_id: string
          status?: string
          supplier_id: string
          voucher_id?: string | null
        }
        Update: {
          amount_paise?: number
          created_at?: string
          created_by?: string
          id?: string
          invoice_date?: string
          invoice_no?: string
          po_id?: string | null
          school_id?: string
          status?: string
          supplier_id?: string
          voucher_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_invoices_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_invoices_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_invoices_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "inventory_suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_invoices_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "expense_vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_payments: {
        Row: {
          amount_paise: number
          created_at: string
          external_ref_masked: string
          id: string
          mode: string
          paid_date: string
          recorded_by: string
          school_id: string
          vendor_name: string
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          created_at?: string
          external_ref_masked: string
          id?: string
          mode: string
          paid_date: string
          recorded_by: string
          school_id: string
          vendor_name: string
          voucher_id: string
        }
        Update: {
          amount_paise?: number
          created_at?: string
          external_ref_masked?: string
          id?: string
          mode?: string
          paid_date?: string
          recorded_by?: string
          school_id?: string
          vendor_name?: string
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payments_school_id_voucher_id_fkey"
            columns: ["school_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "expense_vouchers"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      visit_bookings: {
        Row: {
          cancel_token_hash: string
          contact_email: string | null
          contact_phone: string
          created_at: string
          id: string
          purpose: string
          reference_code: string
          school_id: string
          slot_id: string
          status: string
          updated_at: string
          version: number
          visitor_name: string
        }
        ComputedFields: never
        Insert: {
          cancel_token_hash: string
          contact_email?: string | null
          contact_phone: string
          created_at?: string
          id?: string
          purpose?: string
          reference_code: string
          school_id: string
          slot_id: string
          status?: string
          updated_at?: string
          version?: number
          visitor_name: string
        }
        Update: {
          cancel_token_hash?: string
          contact_email?: string | null
          contact_phone?: string
          created_at?: string
          id?: string
          purpose?: string
          reference_code?: string
          school_id?: string
          slot_id?: string
          status?: string
          updated_at?: string
          version?: number
          visitor_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "visit_bookings_school_id_slot_id_fkey"
            columns: ["school_id", "slot_id"]
            isOneToOne: false
            referencedRelation: "visit_slots"
            referencedColumns: ["school_id", "id"]
          },
        ]
      }
      visit_slots: {
        Row: {
          booked_count: number
          capacity: number
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          school_id: string
          slot_date: string
          starts_at: string
          status: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          booked_count?: number
          capacity?: number
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          school_id: string
          slot_date: string
          starts_at: string
          status?: string
          updated_at?: string
          version?: number
        }
        Update: {
          booked_count?: number
          capacity?: number
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          school_id?: string
          slot_date?: string
          starts_at?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "visit_slots_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visit_slots_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_entries: {
        Row: {
          badge_code: string | null
          badge_expires_at: string | null
          branch_id: string | null
          checked_in_at: string | null
          checked_in_by: string | null
          checked_out_at: string | null
          checked_out_by: string | null
          contact_phone_masked: string | null
          created_at: string
          enquiry_id: string | null
          entry_kind: string
          host_decided_at: string | null
          host_decision: string
          host_location: string | null
          host_profile_id: string | null
          id: string
          id_evidence_ref_masked: string | null
          id_evidence_type: string | null
          notes_safe: string | null
          purpose: string
          school_id: string
          status: string
          updated_at: string
          version: number
          visit_booking_id: string | null
          visitor_name: string
        }
        ComputedFields: never
        Insert: {
          badge_code?: string | null
          badge_expires_at?: string | null
          branch_id?: string | null
          checked_in_at?: string | null
          checked_in_by?: string | null
          checked_out_at?: string | null
          checked_out_by?: string | null
          contact_phone_masked?: string | null
          created_at?: string
          enquiry_id?: string | null
          entry_kind?: string
          host_decided_at?: string | null
          host_decision?: string
          host_location?: string | null
          host_profile_id?: string | null
          id?: string
          id_evidence_ref_masked?: string | null
          id_evidence_type?: string | null
          notes_safe?: string | null
          purpose: string
          school_id: string
          status?: string
          updated_at?: string
          version?: number
          visit_booking_id?: string | null
          visitor_name: string
        }
        Update: {
          badge_code?: string | null
          badge_expires_at?: string | null
          branch_id?: string | null
          checked_in_at?: string | null
          checked_in_by?: string | null
          checked_out_at?: string | null
          checked_out_by?: string | null
          contact_phone_masked?: string | null
          created_at?: string
          enquiry_id?: string | null
          entry_kind?: string
          host_decided_at?: string | null
          host_decision?: string
          host_location?: string | null
          host_profile_id?: string | null
          id?: string
          id_evidence_ref_masked?: string | null
          id_evidence_type?: string | null
          notes_safe?: string | null
          purpose?: string
          school_id?: string
          status?: string
          updated_at?: string
          version?: number
          visit_booking_id?: string | null
          visitor_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_entries_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_entries_checked_in_by_fkey"
            columns: ["checked_in_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_entries_checked_out_by_fkey"
            columns: ["checked_out_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_entries_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "enquiries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_entries_host_profile_id_fkey"
            columns: ["host_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_entries_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_entries_visit_booking_id_fkey"
            columns: ["visit_booking_id"]
            isOneToOne: false
            referencedRelation: "visit_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          event_kind: string
          event_ts: string | null
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          processing_status: string
          provider: string
          provider_event_id: string
          provider_message_id: string | null
          received_at: string
          school_id: string | null
        }
        ComputedFields: never
        Insert: {
          event_kind?: string
          event_ts?: string | null
          id?: string
          payload: NonNullable<Json>
          processed_at?: string | null
          processing_status?: string
          provider: string
          provider_event_id: string
          provider_message_id?: string | null
          received_at?: string
          school_id?: string | null
        }
        Update: {
          event_kind?: string
          event_ts?: string | null
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          processing_status?: string
          provider?: string
          provider_event_id?: string
          provider_message_id?: string | null
          received_at?: string
          school_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "webhook_events_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      academics_correct_attendance: {
        Args: {
          p_entry_id: string
          p_new_status: string
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      academics_finalise_attendance: {
        Args: {
          p_entries: Json
          p_expected_version: number
          p_school_id: string
          p_session_id: string
        }
        Returns: Json
      }
      academics_finalise_attendance_v2: {
        Args: {
          p_entries: Json
          p_expected_roster_revision: string
          p_expected_version: number
          p_operation_id: string
          p_school_id: string
          p_session_id: string
        }
        Returns: Json
      }
      academics_publish_exam_reports: {
        Args: { p_examination_id: string; p_school_id: string }
        Returns: Json
      }
      academics_reissue_corrected_report: {
        Args: {
          p_new_outcome: string
          p_new_score: number
          p_reason: string
          p_reeval_id: string
          p_school_id: string
        }
        Returns: Json
      }
      academics_roster_revision: {
        Args: {
          p_school_id: string
          p_section_id: string
          p_session_date: string
        }
        Returns: string
      }
      academics_save_attendance_draft_v2: {
        Args: {
          p_entries: Json
          p_expected_roster_revision: string
          p_expected_version: number
          p_operation_id: string
          p_school_id: string
          p_session_id: string
        }
        Returns: Json
      }
      applicant_ensure_admission_invoice: {
        Args: {
          p_reference_code: string
          p_school_id: string
          p_token_hash: string
        }
        Returns: Json
      }
      book_visit_slot: {
        Args: {
          p_cancel_token_hash: string
          p_contact_email: string
          p_contact_phone: string
          p_purpose: string
          p_reference_code: string
          p_school_id: string
          p_slot_id: string
          p_visitor_name: string
        }
        Returns: Json
      }
      cancel_store_order: {
        Args: {
          p_actor_profile_id: string
          p_order_id: string
          p_school_id: string
        }
        Returns: Json
      }
      cancel_visit_booking: {
        Args: {
          p_cancel_token_hash: string
          p_reference_code: string
          p_school_id: string
        }
        Returns: Json
      }
      comms_claim_outbox_batch: {
        Args: {
          p_batch_size?: number
          p_channels?: string[]
          p_lease_seconds?: number
          p_school_id: string
          p_worker_id: string
        }
        Returns: {
          attempts: number
          category: string
          channel: string
          created_at: string
          destination_hash: string
          event_id: string
          id: string
          lease_token: string
          max_attempts: number
          payload: Json
          pre_activation: boolean
          recipient_id: string
          required_scope: string
          student_id: string
          template_key: string
          template_version: number
        }[]
      }
      comms_complete_outbox_attempt: {
        Args: {
          p_error_code?: string
          p_lease_token: string
          p_outbox_id: string
          p_outcome: string
          p_provider_message_id?: string
          p_retry_after_seconds?: number
          p_school_id: string
          p_worker_id: string
        }
        Returns: Json
      }
      convert_application_to_student: {
        Args: {
          p_actor_profile_id: string
          p_admission_no: string
          p_application_id: string
          p_effective_from: string
          p_school_id: string
          p_section_id: string
        }
        Returns: Json
      }
      family_book_ptm_slot: {
        Args: { p_school_id: string; p_slot_id: string; p_student_id: string }
        Returns: Json
      }
      finance_acknowledge_cash_handover: {
        Args: {
          p_amount_paise: number
          p_cash_session_id: string
          p_expected_version: number
          p_note?: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_advance_refund: {
        Args: {
          p_action: string
          p_bank_debit_ref?: string
          p_bank_debited_at?: string
          p_note?: string
          p_refund_id: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_apply_invoice_adjustment: {
        Args: {
          p_amount_paise: number
          p_invoice_id: string
          p_kind: string
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_apply_unapplied_credit: {
        Args: {
          p_amount_paise: number
          p_debtor_id: string
          p_invoice_id: string
          p_reason: string
          p_school_id: string
          p_source_payment_id: string
        }
        Returns: Json
      }
      finance_approve_opening_balance: {
        Args: { p_opening_balance_id: string; p_school_id: string }
        Returns: Json
      }
      finance_approve_reversal: {
        Args: {
          p_action: string
          p_note: string
          p_reversal_id: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_clear_or_bounce_cheque: {
        Args: {
          p_action: string
          p_bank_credit_id?: string
          p_cheque_id: string
          p_reason?: string
          p_receipt_series?: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_close_or_reopen_period: {
        Args: {
          p_action: string
          p_closing_paise: number
          p_opening_paise: number
          p_period_end: string
          p_period_start: string
          p_period_type: string
          p_reason?: string
          p_reopen_id?: string
          p_school_id: string
          p_snapshot: Json
          p_unexplained_variance_paise: number
        }
        Returns: Json
      }
      finance_close_period_v2: {
        Args: {
          p_bank_reconciliation_ref?: string
          p_branch_id?: string
          p_cash_count_applicable?: boolean
          p_cash_count_na_reason?: string
          p_counted_cash_paise?: number
          p_explanation?: string
          p_period_end: string
          p_period_start: string
          p_period_type?: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_decide_destination: {
        Args: {
          p_action: string
          p_destination_id: string
          p_expected_version: number
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_decide_fee_plan: {
        Args: {
          p_action: string
          p_fee_plan_id: string
          p_reason?: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_issue_single_invoice: {
        Args: {
          p_academic_year_id: string
          p_batch_id: string
          p_due_date: string
          p_fee_plan_id: string
          p_lines: Json
          p_period_label: string
          p_school_id: string
          p_student_id: string
        }
        Returns: Json
      }
      finance_period_summary: {
        Args: {
          p_academic_year_id?: string
          p_branch_id?: string
          p_period_end: string
          p_period_start: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_post_verified_claim: {
        Args: {
          p_allow_unapplied_credit?: boolean
          p_claim_id: string
          p_expected_version: number
          p_idempotency_key?: string
          p_manual_ref_confirm_note?: string
          p_matched_credit_id: string
          p_payload_digest?: string
          p_receipt_series: string
          p_request_id?: string
          p_review_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_record_counter_cash: {
        Args: {
          p_allocations: Json
          p_allow_unapplied_credit: boolean
          p_amount_paise: number
          p_cash_session_id: string
          p_debtor_id: string
          p_idempotency_key: string
          p_note: string
          p_payload_digest: string
          p_receipt_series: string
          p_school_id: string
        }
        Returns: Json
      }
      finance_record_vendor_payment: {
        Args: {
          p_amount_paise: number
          p_external_ref_masked: string
          p_mode: string
          p_paid_date: string
          p_school_id: string
          p_voucher_id: string
        }
        Returns: Json
      }
      finance_reopen_period_v2: {
        Args: { p_period_id: string; p_reason: string; p_school_id: string }
        Returns: Json
      }
      finance_verify_cash_deposit: {
        Args: { p_action: string; p_deposit_id: string; p_school_id: string }
        Returns: Json
      }
      fulfil_store_order: {
        Args: {
          p_actor_profile_id: string
          p_order_id: string
          p_school_id: string
        }
        Returns: Json
      }
      get_admin_audit_events: {
        Args: { p_limit?: number; p_offset?: number; p_school_id: string }
        Returns: {
          action: string
          actor_display_name: string
          actor_profile_id: string
          entity_id: string
          entity_type: string
          id: string
          occurred_at: string
          reason: string
          redacted_diff: Json
          request_id: string
          role_code: string
          school_id: string
        }[]
      }
      get_open_admission_intakes: {
        Args: Record<PropertyKey, never>
        Returns: {
          academic_year_code: string
          academic_year_id: string
          application_fee_paise: number
          capacity_state: string
          class_id: string
          class_name: string
          closes_at: string
          eligibility: string
          fee_summary: string
          id: string
          opens_at: string
          payable_on_apply: boolean
          required_docs: Json
          school_id: string
          seats_available: number
          waitlist_enabled: boolean
        }[]
      }
      mutate_application_family_action: {
        Args: {
          p_action: string
          p_note: string
          p_reference_code: string
          p_school_id: string
          p_token_hash: string
        }
        Returns: Json
      }
      offer_application_seat: {
        Args: {
          p_actor_profile_id: string
          p_application_id: string
          p_expires_at: string
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_allocate_hostel_bed: {
        Args: {
          p_actor_id: string
          p_bed_id: string
          p_from: string
          p_monthly_fee_paise: number
          p_school_id: string
          p_student_id: string
        }
        Returns: Json
      }
      p7_assign_transport_seat: {
        Args: {
          p_actor_id: string
          p_direction: string
          p_effective_from: string
          p_route_id: string
          p_school_id: string
          p_stop_id: string
          p_student_id: string
        }
        Returns: Json
      }
      p7_check_student_obligations: {
        Args: { p_school_id: string; p_student_id: string }
        Returns: Json
      }
      p7_complete_staff_exit_atomic: {
        Args: {
          p_actor_id: string
          p_allow_with_open_obligations?: boolean
          p_effective_on: string
          p_employee_id: string
          p_exit_note?: string
          p_school_id: string
          p_staff_membership_ids: string[]
        }
        Returns: Json
      }
      p7_decide_approval_atomic: {
        Args: {
          p_actor_id: string
          p_actor_roles: string[]
          p_approval_id: string
          p_decision: string
          p_expected_version: number
          p_note?: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_issue_certificate_atomic: {
        Args: {
          p_actor_id: string
          p_issued_on: string
          p_prefix: string
          p_replaces_id?: string
          p_request_id: string
          p_school_id: string
          p_snapshot: Json
          p_verification_code_hash: string
        }
        Returns: Json
      }
      p7_issue_library_copy: {
        Args: {
          p_borrower_profile_id: string
          p_borrower_student_id: string
          p_copy_id: string
          p_due_on: string
          p_issued_by: string
          p_issued_on: string
          p_max_active_loans?: number
          p_school_id: string
        }
        Returns: Json
      }
      p7_receive_goods: {
        Args: {
          p_actor_id: string
          p_delivered_qty: number
          p_location_id: string
          p_po_id: string
          p_po_line_id: string
          p_receipt_no: string
          p_received_on: string
          p_rejected_qty: number
          p_rejection_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_store_order_cancel_v2: {
        Args: {
          p_actor_id: string
          p_location_id?: string
          p_order_id: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_store_order_fulfil_v2: {
        Args: {
          p_actor_id: string
          p_location_id?: string
          p_order_id: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_store_order_reserve_v2: {
        Args: {
          p_idempotency_key: string
          p_items: Json
          p_location_id?: string
          p_note: string
          p_order_ref: string
          p_profile_id: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_store_order_return_v2: {
        Args: {
          p_actor_id: string
          p_location_id: string
          p_order_id: string
          p_product_id: string
          p_qty: number
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_store_product_adjust_stock: {
        Args: {
          p_actor_id: string
          p_delta: number
          p_expected_version: number
          p_location_id: string
          p_movement_type: string
          p_product_id: string
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      p7_toggle_department_flag: {
        Args: {
          p_actor_id?: string
          p_enabled: boolean
          p_expected_version: number
          p_key: string
          p_reason?: string
          p_school_id: string
          p_wind_down?: boolean
        }
        Returns: Json
      }
      p7_write_audit_event: {
        Args: {
          p_action: string
          p_actor_profile_id: string
          p_entity_id: string
          p_entity_type: string
          p_reason?: string
          p_redacted_diff?: Json
          p_school_id: string
        }
        Returns: undefined
      }
      publish_page_revision: {
        Args: {
          p_actor_profile_id: string
          p_expected_page_version: number
          p_expire_at: string
          p_page_id: string
          p_publish_at: string
          p_review_note: string
          p_revision_id: string
          p_school_id: string
        }
        Returns: Json
      }
      registry_approve_student_merge: {
        Args: { p_reason: string; p_review_id: string; p_school_id: string }
        Returns: Json
      }
      registry_get_roster_as_of: {
        Args: {
          p_academic_year_id?: string
          p_as_of: string
          p_school_id: string
          p_section_id?: string
        }
        Returns: {
          academic_year_id: string
          admission_no: string
          class_id: string
          effective_from: string
          effective_to: string
          enrolment_id: string
          enrolment_status: string
          full_name: string
          roll_no: number
          section_id: string
          student_id: string
          student_status: string
        }[]
      }
      release_application_hold: {
        Args: {
          p_actor_profile_id: string
          p_application_id: string
          p_new_status: string
          p_reason: string
          p_school_id: string
        }
        Returns: Json
      }
      replace_application_access_token: {
        Args: {
          p_actor_profile_id: string
          p_application_id: string
          p_expires_at: string
          p_new_token_hash: string
          p_school_id: string
        }
        Returns: Json
      }
      reserve_store_order: {
        Args: {
          p_idempotency_key: string
          p_items: Json
          p_note: string
          p_order_ref: string
          p_profile_id: string
          p_school_id: string
        }
        Returns: Json
      }
      revoke_my_other_sessions: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      submit_admission_application: {
        Args: {
          p_applicant_dob: string
          p_applicant_name: string
          p_client_request_id: string
          p_contact_email: string
          p_contact_phone: string
          p_guardian_name: string
          p_intake_id: string
          p_payload: Json
          p_reference_code: string
          p_school_id: string
          p_token_expires_at: string
          p_token_hash: string
        }
        Returns: Json
      }
      upsert_admission_intake_and_quota: {
        Args: {
          p_academic_year_id: string
          p_actor_profile_id: string
          p_application_fee_paise: number
          p_class_id: string
          p_closes_at: string
          p_eligibility: string
          p_fee_summary: string
          p_opens_at: string
          p_payable_on_apply: boolean
          p_required_docs: Json
          p_school_id: string
          p_status: string
          p_total_seats: number
          p_waitlist_enabled: boolean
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
    Enums: {},
  },
} as const
