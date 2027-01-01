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
      admin_wallet_credits: {
        Row: {
          admin_id: string
          amount_cents: number
          created_at: string
          id: string
          note: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_id: string
          amount_cents: number
          created_at?: string
          id: string
          note: string
          user_id: string
        }
        Update: {
          admin_id?: string
          amount_cents?: number
          created_at?: string
          id?: string
          note?: string
          user_id?: string
        }
        Relationships: []
      }
      telegram_jobs: {
        Row: {
          chat_id: number
          created_at: string
          edits: NonNullable<Json>
          error: string
          file_id: string
          id: string
          lease_id: string | null
          lease_until: string | null
          output_path: string | null
          processor_id: string | null
          replacements: NonNullable<Json>
          source_path: string | null
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          edits?: NonNullable<Json>
          error?: string
          file_id: string
          id?: string
          lease_id?: string | null
          lease_until?: string | null
          output_path?: string | null
          processor_id?: string | null
          replacements?: NonNullable<Json>
          source_path?: string | null
          state?: string
          updated_at?: string
        }
        Update: {
          chat_id?: number
          created_at?: string
          edits?: NonNullable<Json>
          error?: string
          file_id?: string
          id?: string
          lease_id?: string | null
          lease_until?: string | null
          output_path?: string | null
          processor_id?: string | null
          replacements?: NonNullable<Json>
          source_path?: string | null
          state?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_updates: {
        Row: {
          created_at: string
          handled_at: string | null
          payload: NonNullable<Json>
          update_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handled_at?: string | null
          payload: NonNullable<Json>
          update_id: number
        }
        Update: {
          created_at?: string
          handled_at?: string | null
          payload?: NonNullable<Json>
          update_id?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      pass_devices: {
        Row: { created_at: string; device_id: string; id: string; label: string; last_seen_at: string; user_id: string }
        ComputedFields: never
        Insert: { created_at?: string; device_id: string; id?: string; label?: string; last_seen_at?: string; user_id: string }
        Update: { created_at?: string; device_id?: string; id?: string; label?: string; last_seen_at?: string; user_id?: string }
        Relationships: []
      }
      support_messages: {
        Row: { body: string; created_at: string; id: string; is_admin: boolean; sender_id: string; ticket_id: string }
        ComputedFields: never
        Insert: { body: string; created_at?: string; id?: string; is_admin?: boolean; sender_id: string; ticket_id: string }
        Update: { body?: string; created_at?: string; id?: string; is_admin?: boolean; sender_id?: string; ticket_id?: string }
        Relationships: []
      }
      support_tickets: {
        Row: { category: string; created_at: string; id: string; status: string; subject: string; updated_at: string; user_id: string }
        ComputedFields: never
        Insert: { category?: string; created_at?: string; id?: string; status?: string; subject: string; updated_at?: string; user_id: string }
        Update: { category?: string; created_at?: string; id?: string; status?: string; subject?: string; updated_at?: string; user_id?: string }
        Relationships: []
      }
      user_passes: {
        Row: { device_limit: number; expires_at: string | null; plan_id: string; starts_at: string; updated_at: string; user_id: string }
        ComputedFields: never
        Insert: { device_limit?: number; expires_at?: string | null; plan_id: string; starts_at?: string; updated_at?: string; user_id: string }
        Update: { device_limit?: number; expires_at?: string | null; plan_id?: string; starts_at?: string; updated_at?: string; user_id?: string }
        Relationships: []
      }
      wallet_payments: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          id: string
          kind: string
          paid_at: string | null
          plan_id: string | null
          provider: string
          status: string
          track_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          id?: string
          kind?: string
          paid_at?: string | null
          plan_id?: string | null
          provider?: string
          status?: string
          track_id?: string | null
          user_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          id?: string
          kind?: string
          paid_at?: string | null
          plan_id?: string | null
          provider?: string
          status?: string
          track_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      wallet_transactions: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          kind: string
          ref: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          kind: string
          ref: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          kind?: string
          ref?: string
          user_id?: string
        }
        Relationships: []
      }
      wallets: {
        Row: {
          balance_cents: number
          created_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_cents?: number
          created_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          balance_cents?: number
          created_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_add_wallet_funds: {
        Args: {
          _amount_cents: number
          _note: string
          _request_id: string
          _user_id: string
        }
        Returns: number
      }
      admin_list_users: {
        Args: { _page?: number; _search?: string }
        Returns: Json
      }
      admin_user_history: { Args: { _user_id: string }; Returns: Json }
      charge_video: { Args: { _ref: string; _device_id?: string; _use_wallet?: boolean }; Returns: number }
      get_my_pass: { Args: Record<PropertyKey, never>; Returns: Json }
      register_pass_device: { Args: { _device_id: string; _label?: string }; Returns: Json }
      buy_pass_wallet: { Args: { _plan: string; _device_id?: string; _label?: string }; Returns: Json }
      admin_grant_pass: { Args: { _user_id: string; _plan: string }; Returns: Json }
      admin_revoke_pass: { Args: { _user_id: string }; Returns: boolean }
      admin_set_device_limit: { Args: { _user_id: string; _limit: number }; Returns: number }
      admin_remove_device: { Args: { _user_id: string; _device_row_id: string }; Returns: boolean }
      admin_user_pass: { Args: { _user_id: string }; Returns: Json }
      create_support_ticket: { Args: { _category: string; _subject: string; _body: string }; Returns: string }
      reply_support_ticket: { Args: { _ticket_id: string; _body: string }; Returns: boolean }
      my_support_tickets: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_support_tickets: { Args: { _status?: string }; Returns: Json }
      admin_set_ticket_status: { Args: { _ticket_id: string; _status: string }; Returns: boolean }
      claim_telegram_job: {
        Args: { _lease_id: string }
        Returns: {
          chat_id: number
          created_at: string
          edits: NonNullable<Json>
          error: string
          file_id: string
          id: string
          lease_id: string | null
          lease_until: string | null
          output_path: string | null
          processor_id: string | null
          replacements: NonNullable<Json>
          source_path: string | null
          state: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "telegram_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      confirm_oxapay_payment: {
        Args: {
          _amount_cents: number
          _currency: string
          _order_id: string
          _track_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_site_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "user"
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
      app_role: ["admin", "user"],
    },
  },
} as const
