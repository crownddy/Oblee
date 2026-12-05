/**
 * Hand-maintained types for the Oblee Supabase schema.
 * Source of truth: supabase/migrations/*.sql
 * Regenerate with `supabase gen types typescript --project-id <ref> > src/lib/types/database.ts`
 * once a Supabase project is linked.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole = "attendee" | "organiser" | "admin";
export type EventStatus = "published" | "archived" | "removed" | "cancelled";
export type EventVisibility = "public" | "private";
export type ContactKind = "whatsapp" | "call" | "email";
export type ReportStatus = "open" | "reviewing" | "resolved" | "dismissed";
export type EventCategory =
  | "party"
  | "music"
  | "concert"
  | "festival"
  | "food"
  | "network"
  | "fashion_show"
  | "webinar"
  | "carnival"
  | "owambe"
  | "trade_show"
  | "church";

export type NotificationKind =
  | "reminder_day_before"
  | "reminder_event_day"
  | "event_updated"
  | "event_cancelled"
  | "event_archived"
  | "category_match";
export type NotificationCategory =
  | "free_entry"
  | "carnival"
  | "church"
  | "ladies_free"
  | "party"
  | "music"
  | "festival"
  | "food";
export type ReminderKind = "day_before" | "event_day";

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          role: UserRole;
          avatar_url: string | null;
          date_of_birth: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string;
          role?: UserRole;
          avatar_url?: string | null;
          date_of_birth?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          avatar_url?: string | null;
        };
        Relationships: [];
      };
      events: {
        Row: {
          id: string;
          organiser_id: string;
          title: string;
          category: EventCategory;
          description: string;
          venue: string;
          city: string | null;
          starts_at: string;
          timezone: string;
          visibility: EventVisibility;
          security_note: string;
          identity_note: string;
          hero_image_url: string | null;
          color_from: string;
          color_to: string;
          tags: string[];
          is_free: boolean;
          ladies_free: boolean;
          ticket_signature: string;
          status: EventStatus;
          published_at: string | null;
          archived_at: string | null;
          cancelled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organiser_id: string;
          title: string;
          category: EventCategory;
          description?: string;
          venue: string;
          city?: string | null;
          starts_at: string;
          timezone?: string;
          visibility?: EventVisibility;
          security_note?: string;
          identity_note?: string;
          hero_image_url?: string | null;
          color_from?: string;
          color_to?: string;
          tags?: string[];
          is_free?: boolean;
          ladies_free?: boolean;
          ticket_signature?: string;
          status?: EventStatus;
          published_at?: string | null;
          archived_at?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          category?: EventCategory;
          description?: string;
          venue?: string;
          city?: string | null;
          starts_at?: string;
          timezone?: string;
          visibility?: EventVisibility;
          security_note?: string;
          identity_note?: string;
          hero_image_url?: string | null;
          color_from?: string;
          color_to?: string;
          tags?: string[];
          is_free?: boolean;
          ladies_free?: boolean;
          ticket_signature?: string;
          status?: EventStatus;
          archived_at?: string | null;
          cancelled_at?: string | null;
        };
        Relationships: [];
      };
      event_ticket_tiers: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          price: number;
          position: number;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          price: number;
          position?: number;
        };
        Update: {
          name?: string;
          price?: number;
          position?: number;
        };
        Relationships: [];
      };
      event_tables: {
        Row: {
          id: string;
          event_id: string;
          seats: number;
          quantity: number;
          position: number;
        };
        Insert: {
          id?: string;
          event_id: string;
          seats: number;
          quantity: number;
          position?: number;
        };
        Update: {
          seats?: number;
          quantity?: number;
          position?: number;
        };
        Relationships: [];
      };
      event_contacts: {
        Row: {
          id: string;
          event_id: string;
          kind: ContactKind;
          caption: string;
          country_code: string;
          value: string;
          position: number;
        };
        Insert: {
          id?: string;
          event_id: string;
          kind: ContactKind;
          caption: string;
          country_code?: string;
          value: string;
          position?: number;
        };
        Update: {
          kind?: ContactKind;
          caption?: string;
          country_code?: string;
          value?: string;
          position?: number;
        };
        Relationships: [];
      };
      event_access: {
        Row: {
          event_id: string;
          user_id: string;
          granted_by: string | null;
          created_at: string;
        };
        Insert: {
          event_id: string;
          user_id: string;
          granted_by?: string | null;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      saved_events: {
        Row: {
          user_id: string;
          event_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          event_id: string;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          kind: NotificationKind;
          title: string;
          body: string;
          event_id: string | null;
          event_title: string | null;
          dedupe_key: string;
          created_at: string;
          read_at: string | null;
          push_claimed_at: string | null;
          push_sent_at: string | null;
          push_attempts: number;
          push_error: string | null;
          push_requests: number;
          push_lease_id: string | null;
          push_lease_until: string | null;
          push_next_attempt_at: string | null;
          push_consecutive_failures: number;
          push_needs_review: boolean;
          push_abandoned_at: string | null;
          push_abandon_reason: string | null;
          push_uncertain_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind: NotificationKind;
          title: string;
          body: string;
          event_id?: string | null;
          event_title?: string | null;
          dedupe_key: string;
          created_at?: string;
          read_at?: string | null;
          push_claimed_at?: string | null;
          push_sent_at?: string | null;
          push_attempts?: number;
          push_error?: string | null;
          push_requests?: number;
          push_lease_id?: string | null;
          push_lease_until?: string | null;
          push_next_attempt_at?: string | null;
          push_consecutive_failures?: number;
          push_needs_review?: boolean;
          push_abandoned_at?: string | null;
          push_abandon_reason?: string | null;
          push_uncertain_at?: string | null;
        };
        Update: {
          read_at?: string | null;
          push_claimed_at?: string | null;
          push_sent_at?: string | null;
          push_attempts?: number;
          push_error?: string | null;
          push_requests?: number;
          push_lease_id?: string | null;
          push_lease_until?: string | null;
          push_next_attempt_at?: string | null;
          push_consecutive_failures?: number;
          push_needs_review?: boolean;
          push_abandoned_at?: string | null;
          push_abandon_reason?: string | null;
          push_uncertain_at?: string | null;
        };
        Relationships: [];
      };
      notification_preferences: {
        Row: {
          user_id: string;
          all_enabled: boolean;
          saved_events_enabled: boolean;
          reminder_day_before_time: string;
          reminder_event_day_time: string;
          timezone: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          all_enabled?: boolean;
          saved_events_enabled?: boolean;
          reminder_day_before_time?: string;
          reminder_event_day_time?: string;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          all_enabled?: boolean;
          saved_events_enabled?: boolean;
          reminder_day_before_time?: string;
          reminder_event_day_time?: string;
          timezone?: string;
        };
        Relationships: [];
      };
      notification_category_subscriptions: {
        Row: {
          user_id: string;
          category: NotificationCategory;
          created_at: string;
        };
        Insert: {
          user_id: string;
          category: NotificationCategory;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent: string | null;
          created_at: string;
          updated_at: string;
          last_success_at: string | null;
          last_error: string | null;
          failure_count: number;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent?: string | null;
          created_at?: string;
          updated_at?: string;
          last_success_at?: string | null;
          last_error?: string | null;
          failure_count?: number;
        };
        Update: {
          p256dh?: string;
          auth?: string;
          user_agent?: string | null;
          last_success_at?: string | null;
          last_error?: string | null;
          failure_count?: number;
        };
        Relationships: [];
      };
      event_reminders: {
        Row: {
          id: string;
          user_id: string;
          event_id: string;
          kind: ReminderKind;
          schedule_key: string;
          due_at: string;
          created_at: string;
          sent_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          event_id: string;
          kind: ReminderKind;
          schedule_key: string;
          due_at: string;
          created_at?: string;
          sent_at?: string | null;
        };
        Update: {
          due_at?: string;
          sent_at?: string | null;
        };
        Relationships: [];
      };
      event_reports: {
        Row: {
          id: string;
          event_id: string;
          reporter_id: string;
          reason: string;
          details: string;
          status: ReportStatus;
          created_at: string;
          resolved_at: string | null;
          resolved_by: string | null;
        };
        Insert: {
          id?: string;
          event_id: string;
          reporter_id: string;
          reason: string;
          details?: string;
          status?: ReportStatus;
        };
        Update: {
          status?: ReportStatus;
          resolved_at?: string | null;
          resolved_by?: string | null;
        };
        Relationships: [];
      };
      featured_events: {
        Row: {
          event_id: string;
          rank: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          event_id: string;
          rank?: number;
          created_by?: string | null;
        };
        Update: {
          rank?: number;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_event: { Args: { payload: Json }; Returns: string };
      update_event: { Args: { p_event_id: string; payload: Json }; Returns: undefined };
      archive_event: { Args: { p_event_id: string }; Returns: undefined };
      cancel_event: { Args: { p_event_id: string }; Returns: undefined };
      dispatch_due_notifications: { Args: { p_limit?: number }; Returns: number };
      dispatch_my_due_notifications: { Args: Record<string, never>; Returns: number };
      claim_pending_notifications: {
        Args: { p_limit?: number };
        Returns: Array<{
          id: string;
          user_id: string;
          kind: NotificationKind;
          title: string;
          body: string;
          event_id: string | null;
          created_at: string;
          push_attempts: number;
        }>;
      };
        claim_pending_notifications_v2: {
          Args: { p_limit?: number; p_lease_id?: string | null; p_lease_seconds?: number };
          Returns: Array<{
            id: string;
            user_id: string;
            kind: NotificationKind;
            title: string;
            body: string;
            event_id: string | null;
            created_at: string;
            push_attempts: number;
          }>;
        };
        begin_push_attempt: {
          Args: { p_id: string; p_lease_id: string };
          Returns: number | null;
        };
        settle_push_notification: {
          Args: {
            p_id: string;
            p_lease_id: string;
            p_outcome: string;
            p_error?: string | null;
            p_requests?: number;
          };
          Returns: string;
        };
        release_push_lease: {
          Args: {
            p_id: string;
            p_lease_id: string;
            p_error: string;
            p_backoff_seconds?: number;
          };
          Returns: boolean;
        };
        mark_push_uncertain: {
          Args: { p_id: string; p_lease_id: string; p_error: string };
          Returns: boolean;
        };
        requeue_push_notifications: {
          Args: { p_ids?: string[] | null; p_state?: string | null; p_limit?: number };
          Returns: number;
        };
        save_push_subscription: {
          Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_user_agent?: string | null };
          Returns: string;
        };
      delete_push_subscription: { Args: { p_endpoint: string }; Returns: number };
      set_notification_preferences: { Args: { payload: Json }; Returns: undefined };
      mark_notification_read: { Args: { p_notification_id: string }; Returns: undefined };
      mark_all_notifications_read: { Args: Record<string, never>; Returns: number };
      restore_event: { Args: { p_event_id: string }; Returns: undefined };
      set_event_featured: {
        Args: { p_event_id: string; p_featured: boolean; p_rank?: number };
        Returns: undefined;
      };
      grant_event_access: { Args: { p_event_id: string; p_email: string }; Returns: string };
      revoke_event_access: { Args: { p_event_id: string; p_user_id: string }; Returns: undefined };
      report_event: {
        Args: { p_event_id: string; p_reason: string; p_details?: string };
        Returns: string;
      };
      resolve_event_report: {
        Args: { p_report_id: string; p_status: ReportStatus };
        Returns: undefined;
      };
      set_user_role: { Args: { p_user_id: string; p_role: UserRole }; Returns: undefined };
      remove_event: { Args: { p_event_id: string }; Returns: undefined };
      promote_to_organiser: { Args: Record<string, never>; Returns: undefined };
      is_admin: { Args: Record<string, never>; Returns: boolean };
      is_verified_adult: { Args: { p_user_id?: string }; Returns: boolean };
      can_read_event_image: { Args: { p_name: string }; Returns: boolean };
      my_age_status: { Args: Record<string, never>; Returns: Json };
      set_my_date_of_birth: { Args: { p_date_of_birth: string }; Returns: string };
      admin_list_users: {
        Args: Record<string, never>;
        Returns: Array<{
          id: string;
          full_name: string;
          email: string;
          role: UserRole;
          created_at: string;
          age_verified: boolean;
        }>;
      };
    };
    Enums: {
      user_role: UserRole;
      event_status: EventStatus;
      event_visibility: EventVisibility;
      event_category: EventCategory;
      contact_kind: ContactKind;
      report_status: ReportStatus;
      notification_kind: NotificationKind;
      notification_category: NotificationCategory;
      reminder_kind: ReminderKind;
    };
    CompositeTypes: Record<string, never>;
  };
}
