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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      _migrations: {
        Row: {
          applied_at: string
          name: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          name: string
        }
        Update: {
          applied_at?: string
          name?: string
        }
        Relationships: []
      }
      acc_accounts: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          kind: string
          name: string
          pay_method: string | null
          shop_id: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          name: string
          pay_method?: string | null
          shop_id: string
          sort?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          name?: string
          pay_method?: string | null
          shop_id?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "acc_accounts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_accounts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_categories: {
        Row: {
          active: boolean
          created_at: string
          id: string
          key: string
          name: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          key: string
          name: string
          shop_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          key?: string
          name?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_categories_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_ledger: {
        Row: {
          amount: number
          at: string
          created_at: string
          created_by: string | null
          expense_id: string | null
          from_account: string | null
          id: string
          kind: string
          note: string
          receipt_id: string | null
          ref_id: string | null
          shop_id: string
          to_account: string | null
          void_reason: string
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          at?: string
          created_at?: string
          created_by?: string | null
          expense_id?: string | null
          from_account?: string | null
          id?: string
          kind: string
          note?: string
          receipt_id?: string | null
          ref_id?: string | null
          shop_id: string
          to_account?: string | null
          void_reason?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          at?: string
          created_at?: string
          created_by?: string | null
          expense_id?: string | null
          from_account?: string | null
          id?: string
          kind?: string
          note?: string
          receipt_id?: string | null
          ref_id?: string | null
          shop_id?: string
          to_account?: string | null
          void_reason?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "acc_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_ledger_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "shop_expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_ledger_from_account_fkey"
            columns: ["from_account"]
            isOneToOne: false
            referencedRelation: "acc_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_ledger_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_ledger_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_ledger_to_account_fkey"
            columns: ["to_account"]
            isOneToOne: false
            referencedRelation: "acc_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_ledger_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_period_closes: {
        Row: {
          closed_at: string
          closed_by: string | null
          id: string
          note: string
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          shop_id: string
          until: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string
          closed_by?: string | null
          id?: string
          note?: string
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          shop_id: string
          until: string
        }
        Update: {
          closed_at?: string
          closed_by?: string | null
          id?: string
          note?: string
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          shop_id?: string
          until?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_period_closes_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_period_closes_reopened_by_fkey"
            columns: ["reopened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_period_closes_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_purchase_orders: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          id: string
          lines: NonNullable<Json>
          note: string
          request: string | null
          shop_id: string
          status: string
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lines: NonNullable<Json>
          note?: string
          request?: string | null
          shop_id: string
          status?: string
          supplier_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lines?: NonNullable<Json>
          note?: string
          request?: string | null
          shop_id?: string
          status?: string
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_purchase_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchase_orders_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "acc_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_purchase_returns: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          lines: NonNullable<Json>
          note: string
          purchase_id: string
          request: string | null
          shop_id: string
          supplier_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          lines: NonNullable<Json>
          note?: string
          purchase_id: string
          request?: string | null
          shop_id: string
          supplier_id: string
          total: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          lines?: NonNullable<Json>
          note?: string
          purchase_id?: string
          request?: string | null
          shop_id?: string
          supplier_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "acc_purchase_returns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchase_returns_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "acc_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchase_returns_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchase_returns_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "acc_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_purchases: {
        Row: {
          attachment_url: string | null
          created_at: string
          created_by: string | null
          day: string
          id: string
          lines: NonNullable<Json>
          note: string
          po_id: string | null
          request: string | null
          shipping: number
          shop_id: string
          supplier_id: string
          total: number
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_url?: string | null
          created_at?: string
          created_by?: string | null
          day: string
          id?: string
          lines: NonNullable<Json>
          note?: string
          po_id?: string | null
          request?: string | null
          shipping?: number
          shop_id: string
          supplier_id: string
          total: number
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          attachment_url?: string | null
          created_at?: string
          created_by?: string | null
          day?: string
          id?: string
          lines?: NonNullable<Json>
          note?: string
          po_id?: string | null
          request?: string | null
          shipping?: number
          shop_id?: string
          supplier_id?: string
          total?: number
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "acc_purchases_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchases_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "acc_purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchases_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "acc_suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_purchases_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_recurring: {
        Row: {
          account_id: string | null
          active: boolean
          amount: number
          category: string
          created_at: string
          created_by: string | null
          day: number
          id: string
          last_month: string | null
          note: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          active?: boolean
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          day: number
          id?: string
          last_month?: string | null
          note?: string
          shop_id: string
        }
        Update: {
          account_id?: string | null
          active?: boolean
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          day?: number
          id?: string
          last_month?: string | null
          note?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_recurring_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "acc_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_recurring_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_recurring_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_settings: {
        Row: {
          credit_limit: number
          decimals: number
          hide_cards: string[]
          late_grace_min: number
          max_discount_pct: number
          paper: string
          receipt_address: string
          receipt_footer: string
          receipt_header: string
          service_pct: number
          shop_id: string
          tax_pct: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          credit_limit?: number
          decimals?: number
          hide_cards?: string[]
          late_grace_min?: number
          max_discount_pct?: number
          paper?: string
          receipt_address?: string
          receipt_footer?: string
          receipt_header?: string
          service_pct?: number
          shop_id: string
          tax_pct?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          credit_limit?: number
          decimals?: number
          hide_cards?: string[]
          late_grace_min?: number
          max_discount_pct?: number
          paper?: string
          receipt_address?: string
          receipt_footer?: string
          receipt_header?: string
          service_pct?: number
          shop_id?: string
          tax_pct?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "acc_settings_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_shifts: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          counted_cash: number | null
          diff: number | null
          expected_cash: number | null
          id: string
          note: string
          opened_at: string
          opened_by: string | null
          opening_cash: number
          reopen_count: number
          reopen_reason: string
          reopened_at: string | null
          reopened_by: string | null
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          counted_cash?: number | null
          diff?: number | null
          expected_cash?: number | null
          id?: string
          note?: string
          opened_at?: string
          opened_by?: string | null
          opening_cash: number
          reopen_count?: number
          reopen_reason?: string
          reopened_at?: string | null
          reopened_by?: string | null
          shop_id: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          counted_cash?: number | null
          diff?: number | null
          expected_cash?: number | null
          id?: string
          note?: string
          opened_at?: string
          opened_by?: string | null
          opening_cash?: number
          reopen_count?: number
          reopen_reason?: string
          reopened_at?: string | null
          reopened_by?: string | null
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_shifts_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_shifts_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_shifts_reopened_by_fkey"
            columns: ["reopened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_shifts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_staff: {
        Row: {
          chair_id: string
          code: string | null
          hire_date: string | null
          job: string
          phone: string | null
          photo_url: string | null
          rates: NonNullable<Json>
          salary_monthly: number
          shop_id: string
          status: string
          status_since: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chair_id: string
          code?: string | null
          hire_date?: string | null
          job?: string
          phone?: string | null
          photo_url?: string | null
          rates?: NonNullable<Json>
          salary_monthly?: number
          shop_id: string
          status?: string
          status_since?: string | null
          updated_at?: string
        }
        Update: {
          chair_id?: string
          code?: string | null
          hire_date?: string | null
          job?: string
          phone?: string | null
          photo_url?: string | null
          rates?: NonNullable<Json>
          salary_monthly?: number
          shop_id?: string
          status?: string
          status_since?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_staff_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: true
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_staff_moves: {
        Row: {
          account_id: string | null
          amount: number
          chair_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          month: string
          note: string
          shop_id: string
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          chair_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          month: string
          note?: string
          shop_id: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          chair_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          month?: string
          note?: string
          shop_id?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "acc_staff_moves_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "acc_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_moves_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_moves_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_moves_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_moves_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_staff_pay: {
        Row: {
          after_discount: boolean
          chair_id: string
          created_at: string
          created_by: string | null
          cycle: string
          daily: number
          drink_pct: number
          from_month: string
          id: string
          pay_type: string
          per_service: number
          product_pct: number
          salary: number
          service_pct: number | null
          shop_id: string
          tiers: NonNullable<Json>
          weekly: number
        }
        ComputedFields: never
        Insert: {
          after_discount?: boolean
          chair_id: string
          created_at?: string
          created_by?: string | null
          cycle?: string
          daily?: number
          drink_pct?: number
          from_month: string
          id?: string
          pay_type?: string
          per_service?: number
          product_pct?: number
          salary?: number
          service_pct?: number | null
          shop_id: string
          tiers?: NonNullable<Json>
          weekly?: number
        }
        Update: {
          after_discount?: boolean
          chair_id?: string
          created_at?: string
          created_by?: string | null
          cycle?: string
          daily?: number
          drink_pct?: number
          from_month?: string
          id?: string
          pay_type?: string
          per_service?: number
          product_pct?: number
          salary?: number
          service_pct?: number | null
          shop_id?: string
          tiers?: NonNullable<Json>
          weekly?: number
        }
        Relationships: [
          {
            foreignKeyName: "acc_staff_pay_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_pay_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_staff_pay_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      acc_suppliers: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          name: string
          note: string
          phone: string | null
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          note?: string
          phone?: string | null
          shop_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          note?: string
          phone?: string | null
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acc_suppliers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acc_suppliers_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      account_deletion_requests: {
        Row: {
          delete_after: string
          reason: string | null
          requested_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          delete_after?: string
          reason?: string | null
          requested_at?: string
          user_id: string
        }
        Update: {
          delete_after?: string
          reason?: string | null
          requested_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_deletion_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_prefs: {
        Row: {
          kpi_layout: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          kpi_layout: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          kpi_layout?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_prefs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_days: {
        Row: {
          day: string
          user_id: string
        }
        Insert: {
          day: string
          user_id: string
        }
        Update: {
          day?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_days_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance: {
        Row: {
          chair_id: string | null
          id: string
          in_at: string
          out_at: string | null
          profile_id: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          chair_id?: string | null
          id?: string
          in_at?: string
          out_at?: string | null
          profile_id: string
          shop_id: string
        }
        Update: {
          chair_id?: string | null
          id?: string
          in_at?: string
          out_at?: string | null
          profile_id?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          actor_role: string | null
          after: Json | null
          at: string
          before: Json | null
          entity: string
          entity_id: string | null
          id: number
          reason: string
          shop_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          actor_role?: string | null
          after?: Json | null
          at?: string
          before?: Json | null
          entity: string
          entity_id?: string | null
          id?: never
          reason?: string
          shop_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          actor_role?: string | null
          after?: Json | null
          at?: string
          before?: Json | null
          entity?: string
          entity_id?: string | null
          id?: never
          reason?: string
          shop_id?: string | null
        }
        Relationships: []
      }
      barber_profiles: {
        Row: {
          active: boolean
          bio: string
          chair_id: string
          days_off: number[]
          experience_years: number | null
          photo_url: string | null
          services: string[]
          skills: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          bio?: string
          chair_id: string
          days_off?: number[]
          experience_years?: number | null
          photo_url?: string | null
          services?: string[]
          skills?: string[]
          updated_at?: string
        }
        Update: {
          active?: boolean
          bio?: string
          chair_id?: string
          days_off?: number[]
          experience_years?: number | null
          photo_url?: string | null
          services?: string[]
          skills?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "barber_profiles_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: true
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_chat_events: {
        Row: {
          at: string
          group_id: string
          rev: number
        }
        ComputedFields: never
        Insert: {
          at?: string
          group_id: string
          rev?: number
        }
        Update: {
          at?: string
          group_id?: string
          rev?: number
        }
        Relationships: []
      }
      booking_message_reads: {
        Row: {
          group_id: string
          last_delivered: number
          last_seen: number
          reader: string
          viewing_until: string | null
        }
        ComputedFields: never
        Insert: {
          group_id: string
          last_delivered?: number
          last_seen: number
          reader: string
          viewing_until?: string | null
        }
        Update: {
          group_id?: string
          last_delivered?: number
          last_seen?: number
          reader?: string
          viewing_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_message_reads_reader_fkey"
            columns: ["reader"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_messages: {
        Row: {
          body: string
          client_id: string | null
          created_at: string
          event: string | null
          group_id: string
          id: number
          image_path: string | null
          kind: string
          sender: string | null
          staff: boolean
        }
        ComputedFields: never
        Insert: {
          body: string
          client_id?: string | null
          created_at?: string
          event?: string | null
          group_id: string
          id?: never
          image_path?: string | null
          kind?: string
          sender?: string | null
          staff: boolean
        }
        Update: {
          body?: string
          client_id?: string | null
          created_at?: string
          event?: string | null
          group_id?: string
          id?: never
          image_path?: string | null
          kind?: string
          sender?: string | null
          staff?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "booking_messages_sender_fkey"
            columns: ["sender"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_near_alerts: {
        Row: {
          group_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
        }
        Update: {
          group_id?: string
        }
        Relationships: []
      }
      booking_reminders: {
        Row: {
          attempts: number
          audience: string
          created_at: string
          due_at: string
          group_id: string
          id: number
          idem_key: string
          offset_min: number
          reason: string | null
          sent_at: string | null
          shop_id: string
          slot_at: string
          status: string
          step: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          audience: string
          created_at?: string
          due_at: string
          group_id: string
          id?: never
          idem_key: string
          offset_min: number
          reason?: string | null
          sent_at?: string | null
          shop_id: string
          slot_at: string
          status?: string
          step: number
          updated_at?: string
        }
        Update: {
          attempts?: number
          audience?: string
          created_at?: string
          due_at?: string
          group_id?: string
          id?: never
          idem_key?: string
          offset_min?: number
          reason?: string | null
          sent_at?: string | null
          shop_id?: string
          slot_at?: string
          status?: string
          step?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_reminders_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_requests: {
        Row: {
          created_at: string
          customer_id: string
          request_id: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          request_id: string
          result: NonNullable<Json>
        }
        Update: {
          created_at?: string
          customer_id?: string
          request_id?: string
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "booking_requests_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_shares: {
        Row: {
          created_at: string
          customer_id: string
          expires_at: string
          group_id: string
          revoked_at: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          expires_at: string
          group_id: string
          revoked_at?: string | null
          token: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          expires_at?: string
          group_id?: string
          revoked_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_shares_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      branch_transfers: {
        Row: {
          chair_from: string | null
          chair_to: string | null
          created_at: string
          created_by: string | null
          detail: string
          from_shop: string
          id: string
          item_from: string | null
          item_to: string | null
          kind: string
          main_shop_id: string
          note: string
          qty: number | null
          to_shop: string | null
        }
        ComputedFields: never
        Insert: {
          chair_from?: string | null
          chair_to?: string | null
          created_at?: string
          created_by?: string | null
          detail?: string
          from_shop: string
          id?: string
          item_from?: string | null
          item_to?: string | null
          kind: string
          main_shop_id: string
          note?: string
          qty?: number | null
          to_shop?: string | null
        }
        Update: {
          chair_from?: string | null
          chair_to?: string | null
          created_at?: string
          created_by?: string | null
          detail?: string
          from_shop?: string
          id?: string
          item_from?: string | null
          item_to?: string | null
          kind?: string
          main_shop_id?: string
          note?: string
          qty?: number | null
          to_shop?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "branch_transfers_chair_from_fkey"
            columns: ["chair_from"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_chair_to_fkey"
            columns: ["chair_to"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_from_shop_fkey"
            columns: ["from_shop"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_item_from_fkey"
            columns: ["item_from"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_item_to_fkey"
            columns: ["item_to"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_main_shop_id_fkey"
            columns: ["main_shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_transfers_to_shop_fkey"
            columns: ["to_shop"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      business_counters: {
        Row: {
          next_no: number
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          next_no: number
          owner_id: string
        }
        Update: {
          next_no?: number
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_counters_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chairs: {
        Row: {
          barber_name: string
          commission_pct: number
          custom_role_id: string | null
          ends_at: string | null
          fixed_seat: boolean
          grace_until: string | null
          id: string
          label: string | null
          off_reason: string | null
          position: number
          profile_id: string | null
          role: string
          seat: string | null
          seat_day: string | null
          shop_id: string
          status: string
          ticket_id: string | null
        }
        ComputedFields: never
        Insert: {
          barber_name: string
          commission_pct?: number
          custom_role_id?: string | null
          ends_at?: string | null
          fixed_seat?: boolean
          grace_until?: string | null
          id?: string
          label?: string | null
          off_reason?: string | null
          position: number
          profile_id?: string | null
          role?: string
          seat?: string | null
          seat_day?: string | null
          shop_id: string
          status?: string
          ticket_id?: string | null
        }
        Update: {
          barber_name?: string
          commission_pct?: number
          custom_role_id?: string | null
          ends_at?: string | null
          fixed_seat?: boolean
          grace_until?: string | null
          id?: string
          label?: string | null
          off_reason?: string | null
          position?: number
          profile_id?: string | null
          role?: string
          seat?: string | null
          seat_day?: string | null
          shop_id?: string
          status?: string
          ticket_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chairs_custom_role_fk"
            columns: ["shop_id", "custom_role_id"]
            isOneToOne: false
            referencedRelation: "shop_custom_roles"
            referencedColumns: ["shop_id", "id"]
          },
          {
            foreignKeyName: "chairs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chairs_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chairs_ticket_fk"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      coupon_campaigns: {
        Row: {
          active: boolean
          budget_egp: number
          created_at: string
          discount_egp: number
          expires_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          budget_egp: number
          created_at?: string
          discount_egp: number
          expires_at: string
          id?: string
          name: string
        }
        Update: {
          active?: boolean
          budget_egp?: number
          created_at?: string
          discount_egp?: number
          expires_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      coupons: {
        Row: {
          active: boolean
          amount_egp: number | null
          campaign_batch: string | null
          campaign_id: string | null
          code: string
          created_at: string
          cycles: string[] | null
          expires_at: string
          free_months: number | null
          kind: string
          legacy_max_uses: number | null
          max_uses: number
          new_only: boolean
          note: string
          pct: number | null
          plans: string[] | null
          shops: string[] | null
          starts_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount_egp?: number | null
          campaign_batch?: string | null
          campaign_id?: string | null
          code: string
          created_at?: string
          cycles?: string[] | null
          expires_at: string
          free_months?: number | null
          kind?: string
          legacy_max_uses?: number | null
          max_uses?: number
          new_only?: boolean
          note?: string
          pct?: number | null
          plans?: string[] | null
          shops?: string[] | null
          starts_at?: string | null
        }
        Update: {
          active?: boolean
          amount_egp?: number | null
          campaign_batch?: string | null
          campaign_id?: string | null
          code?: string
          created_at?: string
          cycles?: string[] | null
          expires_at?: string
          free_months?: number | null
          kind?: string
          legacy_max_uses?: number | null
          max_uses?: number
          new_only?: boolean
          note?: string
          pct?: number | null
          plans?: string[] | null
          shops?: string[] | null
          starts_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coupons_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "coupon_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      desk_booking_requests: {
        Row: {
          actor: string
          payload_hash: string
          request_key: string
          result: NonNullable<Json>
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          payload_hash: string
          request_key: string
          result: NonNullable<Json>
          shop_id: string
        }
        Update: {
          actor?: string
          payload_hash?: string
          request_key?: string
          result?: NonNullable<Json>
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "desk_booking_requests_actor_fkey"
            columns: ["actor"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "desk_booking_requests_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      desk_favorites: {
        Row: {
          keys: string[]
          shop_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          keys?: string[]
          shop_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          keys?: string[]
          shop_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "desk_favorites_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "desk_favorites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      do_not_contact: {
        Row: {
          active: boolean
          changed_at: string
          changed_by: string | null
          phone: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          changed_at?: string
          changed_by?: string | null
          phone: string
        }
        Update: {
          active?: boolean
          changed_at?: string
          changed_by?: string | null
          phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "do_not_contact_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      eg_cities: {
        Row: {
          governorate: string
          id: number
          lat: number
          lng: number
          name: string
          name_en: string | null
          sort: number
        }
        ComputedFields: never
        Insert: {
          governorate: string
          id?: never
          lat: number
          lng: number
          name: string
          name_en?: string | null
          sort?: number
        }
        Update: {
          governorate?: string
          id?: never
          lat?: number
          lng?: number
          name?: string
          name_en?: string | null
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "eg_cities_governorate_fkey"
            columns: ["governorate"]
            isOneToOne: false
            referencedRelation: "eg_governorates"
            referencedColumns: ["code"]
          },
        ]
      }
      eg_governorates: {
        Row: {
          code: string
          lat: number
          lng: number
          max_lat: number
          max_lng: number
          min_lat: number
          min_lng: number
          name: string
          name_en: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          code: string
          lat: number
          lng: number
          max_lat: number
          max_lng: number
          min_lat: number
          min_lng: number
          name: string
          name_en: string
          sort?: number
        }
        Update: {
          code?: string
          lat?: number
          lng?: number
          max_lat?: number
          max_lng?: number
          min_lat?: number
          min_lng?: number
          name?: string
          name_en?: string
          sort?: number
        }
        Relationships: []
      }
      faq: {
        Row: {
          a_ar: string
          a_en: string | null
          active: boolean
          audience: string
          created_at: string
          id: string
          plans: string[] | null
          q_ar: string
          q_en: string | null
          section: string
          sort: number
          updated_at: string
          updated_by: string | null
          faq_json: Json | null
        }
        ComputedFields: "faq_json"
        Insert: {
          a_ar: string
          a_en?: string | null
          active?: boolean
          audience?: string
          created_at?: string
          id?: string
          plans?: string[] | null
          q_ar: string
          q_en?: string | null
          section: string
          sort?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          a_ar?: string
          a_en?: string | null
          active?: boolean
          audience?: string
          created_at?: string
          id?: string
          plans?: string[] | null
          q_ar?: string
          q_en?: string | null
          section?: string
          sort?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "faq_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      faq_hits: {
        Row: {
          day: string
          faq_id: string
          n: number
        }
        ComputedFields: never
        Insert: {
          day?: string
          faq_id: string
          n?: number
        }
        Update: {
          day?: string
          faq_id?: string
          n?: number
        }
        Relationships: [
          {
            foreignKeyName: "faq_hits_faq_id_fkey"
            columns: ["faq_id"]
            isOneToOne: false
            referencedRelation: "faq"
            referencedColumns: ["id"]
          },
        ]
      }
      faq_misses: {
        Row: {
          audience: string
          body: string
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: string
          section: string | null
        }
        ComputedFields: never
        Insert: {
          audience: string
          body: string
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          section?: string | null
        }
        Update: {
          audience?: string
          body?: string
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          section?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "faq_misses_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      favorites: {
        Row: {
          chair_id: string | null
          created_at: string
          customer_id: string
          id: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          chair_id?: string | null
          created_at?: string
          customer_id: string
          id?: string
          shop_id: string
        }
        Update: {
          chair_id?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          enabled: boolean
          key: string
          message: string
          note: string
          rollout_pct: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          key: string
          message?: string
          note?: string
          rollout_pct?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          key?: string
          message?: string
          note?: string
          rollout_pct?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feature_flags_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fx_rates: {
        Row: {
          egp_per_usd: number
          id: number
          set_at: string
          set_by: string | null
        }
        ComputedFields: never
        Insert: {
          egp_per_usd: number
          id?: number
          set_at?: string
          set_by?: string | null
        }
        Update: {
          egp_per_usd?: number
          id?: number
          set_at?: string
          set_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fx_rates_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      home_messages: {
        Row: {
          body: string
          created_at: string
          id: number
          request_id: string
          sender: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: never
          request_id: string
          sender: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: never
          request_id?: string
          sender?: string
        }
        Relationships: [
          {
            foreignKeyName: "home_messages_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "home_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_messages_sender_fkey"
            columns: ["sender"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      home_offers: {
        Row: {
          created_at: string
          id: string
          note: string
          price: number
          request_id: string
          shop_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          note?: string
          price: number
          request_id: string
          shop_id: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          note?: string
          price?: number
          request_id?: string
          shop_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "home_offers_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "home_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_offers_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      home_requests: {
        Row: {
          address: string
          area: string
          at: string
          chosen_offer: string | null
          created_at: string
          customer_id: string
          for_whom: string
          id: string
          lat: number
          lng: number
          notes: string
          people: number
          services: string[]
          status: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          area: string
          at: string
          chosen_offer?: string | null
          created_at?: string
          customer_id: string
          for_whom: string
          id?: string
          lat: number
          lng: number
          notes?: string
          people: number
          services: string[]
          status?: string
        }
        Update: {
          address?: string
          area?: string
          at?: string
          chosen_offer?: string | null
          created_at?: string
          customer_id?: string
          for_whom?: string
          id?: string
          lat?: number
          lng?: number
          notes?: string
          people?: number
          services?: string[]
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "home_requests_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          admin_note: string | null
          auto_renew: boolean
          branch_ids: string[] | null
          change_from_end: string | null
          change_from_plan: string | null
          coupon: string | null
          coupon_amount: number | null
          coupon_pct: number | null
          created_at: string
          cycle: string
          discount_pct: number
          egp: number
          egp_per_usd: number
          free_months: number | null
          id: string
          idempotency_key: string | null
          is_renewal: boolean
          kind: string
          number: number | null
          pay_to: Json | null
          payer: string | null
          payer_ref: string | null
          paymob_order: number | null
          period_end: string | null
          period_start: string | null
          plan: string
          plan_change: string | null
          provider: string
          provider_ref: string | null
          rate_date: string
          ref_credits: number
          reject_reason: string | null
          resubmit_reason: string | null
          settled_at: string | null
          shop_id: string
          shop_pct: number | null
          status: string
          submitted_at: string | null
          usd: number
          usd_full: number | null
          shop_invite_reward: undefined | null
        }
        ComputedFields: "shop_invite_reward"
        Insert: {
          admin_note?: string | null
          auto_renew?: boolean
          branch_ids?: string[] | null
          change_from_end?: string | null
          change_from_plan?: string | null
          coupon?: string | null
          coupon_amount?: number | null
          coupon_pct?: number | null
          created_at?: string
          cycle: string
          discount_pct?: number
          egp: number
          egp_per_usd: number
          free_months?: number | null
          id?: string
          idempotency_key?: string | null
          is_renewal?: boolean
          kind?: string
          number?: number | null
          pay_to?: Json | null
          payer?: string | null
          payer_ref?: string | null
          paymob_order?: number | null
          period_end?: string | null
          period_start?: string | null
          plan: string
          plan_change?: string | null
          provider?: string
          provider_ref?: string | null
          rate_date: string
          ref_credits?: number
          reject_reason?: string | null
          resubmit_reason?: string | null
          settled_at?: string | null
          shop_id: string
          shop_pct?: number | null
          status?: string
          submitted_at?: string | null
          usd: number
          usd_full?: number | null
        }
        Update: {
          admin_note?: string | null
          auto_renew?: boolean
          branch_ids?: string[] | null
          change_from_end?: string | null
          change_from_plan?: string | null
          coupon?: string | null
          coupon_amount?: number | null
          coupon_pct?: number | null
          created_at?: string
          cycle?: string
          discount_pct?: number
          egp?: number
          egp_per_usd?: number
          free_months?: number | null
          id?: string
          idempotency_key?: string | null
          is_renewal?: boolean
          kind?: string
          number?: number | null
          pay_to?: Json | null
          payer?: string | null
          payer_ref?: string | null
          paymob_order?: number | null
          period_end?: string | null
          period_start?: string | null
          plan?: string
          plan_change?: string | null
          provider?: string
          provider_ref?: string | null
          rate_date?: string
          ref_credits?: number
          reject_reason?: string | null
          resubmit_reason?: string | null
          settled_at?: string | null
          shop_id?: string
          shop_pct?: number | null
          status?: string
          submitted_at?: string | null
          usd?: number
          usd_full?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_change_from_plan_fkey"
            columns: ["change_from_plan"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "invoices_coupon_fkey"
            columns: ["coupon"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "invoices_plan_fkey"
            columns: ["plan"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "invoices_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      item_presets: {
        Row: {
          category: string
          id: number
          kind: string
          name: string
          name_en: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          id?: number
          kind: string
          name: string
          name_en: string
          sort?: number
        }
        Update: {
          category?: string
          id?: number
          kind?: string
          name?: string
          name_en?: string
          sort?: number
        }
        Relationships: []
      }
      listing_matches: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          distance_m: number
          id: number
          listing_id: string
          same_name: boolean
          shop_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          distance_m: number
          id?: never
          listing_id: string
          same_name?: boolean
          shop_id: string
          status?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          distance_m?: number
          id?: never
          listing_id?: string
          same_name?: boolean
          shop_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_matches_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_matches_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_requests: {
        Row: {
          created_at: string
          handled_at: string | null
          id: string
          kind: string
          listing_id: string
          name: string
          note: string
          phone: string
          requested_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handled_at?: string | null
          id?: string
          kind: string
          listing_id: string
          name: string
          note?: string
          phone: string
          requested_by?: string | null
        }
        Update: {
          created_at?: string
          handled_at?: string | null
          id?: string
          kind?: string
          listing_id?: string
          name?: string
          note?: string
          phone?: string
          requested_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "listing_requests_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      listings: {
        Row: {
          added_by: string | null
          address: string
          city_id: number | null
          claimed_shop_id: string | null
          consent_at: string | null
          created_at: string
          governorate: string | null
          hidden: boolean
          hours: string
          id: string
          kind: string | null
          lat: number
          lng: number
          name: string
          phone: string | null
          removed_at: string | null
          source: string
          source_id: string
          synced_at: string | null
          updated_at: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          address?: string
          city_id?: number | null
          claimed_shop_id?: string | null
          consent_at?: string | null
          created_at?: string
          governorate?: string | null
          hidden?: boolean
          hours?: string
          id?: string
          kind?: string | null
          lat: number
          lng: number
          name: string
          phone?: string | null
          removed_at?: string | null
          source?: string
          source_id: string
          synced_at?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          added_by?: string | null
          address?: string
          city_id?: number | null
          claimed_shop_id?: string | null
          consent_at?: string | null
          created_at?: string
          governorate?: string | null
          hidden?: boolean
          hours?: string
          id?: string
          kind?: string | null
          lat?: number
          lng?: number
          name?: string
          phone?: string | null
          removed_at?: string | null
          source?: string
          source_id?: string
          synced_at?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "listings_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listings_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "eg_cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listings_claimed_shop_id_fkey"
            columns: ["claimed_shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listings_governorate_fkey"
            columns: ["governorate"]
            isOneToOne: false
            referencedRelation: "eg_governorates"
            referencedColumns: ["code"]
          },
        ]
      }
      marketing_offers: {
        Row: {
          ad_value_egp: number | null
          duration_days: number
          key: string
          kind: string
          orderable: boolean
          price_egp: number
          sort: number
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_value_egp?: number | null
          duration_days?: number
          key: string
          kind: string
          orderable?: boolean
          price_egp: number
          sort?: number
          tier: string
          updated_at?: string
        }
        Update: {
          ad_value_egp?: number | null
          duration_days?: number
          key?: string
          kind?: string
          orderable?: boolean
          price_egp?: number
          sort?: number
          tier?: string
          updated_at?: string
        }
        Relationships: [
        ]
      }
      marketing_orders: {
        Row: {
          admin_note: string | null
          created_at: string
          created_by: string
          duration_days: number
          ends_on: string | null
          id: string
          kind: string
          note: string | null
          offer_key: string
          payment_status: string
          price_egp: number
          ref: number
          request_key: string
          shop_id: string
          starts_on: string | null
          status: string
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          created_at?: string
          created_by: string
          duration_days: number
          ends_on?: string | null
          id?: string
          kind: string
          note?: string | null
          offer_key: string
          payment_status?: string
          price_egp: number
          ref?: number
          request_key: string
          shop_id: string
          starts_on?: string | null
          status?: string
          tier: string
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          created_at?: string
          created_by?: string
          duration_days?: number
          ends_on?: string | null
          id?: string
          kind?: string
          note?: string | null
          offer_key?: string
          payment_status?: string
          price_egp?: number
          ref?: number
          request_key?: string
          shop_id?: string
          starts_on?: string | null
          status?: string
          tier?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketing_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_orders_offer_key_fkey"
            columns: ["offer_key"]
            isOneToOne: false
            referencedRelation: "marketing_offers"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "marketing_orders_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          attempts: number
          body: string
          claimed_at: string | null
          created_at: string
          failed_at: string | null
          id: number
          kind: string
          notice_id: string | null
          reached_at: string | null
          sent_at: string | null
          shop_id: string | null
          title: string
          url: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body: string
          claimed_at?: string | null
          created_at?: string
          failed_at?: string | null
          id?: never
          kind: string
          notice_id?: string | null
          reached_at?: string | null
          sent_at?: string | null
          shop_id?: string | null
          title: string
          url?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          body?: string
          claimed_at?: string | null
          created_at?: string
          failed_at?: string | null
          id?: never
          kind?: string
          notice_id?: string | null
          reached_at?: string | null
          sent_at?: string | null
          shop_id?: string | null
          title?: string
          url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "platform_notice_schedule"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      open_now: {
        Row: {
          kind: string
          n: number
          slot: string
        }
        Insert: {
          kind: string
          n?: number
          slot: string
        }
        Update: {
          kind?: string
          n?: number
          slot?: string
        }
        Relationships: []
      }
      otp_codes: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          email: string | null
          expires_at: string
          failed_at: string | null
          id: string
          ip: string | null
          phone: string | null
          purpose: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          email?: string | null
          expires_at: string
          failed_at?: string | null
          id?: string
          ip?: string | null
          phone?: string | null
          purpose: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          email?: string | null
          expires_at?: string
          failed_at?: string | null
          id?: string
          ip?: string | null
          phone?: string | null
          purpose?: string
        }
        Relationships: []
      }
      paymob_events: {
        Row: {
          amount_cents: number
          at: string
          invoice_id: string | null
          order_id: number
          outcome: string
          transaction_id: number
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          at?: string
          invoice_id?: string | null
          order_id: number
          outcome: string
          transaction_id: number
        }
        Update: {
          amount_cents?: number
          at?: string
          invoice_id?: string | null
          order_id?: number
          outcome?: string
          transaction_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "paymob_events_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_refunds: {
        Row: {
          created_at: string
          egp: number
          id: string
          invoice_id: string
          method: string
          reason: string
          ref: string | null
          refunded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          egp: number
          id?: string
          invoice_id: string
          method: string
          reason: string
          ref?: string | null
          refunded_by?: string | null
        }
        Update: {
          created_at?: string
          egp?: number
          id?: string
          invoice_id?: string
          method?: string
          reason?: string
          ref?: string | null
          refunded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_refunds_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_refunds_refunded_by_fkey"
            columns: ["refunded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          active: boolean
          branch_usd: number | null
          color: string | null
          description: string | null
          discount_pct: number
          features: string[]
          icon: string | null
          key: string
          max_chairs: number | null
          max_staff: number | null
          mode: string
          monthly_tickets: number | null
          name: string
          name_en: string | null
          public_listing: boolean
          public_offer: boolean
          referral_rewards: boolean
          signup_hidden: boolean
          sort: number
          tier: number | null
          usd: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          branch_usd?: number | null
          color?: string | null
          description?: string | null
          discount_pct?: number
          features?: string[]
          icon?: string | null
          key: string
          max_chairs?: number | null
          max_staff?: number | null
          mode?: string
          monthly_tickets?: number | null
          name: string
          name_en?: string | null
          public_listing?: boolean
          public_offer?: boolean
          referral_rewards?: boolean
          signup_hidden?: boolean
          sort?: number
          tier?: number | null
          usd: number
        }
        Update: {
          active?: boolean
          branch_usd?: number | null
          color?: string | null
          description?: string | null
          discount_pct?: number
          features?: string[]
          icon?: string | null
          key?: string
          max_chairs?: number | null
          max_staff?: number | null
          mode?: string
          monthly_tickets?: number | null
          name?: string
          name_en?: string | null
          public_listing?: boolean
          public_offer?: boolean
          referral_rewards?: boolean
          signup_hidden?: boolean
          sort?: number
          tier?: number | null
          usd?: number
        }
        Relationships: []
      }
      platform_areas: {
        Row: {
          active: boolean
          id: string
          name: string
          name_en: string
          sort: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          id?: string
          name: string
          name_en?: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          id?: string
          name?: string
          name_en?: string
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      platform_audit_log: {
        Row: {
          aal: string | null
          action: string
          actor: string | null
          actor_role: string | null
          after: Json | null
          at: string
          before: Json | null
          id: number
          target_id: string | null
          target_table: string
        }
        ComputedFields: never
        Insert: {
          aal?: string | null
          action: string
          actor?: string | null
          actor_role?: string | null
          after?: Json | null
          at?: string
          before?: Json | null
          id?: never
          target_id?: string | null
          target_table: string
        }
        Update: {
          aal?: string | null
          action?: string
          actor?: string | null
          actor_role?: string | null
          after?: Json | null
          at?: string
          before?: Json | null
          id?: never
          target_id?: string | null
          target_table?: string
        }
        Relationships: []
      }
      platform_banners: {
        Row: {
          active: boolean
          audience: string
          created_at: string
          ends_at: string
          id: string
          link: string | null
          starts_at: string
          text_ar: string
          text_en: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          audience?: string
          created_at?: string
          ends_at: string
          id?: string
          link?: string | null
          starts_at?: string
          text_ar: string
          text_en?: string
        }
        Update: {
          active?: boolean
          audience?: string
          created_at?: string
          ends_at?: string
          id?: string
          link?: string | null
          starts_at?: string
          text_ar?: string
          text_en?: string
        }
        Relationships: []
      }
      platform_custom_roles: {
        Row: {
          id: string
          name: string
          perms: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          perms: string[]
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          perms?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      platform_expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          day: string
          id: string
          note: string
          request_id: string | null
          treasury: string | null
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          day: string
          id?: string
          note?: string
          request_id?: string | null
          treasury?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          day?: string
          id?: string
          note?: string
          request_id?: string | null
          treasury?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_expenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_expenses_treasury_fkey"
            columns: ["treasury"]
            isOneToOne: false
            referencedRelation: "platform_treasuries"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "platform_expenses_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_journal: {
        Row: {
          created_at: string
          created_by: string | null
          day: string
          id: string
          kind: string
          memo: string
          reason: string | null
          ref: number
          request_id: string | null
          reverses: string | null
          source_id: string | null
          source_type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          day: string
          id?: string
          kind: string
          memo?: string
          reason?: string | null
          ref?: never
          request_id?: string | null
          reverses?: string | null
          source_id?: string | null
          source_type?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          day?: string
          id?: string
          kind?: string
          memo?: string
          reason?: string | null
          ref?: never
          request_id?: string | null
          reverses?: string | null
          source_id?: string | null
          source_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_journal_reverses_fkey"
            columns: ["reverses"]
            isOneToOne: true
            referencedRelation: "platform_journal"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_journal_lines: {
        Row: {
          account: string
          amount: number
          id: number
          journal_id: string
          treasury_id: string | null
        }
        ComputedFields: never
        Insert: {
          account: string
          amount: number
          id?: never
          journal_id: string
          treasury_id?: string | null
        }
        Update: {
          account?: string
          amount?: number
          id?: never
          journal_id?: string
          treasury_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_journal_lines_journal_id_fkey"
            columns: ["journal_id"]
            isOneToOne: false
            referencedRelation: "platform_journal"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_journal_lines_treasury_id_fkey"
            columns: ["treasury_id"]
            isOneToOne: false
            referencedRelation: "platform_treasuries"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_notice_schedule: {
        Row: {
          audience: string
          body_ar: string
          body_en: string
          cancelled_at: string | null
          created_by: string | null
          dispatched_at: string | null
          id: string
          last_profile: string | null
          queued: number
          scheduled_at: string
          template_id: string
          title_ar: string
          title_en: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          audience: string
          body_ar: string
          body_en: string
          cancelled_at?: string | null
          created_by?: string | null
          dispatched_at?: string | null
          id: string
          last_profile?: string | null
          queued?: number
          scheduled_at: string
          template_id: string
          title_ar: string
          title_en: string
          url?: string | null
        }
        Update: {
          audience?: string
          body_ar?: string
          body_en?: string
          cancelled_at?: string | null
          created_by?: string | null
          dispatched_at?: string | null
          id?: string
          last_profile?: string | null
          queued?: number
          scheduled_at?: string
          template_id?: string
          title_ar?: string
          title_en?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_notice_schedule_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_notice_schedule_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "platform_notice_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_notice_templates: {
        Row: {
          body_ar: string
          body_en: string
          id: string
          name: string
          title_ar: string
          title_en: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          body_ar: string
          body_en: string
          id?: string
          name: string
          title_ar: string
          title_en: string
          url?: string | null
        }
        Update: {
          body_ar?: string
          body_en?: string
          id?: string
          name?: string
          title_ar?: string
          title_en?: string
          url?: string | null
        }
        Relationships: []
      }
      platform_roles: {
        Row: {
          custom_role_id: string | null
          granted_at: string
          granted_by: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          custom_role_id?: string | null
          granted_at?: string
          granted_by?: string | null
          role: string
          user_id: string
        }
        Update: {
          custom_role_id?: string | null
          granted_at?: string
          granted_by?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_roles_custom_role_id_fkey"
            columns: ["custom_role_id"]
            isOneToOne: false
            referencedRelation: "platform_custom_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_treasuries: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          currency: string
          id: string
          key: string
          kind: string
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          key: string
          kind: string
          name: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          key?: string
          kind?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_treasuries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          deleted_at: string | null
          full_name: string
          haircut_remind_days: number | null
          id: string
          no_shows: number
          phone: string | null
          phone_verified: boolean
          points: number
          role: string
          suspended_at: string | null
          suspended_by: string | null
          suspended_reason: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          visits: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          full_name?: string
          haircut_remind_days?: number | null
          id: string
          no_shows?: number
          phone?: string | null
          phone_verified?: boolean
          points?: number
          role?: string
          suspended_at?: string | null
          suspended_by?: string | null
          suspended_reason?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          visits?: number
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          full_name?: string
          haircut_remind_days?: number | null
          id?: string
          no_shows?: number
          phone?: string | null
          phone_verified?: boolean
          points?: number
          role?: string
          suspended_at?: string | null
          suspended_by?: string | null
          suspended_reason?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          visits?: number
        }
        Relationships: [
          {
            foreignKeyName: "profiles_suspended_by_fkey"
            columns: ["suspended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subs: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          p256dh: string
          session_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          p256dh: string
          session_id?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          p256dh?: string
          session_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_tokens: {
        Row: {
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          platform?: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_hits: {
        Row: {
          at: string
          key: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          key: string
        }
        Update: {
          at?: string
          key?: string
        }
        Relationships: []
      }
      receipt_credit_payments: {
        Row: {
          amount: number
          at: string
          created_by: string | null
          id: string
          method: string
          receipt_id: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          at?: string
          created_by?: string | null
          id?: string
          method: string
          receipt_id: string
          shop_id: string
        }
        Update: {
          amount?: number
          at?: string
          created_by?: string | null
          id?: string
          method?: string
          receipt_id?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "receipt_credit_payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipt_credit_payments_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipt_credit_payments_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      receipts: {
        Row: {
          account_id: string | null
          barber: string
          created_at: string
          created_by: string | null
          credit_paid: number
          credit_paid_at: string | null
          credit_paid_by: string | null
          credit_paid_method: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          discount: number
          id: string
          idem_key: string | null
          items: NonNullable<Json>
          kind: string
          no: number
          note: string
          pay_label: string
          pay_method: string
          payments: Json | null
          promo: string | null
          replaces: string | null
          return_of: string | null
          shop_id: string
          source: string
          source_kind: string | null
          ticket_id: string | null
          tip: number
          total: number
          void_reason: string
          voided_at: string | null
          voided_by: string | null
          pos_may_change: undefined | null
        }
        ComputedFields: "pos_may_change"
        Insert: {
          account_id?: string | null
          barber?: string
          created_at?: string
          created_by?: string | null
          credit_paid?: number
          credit_paid_at?: string | null
          credit_paid_by?: string | null
          credit_paid_method?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          discount?: number
          id?: string
          idem_key?: string | null
          items: NonNullable<Json>
          kind?: string
          no: number
          note?: string
          pay_label?: string
          pay_method?: string
          payments?: Json | null
          promo?: string | null
          replaces?: string | null
          return_of?: string | null
          shop_id: string
          source: string
          source_kind?: string | null
          ticket_id?: string | null
          tip?: number
          total: number
          void_reason?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          account_id?: string | null
          barber?: string
          created_at?: string
          created_by?: string | null
          credit_paid?: number
          credit_paid_at?: string | null
          credit_paid_by?: string | null
          credit_paid_method?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          discount?: number
          id?: string
          idem_key?: string | null
          items?: NonNullable<Json>
          kind?: string
          no?: number
          note?: string
          pay_label?: string
          pay_method?: string
          payments?: Json | null
          promo?: string | null
          replaces?: string | null
          return_of?: string | null
          shop_id?: string
          source?: string
          source_kind?: string | null
          ticket_id?: string | null
          tip?: number
          total?: number
          void_reason?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receipts_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "acc_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_credit_paid_by_fkey"
            columns: ["credit_paid_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "shop_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_replaces_fkey"
            columns: ["replaces"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_return_of_fkey"
            columns: ["return_of"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      recovery_emails: {
        Row: {
          email: string
          user_id: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          email: string
          user_id: string
          verified_at?: string
        }
        Update: {
          email?: string
          user_id?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recovery_emails_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_reward_reviews: {
        Row: {
          decision: string
          note: string
          reviewed_at: string
          reviewed_by: string | null
          reward_id: string
        }
        ComputedFields: never
        Insert: {
          decision: string
          note: string
          reviewed_at?: string
          reviewed_by?: string | null
          reward_id: string
        }
        Update: {
          decision?: string
          note?: string
          reviewed_at?: string
          reviewed_by?: string | null
          reward_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_reward_reviews_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_reward_reviews_reward_id_fkey"
            columns: ["reward_id"]
            isOneToOne: true
            referencedRelation: "shop_rewards"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          counted_at: string | null
          created_at: string
          customer_id: string
          legacy: boolean
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          counted_at?: string | null
          created_at?: string
          customer_id: string
          legacy?: boolean
          shop_id: string
        }
        Update: {
          counted_at?: string | null
          created_at?: string
          customer_id?: string
          legacy?: boolean
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      review_suggestions: {
        Row: {
          pos: number
          stars: number
          text_ar: string
          text_en: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          pos: number
          stars: number
          text_ar: string
          text_en: string
          updated_at?: string
        }
        Update: {
          pos?: number
          stars?: number
          text_ar?: string
          text_en?: string
          updated_at?: string
        }
        Relationships: []
      }
      reviews: {
        Row: {
          chair_id: string | null
          comment: string
          created_at: string
          customer_id: string
          edited_at: string | null
          hidden: boolean
          hidden_reason: string | null
          replied_at: string | null
          reply: string | null
          safety_id: string
          shop_id: string
          stars: number
          tags: string[]
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          chair_id?: string | null
          comment?: string
          created_at?: string
          customer_id: string
          edited_at?: string | null
          hidden?: boolean
          hidden_reason?: string | null
          replied_at?: string | null
          reply?: string | null
          safety_id?: string
          shop_id: string
          stars: number
          tags?: string[]
          ticket_id: string
        }
        Update: {
          chair_id?: string | null
          comment?: string
          created_at?: string
          customer_id?: string
          edited_at?: string | null
          hidden?: boolean
          hidden_reason?: string | null
          replied_at?: string | null
          reply?: string | null
          safety_id?: string
          shop_id?: string
          stars?: number
          tags?: string[]
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: true
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      safety_blocks: {
        Row: {
          blocked: string
          blocker: string
        }
        ComputedFields: never
        Insert: {
          blocked: string
          blocker: string
        }
        Update: {
          blocked?: string
          blocker?: string
        }
        Relationships: [
          {
            foreignKeyName: "safety_blocks_blocked_fkey"
            columns: ["blocked"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "safety_blocks_blocker_fkey"
            columns: ["blocker"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      safety_hidden: {
        Row: {
          content_id: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          content_id: string
          kind: string
        }
        Update: {
          content_id?: string
          kind?: string
        }
        Relationships: []
      }
      safety_reports: {
        Row: {
          content_id: string
          created_at: string
          id: number
          kind: string
          reporter: string | null
          resolved_at: string | null
        }
        ComputedFields: never
        Insert: {
          content_id: string
          created_at?: string
          id?: never
          kind: string
          reporter?: string | null
          resolved_at?: string | null
        }
        Update: {
          content_id?: string
          created_at?: string
          id?: never
          kind?: string
          reporter?: string | null
          resolved_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "safety_reports_reporter_fkey"
            columns: ["reporter"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_catalog: {
        Row: {
          base_price: number
          chair_id: string | null
          duration_min: number
          key: string
          name: string
          shop_id: string | null
          sort: number
        }
        ComputedFields: never
        Insert: {
          base_price: number
          chair_id?: string | null
          duration_min: number
          key: string
          name: string
          shop_id?: string | null
          sort?: number
        }
        Update: {
          base_price?: number
          chair_id?: string | null
          duration_min?: number
          key?: string
          name?: string
          shop_id?: string | null
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "service_catalog_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_catalog_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_booking_daily_counters: {
        Row: {
          day: string
          last_no: number
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          last_no: number
          shop_id: string
        }
        Update: {
          day?: string
          last_no?: number
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_booking_daily_counters_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_breaks: {
        Row: {
          dow: number
          ends: string
          id: string
          label: string
          shop_id: string
          starts: string
        }
        ComputedFields: never
        Insert: {
          dow: number
          ends: string
          id?: string
          label?: string
          shop_id: string
          starts: string
        }
        Update: {
          dow?: number
          ends?: string
          id?: string
          label?: string
          shop_id?: string
          starts?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_breaks_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_broadcasts: {
        Row: {
          body: string
          created_at: string
          id: string
          recipients: number
          sent_by: string | null
          shop_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          recipients?: number
          sent_by?: string | null
          shop_id: string
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          recipients?: number
          sent_by?: string | null
          shop_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_broadcasts_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_broadcasts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_bundles: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          price: number
          services: string[]
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          price: number
          services: string[]
          shop_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          price?: number
          services?: string[]
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_bundles_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_crm: {
        Row: {
          lost_reason: string | null
          next_follow_up: string | null
          owner_staff: string | null
          priority: string
          shop_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          lost_reason?: string | null
          next_follow_up?: string | null
          owner_staff?: string | null
          priority?: string
          shop_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          lost_reason?: string | null
          next_follow_up?: string | null
          owner_staff?: string | null
          priority?: string
          shop_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_crm_owner_staff_fkey"
            columns: ["owner_staff"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_crm_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_crm_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_crm_notes: {
        Row: {
          author: string | null
          body: string
          created_at: string
          id: string
          kind: string
          outcome: string | null
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          body: string
          created_at?: string
          id?: string
          kind: string
          outcome?: string | null
          shop_id: string
        }
        Update: {
          author?: string | null
          body?: string
          created_at?: string
          id?: string
          kind?: string
          outcome?: string | null
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_crm_notes_author_fkey"
            columns: ["author"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_crm_notes_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_custom_roles: {
        Row: {
          created_at: string
          id: string
          name: string
          perms: string[]
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          perms: string[]
          shop_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          perms?: string[]
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_custom_roles_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_customer_blocks: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          shop_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_customer_blocks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_customer_blocks_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_customer_blocks_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_customers: {
        Row: {
          created_at: string
          id: string
          name: string
          notes: string
          phone: string | null
          shop_id: string
          tags: string[]
          customer_card: Json | null
        }
        ComputedFields: "customer_card"
        Insert: {
          created_at?: string
          id?: string
          name?: string
          notes?: string
          phone?: string | null
          shop_id: string
          tags?: string[]
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          notes?: string
          phone?: string | null
          shop_id?: string
          tags?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "shop_customers_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_drafts: {
        Row: {
          area: string
          cancelled_at: string | null
          cancelled_by: string | null
          city_id: number
          claimed_at: string | null
          claimed_by: string | null
          claimed_shop_id: string | null
          consent_at: string | null
          consent_via: string | null
          created_at: string
          created_by: string
          declined_at: string | null
          id: string
          invite_count: number
          invite_expires_at: string | null
          invite_hash: string | null
          invite_opened_at: string | null
          invited_at: string | null
          lat: number
          lng: number
          note: string
          owner_name: string
          owner_phone: string
          plan: string | null
          setup: Json
          setup_skipped: string[]
          shop_name: string
        }
        Insert: {
          area: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          city_id: number
          claimed_at?: string | null
          claimed_by?: string | null
          claimed_shop_id?: string | null
          consent_at?: string | null
          consent_via?: string | null
          created_at?: string
          created_by: string
          declined_at?: string | null
          id?: string
          invite_count?: number
          invite_expires_at?: string | null
          invite_hash?: string | null
          invite_opened_at?: string | null
          invited_at?: string | null
          lat: number
          lng: number
          note?: string
          owner_name: string
          owner_phone: string
          plan?: string | null
          setup?: Json
          setup_skipped?: string[]
          shop_name: string
        }
        Update: {
          area?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          city_id?: number
          claimed_at?: string | null
          claimed_by?: string | null
          claimed_shop_id?: string | null
          consent_at?: string | null
          consent_via?: string | null
          created_at?: string
          created_by?: string
          declined_at?: string | null
          id?: string
          invite_count?: number
          invite_expires_at?: string | null
          invite_hash?: string | null
          invite_opened_at?: string | null
          invited_at?: string | null
          lat?: number
          lng?: number
          note?: string
          owner_name?: string
          owner_phone?: string
          plan?: string | null
          setup?: Json
          setup_skipped?: string[]
          shop_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_drafts_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_drafts_claimed_by_fkey"
            columns: ["claimed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_drafts_claimed_shop_id_fkey"
            columns: ["claimed_shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_drafts_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "eg_cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_drafts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_drafts_plan_fkey"
            columns: ["plan"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["key"]
          },
        ]
      }
      shop_expenses: {
        Row: {
          account_id: string | null
          amount: number
          attachment_url: string | null
          category: string
          created_at: string
          created_by: string | null
          day: string
          id: string
          note: string
          recurring_id: string | null
          review_pending: boolean
          shop_id: string
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          attachment_url?: string | null
          category: string
          created_at?: string
          created_by?: string | null
          day: string
          id?: string
          note?: string
          recurring_id?: string | null
          review_pending?: boolean
          shop_id: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          attachment_url?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          day?: string
          id?: string
          note?: string
          recurring_id?: string | null
          review_pending?: boolean
          shop_id?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_expenses_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "acc_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_expenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_expenses_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_expenses_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_home_prefs: {
        Row: {
          card_order: string[]
          hide: string[]
          module_hide: string[]
          module_order: string[]
          profile_id: string
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          card_order?: string[]
          hide?: string[]
          module_hide?: string[]
          module_order?: string[]
          profile_id: string
          shop_id: string
          updated_at?: string
        }
        Update: {
          card_order?: string[]
          hide?: string[]
          module_hide?: string[]
          module_order?: string[]
          profile_id?: string
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_home_prefs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_home_prefs_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_hours: {
        Row: {
          closed: boolean
          closes: string
          dow: number
          opens: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          closes?: string
          dow: number
          opens?: string
          shop_id: string
        }
        Update: {
          closed?: boolean
          closes?: string
          dow?: number
          opens?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_hours_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_items: {
        Row: {
          active: boolean
          avg_cost: number | null
          barcode: string | null
          catalog_request: string | null
          category: string
          cost: number | null
          created_at: string
          description: string
          id: string
          kind: string
          low_stock: number
          name: string
          pack_size: number
          photo_url: string | null
          price: number
          shop_id: string
          stock: number
          track_stock: boolean
          unit_name: string
          variant: string | null
          variant_group: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          avg_cost?: number | null
          barcode?: string | null
          catalog_request?: string | null
          category?: string
          cost?: number | null
          created_at?: string
          description?: string
          id?: string
          kind: string
          low_stock?: number
          name: string
          pack_size?: number
          photo_url?: string | null
          price: number
          shop_id: string
          stock?: number
          track_stock?: boolean
          unit_name?: string
          variant?: string | null
          variant_group?: string | null
        }
        Update: {
          active?: boolean
          avg_cost?: number | null
          barcode?: string | null
          catalog_request?: string | null
          category?: string
          cost?: number | null
          created_at?: string
          description?: string
          id?: string
          kind?: string
          low_stock?: number
          name?: string
          pack_size?: number
          photo_url?: string | null
          price?: number
          shop_id?: string
          stock?: number
          track_stock?: boolean
          unit_name?: string
          variant?: string | null
          variant_group?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_items_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_join_requests: {
        Row: {
          applicant_id: string
          created_at: string
          decided_at: string | null
          id: string
          shop_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          applicant_id: string
          created_at?: string
          decided_at?: string | null
          id?: string
          shop_id: string
          status?: string
        }
        Update: {
          applicant_id?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          shop_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_join_requests_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_join_requests_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_lead_notes: {
        Row: {
          author: string | null
          body: string
          created_at: string
          id: string
          kind: string
          lead_id: string
          outcome: string | null
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          body: string
          created_at?: string
          id?: string
          kind: string
          lead_id: string
          outcome?: string | null
        }
        Update: {
          author?: string | null
          body?: string
          created_at?: string
          id?: string
          kind?: string
          lead_id?: string
          outcome?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_lead_notes_author_fkey"
            columns: ["author"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_lead_notes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "shop_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_leads: {
        Row: {
          area: string
          created_at: string
          created_by: string | null
          id: string
          next_follow_up: string | null
          owner_name: string
          owner_staff: string | null
          phone: string
          shop_name: string
          source: string
        }
        ComputedFields: never
        Insert: {
          area?: string
          created_at?: string
          created_by?: string | null
          id?: string
          next_follow_up?: string | null
          owner_name?: string
          owner_staff?: string | null
          phone: string
          shop_name: string
          source: string
        }
        Update: {
          area?: string
          created_at?: string
          created_by?: string | null
          id?: string
          next_follow_up?: string | null
          owner_name?: string
          owner_staff?: string | null
          phone?: string
          shop_name?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_leads_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_leads_owner_staff_fkey"
            columns: ["owner_staff"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_location_log: {
        Row: {
          action: string
          actor: string | null
          at: string
          from_lat: number | null
          from_lng: number | null
          from_status: string | null
          id: number
          note: string | null
          shop_id: string
          to_lat: number | null
          to_lng: number | null
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          at?: string
          from_lat?: number | null
          from_lng?: number | null
          from_status?: string | null
          id?: never
          note?: string | null
          shop_id: string
          to_lat?: number | null
          to_lng?: number | null
          to_status?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          at?: string
          from_lat?: number | null
          from_lng?: number | null
          from_status?: string | null
          id?: never
          note?: string | null
          shop_id?: string
          to_lat?: number | null
          to_lng?: number | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_location_log_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_moderation_actions: {
        Row: {
          action: string
          actor: string
          created_at: string
          id: string
          reason: string | null
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor: string
          created_at?: string
          id?: string
          reason?: string | null
          shop_id: string
        }
        Update: {
          action?: string
          actor?: string
          created_at?: string
          id?: string
          reason?: string | null
          shop_id?: string
        }
        Relationships: []
      }
      shop_pay_settings: {
        Row: {
          card_pos: boolean
          gateway_ready: boolean
          instapay: string | null
          shop_id: string
          updated_at: string
          vodafone: string | null
        }
        ComputedFields: never
        Insert: {
          card_pos?: boolean
          gateway_ready?: boolean
          instapay?: string | null
          shop_id: string
          updated_at?: string
          vodafone?: string | null
        }
        Update: {
          card_pos?: boolean
          gateway_ready?: boolean
          instapay?: string | null
          shop_id?: string
          updated_at?: string
          vodafone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_pay_settings_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_plan_admin_changes: {
        Row: {
          actor: string
          created_at: string
          days: number | null
          from_plan: string | null
          id: string
          kind: string
          max_chairs: number | null
          max_staff: number | null
          months: number | null
          monthly_tickets: number | null
          pct: number | null
          reason: string
          shop_id: string
          to_plan: string | null
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          days?: number | null
          from_plan?: string | null
          id?: string
          kind: string
          max_chairs?: number | null
          max_staff?: number | null
          months?: number | null
          monthly_tickets?: number | null
          pct?: number | null
          reason: string
          shop_id: string
          to_plan?: string | null
        }
        Update: {
          actor?: string
          created_at?: string
          days?: number | null
          from_plan?: string | null
          id?: string
          kind?: string
          max_chairs?: number | null
          max_staff?: number | null
          months?: number | null
          monthly_tickets?: number | null
          pct?: number | null
          reason?: string
          shop_id?: string
          to_plan?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_plan_admin_changes_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_plan_overrides: {
        Row: {
          max_chairs: number | null
          max_staff: number | null
          monthly_tickets: number | null
          reason: string
          set_by: string
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          max_chairs?: number | null
          max_staff?: number | null
          monthly_tickets?: number | null
          reason: string
          set_by: string
          shop_id: string
          updated_at?: string
        }
        Update: {
          max_chairs?: number | null
          max_staff?: number | null
          monthly_tickets?: number | null
          reason?: string
          set_by?: string
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_plan_overrides_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_promos: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          kind: string
          max_uses: number | null
          shop_id: string
          used: number
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          kind: string
          max_uses?: number | null
          shop_id: string
          used?: number
          value: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          kind?: string
          max_uses?: number | null
          shop_id?: string
          used?: number
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "shop_promos_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_promos_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_rewards: {
        Row: {
          applied_at: string | null
          created_at: string
          id: string
          kind: string
          months: number
          note: string
          ref: string
          shop_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          created_at?: string
          id?: string
          kind: string
          months: number
          note?: string
          ref: string
          shop_id: string
          status: string
        }
        Update: {
          applied_at?: string | null
          created_at?: string
          id?: string
          kind?: string
          months?: number
          note?: string
          ref?: string
          shop_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_rewards_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_service_categories: {
        Row: {
          category: string
          key: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          key: string
          shop_id: string
        }
        Update: {
          category?: string
          key?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_service_categories_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "service_catalog"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "shop_service_categories_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_service_costs: {
        Row: {
          cost: number
          key: string
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost: number
          key: string
          shop_id: string
          updated_at?: string
        }
        Update: {
          cost?: number
          key?: string
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_service_costs_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "service_catalog"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "shop_service_costs_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_service_options: {
        Row: {
          active: boolean
          created_at: string
          id: string
          key: string
          name: string
          price: number
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          key: string
          name: string
          price: number
          shop_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          key?: string
          name?: string
          price?: number
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_service_options_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "service_catalog"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "shop_service_options_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_services: {
        Row: {
          active: boolean
          description: string
          display_name: string | null
          duration_min: number | null
          key: string
          photo_url: string | null
          price: number
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          description?: string
          display_name?: string | null
          duration_min?: number | null
          key: string
          photo_url?: string | null
          price: number
          shop_id: string
        }
        Update: {
          active?: boolean
          description?: string
          display_name?: string | null
          duration_min?: number | null
          key?: string
          photo_url?: string | null
          price?: number
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_services_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "service_catalog"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "shop_services_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_special_days: {
        Row: {
          closed: boolean
          closes: string | null
          day: string
          label: string
          opens: string | null
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          closes?: string | null
          day: string
          label?: string
          opens?: string | null
          shop_id: string
        }
        Update: {
          closed?: boolean
          closes?: string | null
          day?: string
          label?: string
          opens?: string | null
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_special_days_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_support_sessions: {
        Row: {
          actor: string
          ended_at: string | null
          ended_by: string | null
          expires_at: string
          id: string
          minutes: number
          reason: string
          shop_id: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          ended_at?: string | null
          ended_by?: string | null
          expires_at: string
          id?: string
          minutes?: number
          reason: string
          shop_id: string
          started_at?: string
        }
        Update: {
          actor?: string
          ended_at?: string | null
          ended_by?: string | null
          expires_at?: string
          id?: string
          minutes?: number
          reason?: string
          shop_id?: string
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_support_sessions_actor_fkey"
            columns: ["actor"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_support_sessions_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_usage: {
        Row: {
          month: string
          shop_id: string
          tickets: number
        }
        ComputedFields: never
        Insert: {
          month: string
          shop_id: string
          tickets?: number
        }
        Update: {
          month?: string
          shop_id?: string
          tickets?: number
        }
        Relationships: [
          {
            foreignKeyName: "shop_usage_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_worker_prices: {
        Row: {
          chair_id: string
          key: string
          price: number
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chair_id: string
          key: string
          price: number
          shop_id: string
          updated_at?: string
        }
        Update: {
          chair_id?: string
          key?: string
          price?: number
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_worker_prices_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_worker_prices_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "service_catalog"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "shop_worker_prices_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shops: {
        Row: {
          admin_hidden: boolean
          admin_suspended: boolean
          approval_at: string | null
          approval_blocked: boolean
          approval_note: string | null
          approval_reason: string | null
          approval_status: string | null
          approval_trial_started: boolean
          area: string
          auto_accept: boolean
          auto_advance: boolean
          auto_close: boolean
          badge: boolean
          book_ahead_days: number
          book_lead_min: number
          bookings_paused_until: string | null
          branch_paid_until: string | null
          branch_status: string
          city_id: number | null
          contact_phone: string | null
          created_at: string
          deleted_at: string | null
          desk_hide: string[]
          desk_view_default: string
          everywhere: boolean
          explicit_services: boolean
          featured_from: string | null
          featured_order: number
          featured_until: string | null
          free_chairs: number
          google_place_id: string | null
          governorate: string | null
          grace_minutes: number
          home_price: number | null
          home_radius_km: number
          home_service: boolean
          hours: string
          hours_open_seen: boolean | null
          id: string
          invite_code: string
          is_open: boolean
          is_verified: boolean
          lat: number
          lng: number
          location_accuracy_m: number | null
          location_asked_at: string | null
          location_checked_at: string | null
          location_note: string | null
          location_source: string | null
          location_status: string
          location_updated_at: string | null
          logo_url: string | null
          loyalty_every: number
          loyalty_reward: string
          loyalty_value: number
          loyalty10: boolean
          main_shop_id: string | null
          max_wait_min: number | null
          name: string
          next_receipt_no: number
          next_ticket_no: number
          offer: string | null
          owner_id: string
          photos: string[]
          price_multiplier: number
          queue_len: number
          rating_avg: number
          rating_count: number
          receipt_note: string
          ref_code: string | null
          referral_invitee_months: number | null
          referral_rewarded_at: string | null
          referred_by: string | null
          setup_dismissed: boolean
          share_contact_after_booking: boolean
          shop_code: number
          slug: string
          shop_approval_issue: string | null
        }
        ComputedFields: "shop_approval_issue"
        Insert: {
          admin_hidden?: boolean
          admin_suspended?: boolean
          approval_at?: string | null
          approval_blocked?: boolean
          approval_note?: string | null
          approval_reason?: string | null
          approval_status?: string | null
          approval_trial_started?: boolean
          area?: string
          auto_accept?: boolean
          auto_advance?: boolean
          auto_close?: boolean
          badge?: boolean
          book_ahead_days?: number
          book_lead_min?: number
          bookings_paused_until?: string | null
          branch_paid_until?: string | null
          branch_status?: string
          city_id?: number | null
          contact_phone?: string | null
          created_at?: string
          deleted_at?: string | null
          desk_hide?: string[]
          desk_view_default?: string
          everywhere?: boolean
          explicit_services?: boolean
          featured_from?: string | null
          featured_order?: number
          featured_until?: string | null
          free_chairs?: number
          google_place_id?: string | null
          governorate?: string | null
          grace_minutes?: number
          home_price?: number | null
          home_radius_km?: number
          home_service?: boolean
          hours?: string
          hours_open_seen?: boolean | null
          id?: string
          invite_code: string
          is_open?: boolean
          is_verified?: boolean
          lat: number
          lng: number
          location_accuracy_m?: number | null
          location_asked_at?: string | null
          location_checked_at?: string | null
          location_note?: string | null
          location_source?: string | null
          location_status?: string
          location_updated_at?: string | null
          logo_url?: string | null
          loyalty_every?: number
          loyalty_reward?: string
          loyalty_value?: number
          loyalty10?: boolean
          main_shop_id?: string | null
          max_wait_min?: number | null
          name: string
          next_receipt_no?: number
          next_ticket_no?: number
          offer?: string | null
          owner_id: string
          photos?: string[]
          price_multiplier?: number
          queue_len?: number
          rating_avg?: number
          rating_count?: number
          receipt_note?: string
          ref_code?: string | null
          referral_invitee_months?: number | null
          referral_rewarded_at?: string | null
          referred_by?: string | null
          setup_dismissed?: boolean
          share_contact_after_booking?: boolean
          shop_code: number
          slug: string
        }
        Update: {
          admin_hidden?: boolean
          admin_suspended?: boolean
          approval_at?: string | null
          approval_blocked?: boolean
          approval_note?: string | null
          approval_reason?: string | null
          approval_status?: string | null
          approval_trial_started?: boolean
          area?: string
          auto_accept?: boolean
          auto_advance?: boolean
          auto_close?: boolean
          badge?: boolean
          book_ahead_days?: number
          book_lead_min?: number
          bookings_paused_until?: string | null
          branch_paid_until?: string | null
          branch_status?: string
          city_id?: number | null
          contact_phone?: string | null
          created_at?: string
          deleted_at?: string | null
          desk_hide?: string[]
          desk_view_default?: string
          everywhere?: boolean
          explicit_services?: boolean
          featured_from?: string | null
          featured_order?: number
          featured_until?: string | null
          free_chairs?: number
          google_place_id?: string | null
          governorate?: string | null
          grace_minutes?: number
          home_price?: number | null
          home_radius_km?: number
          home_service?: boolean
          hours?: string
          hours_open_seen?: boolean | null
          id?: string
          invite_code?: string
          is_open?: boolean
          is_verified?: boolean
          lat?: number
          lng?: number
          location_accuracy_m?: number | null
          location_asked_at?: string | null
          location_checked_at?: string | null
          location_note?: string | null
          location_source?: string | null
          location_status?: string
          location_updated_at?: string | null
          logo_url?: string | null
          loyalty_every?: number
          loyalty_reward?: string
          loyalty_value?: number
          loyalty10?: boolean
          main_shop_id?: string | null
          max_wait_min?: number | null
          name?: string
          next_receipt_no?: number
          next_ticket_no?: number
          offer?: string | null
          owner_id?: string
          photos?: string[]
          price_multiplier?: number
          queue_len?: number
          rating_avg?: number
          rating_count?: number
          receipt_note?: string
          ref_code?: string | null
          referral_invitee_months?: number | null
          referral_rewarded_at?: string | null
          referred_by?: string | null
          setup_dismissed?: boolean
          share_contact_after_booking?: boolean
          shop_code?: number
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "shops_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "eg_cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shops_governorate_fkey"
            columns: ["governorate"]
            isOneToOne: false
            referencedRelation: "eg_governorates"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "shops_main_shop_id_fkey"
            columns: ["main_shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shops_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shops_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_advance_requests: {
        Row: {
          amount: number
          chair_id: string
          created_at: string
          decide_note: string
          decided_at: string | null
          decided_by: string | null
          id: string
          move_id: string | null
          note: string
          shop_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          chair_id: string
          created_at?: string
          decide_note?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          move_id?: string | null
          note?: string
          shop_id: string
          status?: string
        }
        Update: {
          amount?: number
          chair_id?: string
          created_at?: string
          decide_note?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          move_id?: string | null
          note?: string
          shop_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_advance_requests_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_advance_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_advance_requests_move_id_fkey"
            columns: ["move_id"]
            isOneToOne: false
            referencedRelation: "acc_staff_moves"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_advance_requests_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_leaves: {
        Row: {
          chair_id: string
          created_at: string
          decide_note: string
          decided_at: string | null
          decided_by: string | null
          from_day: string
          id: string
          kind: string
          note: string
          requested_by: string | null
          shop_id: string
          status: string
          to_day: string
        }
        ComputedFields: never
        Insert: {
          chair_id: string
          created_at?: string
          decide_note?: string
          decided_at?: string | null
          decided_by?: string | null
          from_day: string
          id?: string
          kind: string
          note?: string
          requested_by?: string | null
          shop_id: string
          status?: string
          to_day: string
        }
        Update: {
          chair_id?: string
          created_at?: string
          decide_note?: string
          decided_at?: string | null
          decided_by?: string | null
          from_day?: string
          id?: string
          kind?: string
          note?: string
          requested_by?: string | null
          shop_id?: string
          status?: string
          to_day?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_leaves_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leaves_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leaves_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leaves_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_payslips: {
        Row: {
          approved_at: string
          approved_by: string | null
          chair_id: string
          due: number
          final: boolean
          id: string
          month: string
          paid_at: string | null
          paid_by: string | null
          paid_move: string | null
          shop_id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approved_by?: string | null
          chair_id: string
          due: number
          final?: boolean
          id?: string
          month: string
          paid_at?: string | null
          paid_by?: string | null
          paid_move?: string | null
          shop_id: string
          snapshot: NonNullable<Json>
        }
        Update: {
          approved_at?: string
          approved_by?: string | null
          chair_id?: string
          due?: number
          final?: boolean
          id?: string
          month?: string
          paid_at?: string | null
          paid_by?: string | null
          paid_move?: string | null
          shop_id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "staff_payslips_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_payslips_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_payslips_paid_by_fkey"
            columns: ["paid_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_payslips_paid_move_fkey"
            columns: ["paid_move"]
            isOneToOne: false
            referencedRelation: "acc_staff_moves"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_payslips_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_schedules: {
        Row: {
          chair_id: string
          dow: number
          ends: string
          shop_id: string
          starts: string
        }
        ComputedFields: never
        Insert: {
          chair_id: string
          dow: number
          ends: string
          shop_id: string
          starts: string
        }
        Update: {
          chair_id?: string
          dow?: number
          ends?: string
          shop_id?: string
          starts?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_schedules_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_schedules_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_count_lines: {
        Row: {
          applied: number | null
          count_id: string
          counted: number | null
          counted_at: string | null
          counted_by: string | null
          expected: number
          item_id: string
        }
        ComputedFields: never
        Insert: {
          applied?: number | null
          count_id: string
          counted?: number | null
          counted_at?: string | null
          counted_by?: string | null
          expected: number
          item_id: string
        }
        Update: {
          applied?: number | null
          count_id?: string
          counted?: number | null
          counted_at?: string | null
          counted_by?: string | null
          expected?: number
          item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_lines_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_counted_by_fkey"
            columns: ["counted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string
          shop_id: string
          status: string
          submitted_at: string | null
          submitted_by: string | null
          stock_count_json: Json | null
        }
        ComputedFields: "stock_count_json"
        Insert: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string
          shop_id: string
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string
          shop_id?: string
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_counts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_counts_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_counts_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_counts_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_expiry: {
        Row: {
          created_at: string
          created_by: string | null
          expires_on: string
          id: string
          item_id: string
          purchase_id: string | null
          qty: number
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_on: string
          id?: string
          item_id: string
          purchase_id?: string | null
          qty: number
          shop_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_on?: string
          id?: string
          item_id?: string
          purchase_id?: string | null
          qty?: number
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_expiry_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_expiry_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_expiry_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "acc_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_expiry_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_moves: {
        Row: {
          created_at: string
          created_by: string | null
          delta: number
          entry_request: string | null
          id: string
          item_id: string
          note: string
          reason: string
          receipt_id: string | null
          shop_id: string
          stock_after: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delta: number
          entry_request?: string | null
          id?: string
          item_id: string
          note?: string
          reason: string
          receipt_id?: string | null
          shop_id: string
          stock_after: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delta?: number
          entry_request?: string | null
          id?: string
          item_id?: string
          note?: string
          reason?: string
          receipt_id?: string | null
          shop_id?: string
          stock_after?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_moves_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_moves_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_moves_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_moves_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_payment_emails: {
        Row: {
          attempts: number
          created_at: string
          event: string
          id: string
          invoice_id: string
          refund_id: string | null
          retry_at: string
          sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          event: string
          id?: string
          invoice_id: string
          refund_id?: string | null
          retry_at?: string
          sent_at?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          event?: string
          id?: string
          invoice_id?: string
          refund_id?: string | null
          retry_at?: string
          sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_payment_emails_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_payment_emails_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "plan_refunds"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_reminders: {
        Row: {
          days: number
          ends_at: string
          sent_at: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          days: number
          ends_at: string
          sent_at?: string
          shop_id: string
        }
        Update: {
          days?: number
          ends_at?: string
          sent_at?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_reminders_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_transfer_receipts: {
        Row: {
          erased_at: string | null
          image: string | null
          invoice_id: string
          mime: string
          sha256: string | null
        }
        ComputedFields: never
        Insert: {
          erased_at?: string | null
          image?: string | null
          invoice_id: string
          mime: string
          sha256?: string | null
        }
        Update: {
          erased_at?: string | null
          image?: string | null
          invoice_id?: string
          mime?: string
          sha256?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_transfer_receipts_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: true
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          auto_renew: boolean
          cycle: string
          deal_months_left: number
          deal_pct: number | null
          next_plan_invoice: string | null
          period_end: string | null
          plan: string
          renew_approved_at: string | null
          shop_id: string
          status: string
          temp_invoice: string | null
          temp_until: string | null
          temp_used_at: string | null
          trial_ends_at: string | null
          trial_offer_ends_at: string | null
          trial_started_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_renew?: boolean
          cycle?: string
          deal_months_left?: number
          deal_pct?: number | null
          next_plan_invoice?: string | null
          period_end?: string | null
          plan: string
          renew_approved_at?: string | null
          shop_id: string
          status: string
          temp_invoice?: string | null
          temp_until?: string | null
          temp_used_at?: string | null
          trial_ends_at?: string | null
          trial_offer_ends_at?: string | null
          trial_started_at?: string | null
          updated_at?: string
        }
        Update: {
          auto_renew?: boolean
          cycle?: string
          deal_months_left?: number
          deal_pct?: number | null
          next_plan_invoice?: string | null
          period_end?: string | null
          plan?: string
          renew_approved_at?: string | null
          shop_id?: string
          status?: string
          temp_invoice?: string | null
          temp_until?: string | null
          temp_used_at?: string | null
          trial_ends_at?: string | null
          trial_offer_ends_at?: string | null
          trial_started_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_next_plan_invoice_fkey"
            columns: ["next_plan_invoice"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_fkey"
            columns: ["plan"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "subscriptions_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: true
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_temp_invoice_fkey"
            columns: ["temp_invoice"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_messages: {
        Row: {
          body: string
          created_at: string
          from_staff: boolean
          id: string
          request_key: string
          sender: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          from_staff: boolean
          id?: string
          request_key: string
          sender?: string | null
          ticket_id: string
        }
        Update: {
          body?: string
          created_at?: string
          from_staff?: boolean
          id?: string
          request_key?: string
          sender?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_sender_fkey"
            columns: ["sender"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_notes: {
        Row: {
          author: string | null
          body: string
          created_at: string
          id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          body: string
          created_at?: string
          id?: string
          ticket_id: string
        }
        Update: {
          author?: string | null
          body?: string
          created_at?: string
          id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_notes_author_fkey"
            columns: ["author"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_notes_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assignee: string | null
          category: string
          created_at: string
          first_response_at: string | null
          id: string
          priority: string
          rating: number | null
          request_key: string
          requester: string
          resolved_at: string | null
          stage: string
          status: string
          subject: string
          ticket_no: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignee?: string | null
          category?: string
          created_at?: string
          first_response_at?: string | null
          id?: string
          priority?: string
          rating?: number | null
          request_key: string
          requester: string
          resolved_at?: string | null
          stage?: string
          status?: string
          subject: string
          ticket_no?: number
          updated_at?: string
        }
        Update: {
          assignee?: string | null
          category?: string
          created_at?: string
          first_response_at?: string | null
          id?: string
          priority?: string
          rating?: number | null
          request_key?: string
          requester?: string
          resolved_at?: string | null
          stage?: string
          status?: string
          subject?: string
          ticket_no?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assignee_fkey"
            columns: ["assignee"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_requester_fkey"
            columns: ["requester"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          arrival: string | null
          arrival_at: string | null
          booking_day: string | null
          booking_no: number | null
          bumps: number
          called_at: string | null
          chair_id: string | null
          chat_closed_at: string | null
          checked_in: boolean
          checkout_managed: boolean
          confirmed_at: string | null
          created_at: string
          customer_id: string | null
          duration_min: number
          finished_at: string | null
          grace_used: boolean
          group_id: string | null
          group_index: number | null
          group_size: number | null
          id: string
          initial_wait_min: number
          late_at: string | null
          late_count: number
          late_minutes: number | null
          loyalty_reward: boolean
          name: string
          no: number | null
          notified_leave_at: string | null
          paid_total: number | null
          pay_confirmed: boolean
          pay_confirmed_at: string | null
          pay_confirmed_by: string | null
          pay_discount: number
          pay_method: string | null
          pay_received: number | null
          phone: string | null
          preferred_chair_id: string | null
          price: number
          proposed_at: string | null
          queue_pos: number | null
          rebook_nudged_at: string | null
          reject_reason: string | null
          reminded_at: string | null
          requested_at: string | null
          responded_at: string | null
          scheduled_at: string | null
          services: string[]
          shop_id: string
          source: string
          staff_late_at: string | null
          staff_late_count: number
          staff_late_minutes: number | null
          started_at: string | null
          status: string
          style: string | null
          style_note: string | null
          tip: number
          travel_min: number
          travel_mode: string
        }
        ComputedFields: never
        Insert: {
          arrival?: string | null
          arrival_at?: string | null
          booking_day?: string | null
          booking_no?: number | null
          bumps?: number
          called_at?: string | null
          chair_id?: string | null
          chat_closed_at?: string | null
          checked_in?: boolean
          checkout_managed?: boolean
          confirmed_at?: string | null
          created_at?: string
          customer_id?: string | null
          duration_min: number
          finished_at?: string | null
          grace_used?: boolean
          group_id?: string | null
          group_index?: number | null
          group_size?: number | null
          id?: string
          initial_wait_min?: number
          late_at?: string | null
          late_count?: number
          late_minutes?: number | null
          loyalty_reward?: boolean
          name?: string
          no?: number | null
          notified_leave_at?: string | null
          paid_total?: number | null
          pay_confirmed?: boolean
          pay_confirmed_at?: string | null
          pay_confirmed_by?: string | null
          pay_discount?: number
          pay_method?: string | null
          pay_received?: number | null
          phone?: string | null
          preferred_chair_id?: string | null
          price: number
          proposed_at?: string | null
          queue_pos?: number | null
          rebook_nudged_at?: string | null
          reject_reason?: string | null
          reminded_at?: string | null
          requested_at?: string | null
          responded_at?: string | null
          scheduled_at?: string | null
          services: string[]
          shop_id: string
          source: string
          staff_late_at?: string | null
          staff_late_count?: number
          staff_late_minutes?: number | null
          started_at?: string | null
          status?: string
          style?: string | null
          style_note?: string | null
          tip?: number
          travel_min?: number
          travel_mode?: string
        }
        Update: {
          arrival?: string | null
          arrival_at?: string | null
          booking_day?: string | null
          booking_no?: number | null
          bumps?: number
          called_at?: string | null
          chair_id?: string | null
          chat_closed_at?: string | null
          checked_in?: boolean
          checkout_managed?: boolean
          confirmed_at?: string | null
          created_at?: string
          customer_id?: string | null
          duration_min?: number
          finished_at?: string | null
          grace_used?: boolean
          group_id?: string | null
          group_index?: number | null
          group_size?: number | null
          id?: string
          initial_wait_min?: number
          late_at?: string | null
          late_count?: number
          late_minutes?: number | null
          loyalty_reward?: boolean
          name?: string
          no?: number | null
          notified_leave_at?: string | null
          paid_total?: number | null
          pay_confirmed?: boolean
          pay_confirmed_at?: string | null
          pay_confirmed_by?: string | null
          pay_discount?: number
          pay_method?: string | null
          pay_received?: number | null
          phone?: string | null
          preferred_chair_id?: string | null
          price?: number
          proposed_at?: string | null
          queue_pos?: number | null
          rebook_nudged_at?: string | null
          reject_reason?: string | null
          reminded_at?: string | null
          requested_at?: string | null
          responded_at?: string | null
          scheduled_at?: string | null
          services?: string[]
          shop_id?: string
          source?: string
          staff_late_at?: string | null
          staff_late_count?: number
          staff_late_minutes?: number | null
          started_at?: string | null
          status?: string
          style?: string | null
          style_note?: string | null
          tip?: number
          travel_min?: number
          travel_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "tickets_chair_id_fkey"
            columns: ["chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_pay_confirmed_by_fkey"
            columns: ["pay_confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_preferred_chair_id_fkey"
            columns: ["preferred_chair_id"]
            isOneToOne: false
            referencedRelation: "chairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      user_settings: {
        Row: {
          prefs: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          prefs?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          prefs?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_checks: {
        Row: {
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          ip: string | null
          phone: string
          purpose: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          ip?: string | null
          phone: string
          purpose: string
          verified_at?: string | null
        }
        Update: {
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          ip?: string | null
          phone?: string
          purpose?: string
          verified_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acc_account_for: {
        Args: { p_pay: string; p_shop: string }
        Returns: string
      }
      acc_account_save: {
        Args: {
          p_active?: boolean
          p_id: string
          p_kind?: string
          p_name: string
          p_opening?: number
          p_shop: string
        }
        Returns: string
      }
      acc_balance: {
        Args: { p_account: string; p_until?: string }
        Returns: number
      }
      acc_cash_moves: {
        Args: { p_shop: string; p_since: string; p_until?: string }
        Returns: number
      }
      acc_category_save: {
        Args: {
          p_active?: boolean
          p_key: string
          p_name: string
          p_shop: string
        }
        Returns: string
      }
      acc_close_period: {
        Args: { p_note?: string; p_shop: string; p_until: string }
        Returns: Json
      }
      acc_closed_until: { Args: { p_shop: string }; Returns: string }
      acc_consolidated: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      acc_day_report: {
        Args: { p_day?: string; p_shop: string }
        Returns: Json
      }
      acc_ensure: { Args: { p_shop: string }; Returns: undefined }
      acc_expense_add: {
        Args: {
          p_account?: string
          p_amount: number
          p_category: string
          p_day?: string
          p_note?: string
          p_shop: string
        }
        Returns: string
      }
      acc_expense_attach: {
        Args: { p_expense: string; p_url: string }
        Returns: undefined
      }
      acc_expense_review: {
        Args: { p_amount?: number; p_expense: string }
        Returns: undefined
      }
      acc_ledger_list: {
        Args: {
          p_account?: string
          p_from: string
          p_shop: string
          p_to: string
        }
        Returns: Json
      }
      acc_overview: { Args: { p_shop: string }; Returns: Json }
      acc_payslip_approve: {
        Args: { p_chair: string; p_month: string }
        Returns: Json
      }
      acc_payslip_pay: {
        Args: { p_account?: string; p_slip: string }
        Returns: Json
      }
      acc_periods: { Args: { p_shop: string }; Returns: Json }
      acc_po_cancel: { Args: { p_po: string }; Returns: undefined }
      acc_po_create: {
        Args: {
          p_lines: Json
          p_note: string
          p_request: string
          p_supplier: string
        }
        Returns: string
      }
      acc_po_receive: {
        Args: {
          p_account: string
          p_lines: Json
          p_paid: number
          p_po: string
          p_request: string
          p_shipping: number
        }
        Returns: string
      }
      acc_purchase_add: {
        Args: {
          p_account?: string
          p_day?: string
          p_lines: Json
          p_note?: string
          p_paid?: number
          p_supplier: string
        }
        Returns: string
      }
      acc_purchase_attach: {
        Args: { p_purchase: string; p_url: string }
        Returns: undefined
      }
      acc_purchase_receive: {
        Args: {
          p_account: string
          p_day: string
          p_lines: Json
          p_note: string
          p_paid: number
          p_request: string
          p_shipping: number
          p_supplier: string
        }
        Returns: string
      }
      acc_purchase_return: {
        Args: {
          p_lines: Json
          p_note: string
          p_purchase: string
          p_request: string
        }
        Returns: string
      }
      acc_purchase_void: { Args: { p_purchase: string }; Returns: undefined }
      acc_receipt_set: {
        Args: {
          p_address: string
          p_footer: string
          p_header: string
          p_paper: string
          p_shop: string
        }
        Returns: Json
      }
      acc_recurring_save: {
        Args: {
          p_account?: string
          p_active?: boolean
          p_amount: number
          p_category: string
          p_day: number
          p_id: string
          p_note?: string
          p_shop: string
        }
        Returns: string
      }
      acc_reopen_period: {
        Args: { p_reason: string; p_shop: string }
        Returns: Json
      }
      acc_report: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      acc_run_recurring: { Args: { p_shop: string }; Returns: number }
      acc_set_credit_limit: {
        Args: { p_limit: number; p_shop: string }
        Returns: number
      }
      acc_set_discount_limit: {
        Args: { p_pct: number; p_shop: string }
        Returns: number
      }
      acc_settings_get: { Args: { p_shop: string }; Returns: Json }
      acc_settings_set: {
        Args: {
          p_decimals: number
          p_header: string
          p_hide_cards: string[]
          p_service: number
          p_shop: string
          p_tax: number
        }
        Returns: undefined
      }
      acc_shift_close: {
        Args: { p_counted: number; p_note?: string; p_shop: string }
        Returns: Json
      }
      acc_shift_open: {
        Args: { p_opening: number; p_shop: string }
        Returns: Json
      }
      acc_shift_reopen: {
        Args: { p_reason: string; p_shift: string }
        Returns: Json
      }
      acc_shift_report: { Args: { p_shift: string }; Returns: Json }
      acc_shifts_list: {
        Args: { p_limit?: number; p_shop: string }
        Returns: Json
      }
      acc_staff_advance_plan: {
        Args: {
          p_account?: string
          p_amount: number
          p_chair: string
          p_months: number
          p_note?: string
        }
        Returns: string
      }
      acc_staff_final_settlement: {
        Args: { p_account?: string; p_chair: string; p_note?: string }
        Returns: Json
      }
      acc_staff_lines: {
        Args: {
          m0: string
          m1: string
          p_after_discount: boolean
          p_chair: string
        }
        Returns: {
          amount: number
          k: string
          kind: string
          share: number
        }[]
      }
      acc_staff_list: {
        Args: { p_month?: string; p_shop: string }
        Returns: Json
      }
      acc_staff_move: {
        Args: {
          p_account?: string
          p_amount: number
          p_chair: string
          p_kind: string
          p_month?: string
          p_note?: string
        }
        Returns: string
      }
      acc_staff_move_void: { Args: { p_move: string }; Returns: undefined }
      acc_staff_pay_for: {
        Args: { p_chair: string; p_month: string }
        Returns: {
          after_discount: boolean
          chair_id: string
          created_at: string
          created_by: string | null
          cycle: string
          daily: number
          drink_pct: number
          from_month: string
          id: string
          pay_type: string
          per_service: number
          product_pct: number
          salary: number
          service_pct: number | null
          shop_id: string
          tiers: NonNullable<Json>
          weekly: number
        }
        SetofOptions: {
          from: "*"
          to: "acc_staff_pay"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      acc_staff_pay_set: {
        Args: { p_chair: string; p_from_month: string; p_pay: Json }
        Returns: Json
      }
      acc_staff_profile_set: {
        Args: {
          p_chair: string
          p_code: string
          p_hire: string
          p_job: string
          p_phone: string
          p_photo: string
          p_status: string
        }
        Returns: Json
      }
      acc_staff_profiles: { Args: { p_shop: string }; Returns: Json }
      acc_staff_set: {
        Args: { p_chair: string; p_rates?: Json; p_salary: number }
        Returns: undefined
      }
      acc_staff_statement: {
        Args: { p_chair: string; p_month?: string }
        Returns: Json
      }
      acc_staff_tips: {
        Args: { p_month: string; p_shop: string }
        Returns: Json
      }
      acc_supplier_due: { Args: { p_supplier: string }; Returns: number }
      acc_supplier_pay: {
        Args: {
          p_account?: string
          p_amount: number
          p_note?: string
          p_supplier: string
        }
        Returns: string
      }
      acc_supplier_save: {
        Args: {
          p_active?: boolean
          p_id: string
          p_name: string
          p_note?: string
          p_phone?: string
          p_shop: string
        }
        Returns: string
      }
      acc_supplier_statement: {
        Args: { p_from: string; p_supplier: string; p_to: string }
        Returns: Json
      }
      acc_suppliers_list: { Args: { p_shop: string }; Returns: Json }
      acc_transfer: {
        Args: {
          p_amount: number
          p_from: string
          p_note?: string
          p_shop: string
          p_to: string
        }
        Returns: string
      }
      acc_void: {
        Args: { p_reason?: string; p_row: string }
        Returns: undefined
      }
      accept_request: { Args: { p_request: string }; Returns: number[] }
      accept_terms: { Args: { p_version: string }; Returns: undefined }
      account_delete_due: { Args: { p_user: string }; Returns: Json }
      account_delete_now: { Args: { p_user: string }; Returns: Json }
      account_deletion_cancel: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      account_deletion_request: {
        Args: { p_submit?: boolean }
        Returns: string
      }
      account_deletion_start: {
        Args: { p_confirm: string; p_reason?: string }
        Returns: Json
      }
      account_deletion_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      account_deletions_due: { Args: { p_limit?: number }; Returns: string[] }
      account_email: { Args: { p_user: string }; Returns: string }
      activity_ping: { Args: Record<PropertyKey, never>; Returns: undefined }
      add_period: { Args: { p_cycle: string; p_from: string }; Returns: string }
      admin_account_detail: { Args: { p_user: string }; Returns: Json }
      admin_account_sign_out: { Args: { p_user: string }; Returns: number }
      admin_account_suspend: {
        Args: { p_reason?: string; p_suspend: boolean; p_user: string }
        Returns: Json
      }
      admin_accounts: { Args: { p_q?: string }; Returns: Json }
      admin_activity: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_add_listing: {
        Args: {
          p_address?: string
          p_consent?: boolean
          p_hours?: string
          p_lat: number
          p_lng: number
          p_name: string
          p_phone: string
          p_whatsapp?: string
        }
        Returns: string
      }
      admin_area_delete: { Args: { p_id: string }; Returns: undefined }
      admin_area_save: {
        Args: {
          p_active?: boolean
          p_id: string
          p_name: string
          p_name_en?: string
          p_sort?: number
        }
        Returns: string
      }
      admin_areas: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_ask_location_update: {
        Args: { p_shop: string }
        Returns: undefined
      }
      admin_assisted_stats: { Args: { p_days?: number }; Returns: Json }
      admin_audit_actors: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_audit_log: {
        Args: {
          p_action?: string
          p_actor?: string
          p_before?: number
          p_from?: string
          p_limit?: number
          p_table?: string
          p_target?: string
          p_to?: string
        }
        Returns: Json
      }
      admin_banner_save: {
        Args: {
          p_active?: boolean
          p_audience: string
          p_ends_at: string
          p_id: string
          p_link: string
          p_starts_at: string
          p_text_ar: string
          p_text_en: string
        }
        Returns: string
      }
      admin_banners: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_booking_cancel: {
        Args: { p_reason: string; p_ticket: string }
        Returns: number
      }
      admin_booking_comms: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_booking_comms_set: { Args: { p: Json }; Returns: Json }
      admin_booking_comms_stats: { Args: { p_days?: number }; Returns: Json }
      admin_booking_detail: { Args: { p_ticket: string }; Returns: Json }
      admin_booking_quality: {
        Args: {
          p_from: string
          p_governorate?: string
          p_plan?: string
          p_to: string
        }
        Returns: Json
      }
      admin_booking_reminder_retry: {
        Args: { p_id: number }
        Returns: undefined
      }
      admin_booking_reminders: {
        Args: { p_before?: number; p_status?: string }
        Returns: Json
      }
      admin_booking_report: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      admin_bookings: {
        Args: {
          p_before_at?: string
          p_before_id?: string
          p_from?: string
          p_late?: boolean
          p_reference?: string
          p_shop?: string
          p_source?: string
          p_status?: string
          p_to?: string
        }
        Returns: Json
      }
      admin_books: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_campaign_codes: {
        Args: { p_after?: string; p_campaign: string }
        Returns: Json
      }
      admin_campaign_create: {
        Args: {
          p_budget: number
          p_discount: number
          p_name: string
          p_until: string
        }
        Returns: string
      }
      admin_campaign_issue: {
        Args: { p_batch: string; p_campaign: string; p_quantity: number }
        Returns: string[]
      }
      admin_campaign_set_active: {
        Args: { p_active: boolean; p_campaign: string }
        Returns: undefined
      }
      admin_campaigns: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_config_history: { Args: { p_limit?: number }; Returns: Json }
      admin_config_rollback: { Args: { p_audit: number }; Returns: undefined }
      admin_confirm_payment: {
        Args: { p_invoice: string; p_ok: boolean; p_reason?: string }
        Returns: undefined
      }
      admin_coupon_save: {
        Args: {
          p_active?: boolean
          p_code: string
          p_cycles?: string[]
          p_expires_at: string
          p_kind: string
          p_new_only?: boolean
          p_note?: string
          p_plans?: string[]
          p_shops?: string[]
          p_starts_at?: string
          p_value: number
        }
        Returns: Json
      }
      admin_coupon_set_active: {
        Args: { p_active: boolean; p_code: string }
        Returns: undefined
      }
      admin_coupons: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_crm: {
        Args: {
          p_due?: boolean
          p_owner?: string
          p_q?: string
          p_stage?: string
        }
        Returns: Json
      }
      admin_crm_assign: { Args: { p_owner: string; p_shops: string[] }; Returns: number }
      admin_crm_note_add: {
        Args: {
          p_body: string
          p_kind: string
          p_outcome: string
          p_shop: string
        }
        Returns: string
      }
      admin_crm_notes: { Args: { p_shop: string }; Returns: Json }
      admin_crm_save: {
        Args: {
          p_next: string
          p_owner: string
          p_priority: string
          p_reason: string
          p_shop: string
        }
        Returns: undefined
      }
      admin_crm_staff: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_crm_templates: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_crm_templates_save: {
        Args: { p_templates: Json }
        Returns: undefined
      }
      admin_custom_roles: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_subscription_report: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_customer_areas: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_customers: { Args: { p_query: string }; Returns: Json }
      admin_delete_account: { Args: { p_user: string }; Returns: Json }
      admin_deletion_requests: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_do_not_contact: { Args: { p_lead: string; p_on: boolean; p_shop: string }; Returns: undefined }
      admin_end_temp: {
        Args: { p_reason: string; p_shop: string }
        Returns: undefined
      }
      admin_expense_add: {
        Args: {
          p_amount: number
          p_category: string
          p_day?: string
          p_note?: string
          p_request?: string
          p_supplier?: string
          p_treasury?: string
        }
        Returns: string
      }
      admin_expense_supplier_set: {
        Args: { p_expense: string; p_supplier: string }
        Returns: undefined
      }
      admin_install_counts: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_kpi_layout: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_kpi_layout_save: { Args: { p_layout: Json }; Returns: undefined }
      admin_live_now: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_lead_note_add: { Args: { p_body: string; p_kind: string; p_lead: string; p_next?: string; p_outcome: string }; Returns: string }
      admin_lead_notes: { Args: { p_lead: string }; Returns: Json }
      admin_leads: { Args: { p_due?: boolean; p_owner?: string; p_q?: string; p_stage?: string }; Returns: Json }
      admin_leads_assign: { Args: { p_leads: string[]; p_owner: string }; Returns: number }
      admin_leads_import: { Args: { p_owner?: string; p_rows: Json; p_save?: boolean; p_source: string }; Returns: Json }
      admin_otp_usage: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_period_close: {
        Args: { p_month: string; p_note?: string }
        Returns: undefined
      }
      admin_period_reopen: {
        Args: { p_month: string; p_reason: string }
        Returns: undefined
      }
      admin_period_status: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_supplier_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: undefined
      }
      admin_supplier_bill_add: {
        Args: { p_amount: number; p_category: string; p_due: string; p_note?: string; p_ref?: string; p_request: string; p_supplier: string }
        Returns: string
      }
      admin_supplier_bill_pay: {
        Args: { p_amount: number; p_id: string; p_request: string; p_treasury?: string }
        Returns: string
      }
      admin_supplier_bill_void: { Args: { p_id: string; p_reason: string }; Returns: undefined }
      admin_supplier_bills: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_supplier_save: {
        Args: {
          p_contact?: string
          p_id: string
          p_name: string
          p_request?: string
          p_terms?: string
        }
        Returns: string
      }
      admin_suppliers: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      admin_expense_receipt: { Args: { p_expense: string }; Returns: Json }
      admin_expense_receipt_set: {
        Args: { p_expense: string; p_image: string; p_mime: string }
        Returns: undefined
      }
      admin_expense_void: {
        Args: { p_id: string; p_reason: string }
        Returns: undefined
      }
      admin_faq_delete: { Args: { p_id: string }; Returns: undefined }
      admin_faq_list: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_faq_miss_handle: { Args: { p_id: string }; Returns: undefined }
      admin_faq_save: {
        Args: {
          p_a_ar: string
          p_a_en?: string
          p_active?: boolean
          p_audience: string
          p_id: string
          p_plans: string[]
          p_q_ar: string
          p_q_en?: string
          p_section: string
          p_sort?: number
        }
        Returns: Json
      }
      admin_flags: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_geo: {
        Args: { p_area?: string; p_plan?: string; p_state?: string }
        Returns: Json
      }
      admin_help_bot: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_help_bot_set: { Args: { p_enabled: boolean }; Returns: undefined }
      admin_launch_offer: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_ledger: {
        Args: { p_from: string; p_to: string; p_treasury?: string }
        Returns: Json
      }
      admin_ledger_revenue: {
        Args: {
          p_amount: number
          p_category: string
          p_day?: string
          p_memo: string
          p_request: string
          p_treasury: string
        }
        Returns: string
      }
      admin_ledger_reverse: {
        Args: { p_entry: string; p_reason: string }
        Returns: string
      }
      admin_ledger_transfer: {
        Args: {
          p_amount: number
          p_day?: string
          p_fee?: number
          p_from: string
          p_memo?: string
          p_request: string
          p_to: string
        }
        Returns: string
      }
      admin_listing: {
        Args: { p_claimed_shop?: string; p_hidden: boolean; p_listing: string }
        Returns: undefined
      }
      admin_listing_match_decide: {
        Args: { p_match: number; p_same: boolean }
        Returns: undefined
      }
      admin_listing_matches: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_listing_requests: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_listing_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_location_audit: {
        Args: { p_apply?: boolean; p_shop?: string }
        Returns: Json
      }
      admin_location_log: {
        Args: { p_limit?: number; p_shop?: string }
        Returns: Json
      }
      admin_location_notify: { Args: { p_shops: string[] }; Returns: number }
      admin_location_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_location_set: {
        Args: {
          p_action: string
          p_city?: number
          p_lat?: number
          p_lng?: number
          p_reason?: string
          p_shop: string
        }
        Returns: string
      }
      admin_manual_pay: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_marketing_offers: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_marketing_order_update: {
        Args: {
          p_admin_note?: string
          p_ends_on?: string
          p_order: string
          p_payment_status: string
          p_starts_on?: string
          p_status: string
        }
        Returns: Json
      }
      lead_audit: { Args: { p_action: string; p_after: Json; p_table: string; p_target: string }; Returns: undefined }
      lead_guard: { Args: { p_owner?: string }; Returns: undefined }
      lead_phone: { Args: { p: string }; Returns: string }
      promotion_panel: { Args: { p_shop?: string; p_payments?: boolean }; Returns: Json }
      promotion_review: { Args: { p_order: string; p_action: string; p_reason?: string }; Returns: undefined }
      promotion_receipt: { Args: { p_order: string }; Returns: Json }
      promotion_request: { Args: { p_shop: string; p_code: string; p_identity: string; p_creative?: string; p_social?: string }; Returns: string }
      promotion_transfer: { Args: { p_order: string; p_method: string; p_to: string; p_payer: string; p_mime: string; p_image: string }; Returns: undefined }
      promotion_slot: { Args: { p_lat?: number; p_lng?: number }; Returns: Json }
      admin_marketing_orders: { Args: { p_status?: string }; Returns: Json }
      admin_mfa_require: { Args: { p_on: boolean }; Returns: boolean }
      admin_mfa_required: { Args: Record<PropertyKey, never>; Returns: boolean }
      admin_no_show_decide: { Args: { p_accept: boolean; p_booking: string }; Returns: undefined }
      admin_no_show_objections: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_notice_cancel: { Args: { p_id: string }; Returns: undefined }
      admin_notice_schedule: {
        Args: {
          p_at: string
          p_audience: string
          p_id: string
          p_template: string
        }
        Returns: string
      }
      admin_notice_template_save: {
        Args: {
          p_body_ar: string
          p_body_en: string
          p_id: string
          p_name: string
          p_title_ar: string
          p_title_en: string
          p_url?: string
        }
        Returns: string
      }
      admin_ops_alerts: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_ops_alerts_save: { Args: { p_min: Json }; Returns: undefined }
      admin_ops_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_outside_payment_quote: { Args: { p_shop: string }; Returns: Json }
      admin_payment_history: { Args: { p_limit?: number }; Returns: Json }
      admin_payment_note: {
        Args: { p_invoice: string; p_note: string }
        Returns: undefined
      }
      admin_payment_resubmit: {
        Args: { p_invoice: string; p_reason: string }
        Returns: undefined
      }
      admin_payment_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_payments_search: {
        Args: {
          p_from?: string
          p_limit?: number
          p_q?: string
          p_status?: string
          p_to?: string
        }
        Returns: Json
      }
      admin_pending_payments: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_pending_shops: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_plan_changes: { Args: { p_limit?: number }; Returns: Json }
      admin_plans: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_platform_notices: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_purge_shop: {
        Args: { p_confirm?: string; p_shop: string }
        Returns: Json
      }
      admin_record_outside_payment: {
        Args: {
          p_cycle: string
          p_egp: number
          p_key: string
          p_method: string
          p_note: string
          p_ref: string
          p_shop: string
        }
        Returns: Json
      }
      admin_referral_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_referral_settings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_refund_payment: {
        Args: {
          p_egp: number
          p_invoice: string
          p_method: string
          p_reason: string
          p_ref: string
          p_stop?: boolean
        }
        Returns: Json
      }
      admin_review_hide: {
        Args: { p_hidden: boolean; p_reason?: string; p_ticket: string }
        Returns: undefined
      }
      admin_review_history: { Args: { p_ticket: string }; Returns: Json }
      admin_review_referral_reward: {
        Args: { p_decision: string; p_note: string; p_reward: string }
        Returns: undefined
      }
      admin_review_shop: {
        Args: { p_action: string; p_reason: string; p_shop: string }
        Returns: undefined
      }
      admin_reviews: { Args: { p_limit?: number }; Returns: Json }
      admin_reviews_search: {
        Args: {
          p_before?: string
          p_limit?: number
          p_q?: string
          p_stars?: number
          p_state?: string
        }
        Returns: Json
      }
      admin_reward_refuse: {
        Args: { p_id: string; p_note?: string }
        Returns: undefined
      }
      admin_safety_image: { Args: { p_report: number }; Returns: string }
      admin_safety_reports: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_safety_resolve: {
        Args: { p_hide: boolean; p_report: number }
        Returns: undefined
      }
      admin_save_custom_role: {
        Args: { p_id: string; p_name: string; p_perms: string[] }
        Returns: string
      }
      admin_shop_freeze_lift: { Args: { p_exempt?: boolean; p_reason: string; p_shop: string }; Returns: undefined }
      admin_shop_rule_exempt: { Args: { p_reason?: string; p_shop: string }; Returns: undefined }
      admin_alert_save: { Args: { p_assignee: string | null; p_closed: boolean; p_key: string; p_note: string }; Returns: undefined }
      admin_ai_usage: { Args: { p_from: string; p_to: string }; Returns: Json }
      ai_count: { Args: { p_engine?: string; p_result: string; p_role: string; p_tokens?: number }; Returns: undefined }
      admin_alerts: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_goals: { Args: { p_month?: string }; Returns: Json }
      admin_goals_save: { Args: { p_goals: Json }; Returns: undefined }
      admin_shop_health: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_shop_health_save: { Args: { p_weights: Json }; Returns: undefined }
      shop_health_weights: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_shop_rules: { Args: { p_rules?: Json }; Returns: Json }
      admin_shop_rules_save: { Args: { p_rules: Json }; Returns: undefined }
      admin_shop_rules_switch: { Args: { p_on: boolean }; Returns: undefined }
      shop_freeze_appeal: { Args: { p_shop: string; p_text: string }; Returns: undefined }
      shop_freeze_by_owner: { Args: { p_shop: string }; Returns: boolean }
      shop_freeze_end: { Args: { p_by: string; p_how: string; p_note: string; p_shop: string }; Returns: boolean }
      shop_freeze_lift: { Args: { p_shop: string }; Returns: undefined }
      shop_frozen: { Args: { p_shop: string }; Returns: boolean }
      shop_rules: { Args: Record<PropertyKey, never>; Returns: Json }
      shop_rules_check: { Args: { p_rules: Json }; Returns: Json }
      shop_rules_eval: { Args: { p_rules: Json }; Returns: { evidence: Json; freeze: boolean; kind: string; shop_id: string }[] }
      shop_rules_enforce: { Args: Record<PropertyKey, never>; Returns: undefined }
      shop_rules_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      shop_rules_tick: { Args: Record<PropertyKey, never>; Returns: number }
      admin_sales_stats: { Args: { p_days?: number }; Returns: Json }
      admin_schedule_featured: {
        Args: {
          p_end: string
          p_order: number
          p_shop: string
          p_start: string
        }
        Returns: undefined
      }
      admin_search: { Args: { p_q: string }; Returns: Json }
      admin_set_badge: {
        Args: { p_on: boolean; p_shop: string }
        Returns: undefined
      }
      admin_set_everywhere: {
        Args: { p_on: boolean; p_shop: string }
        Returns: undefined
      }
      admin_set_featured: {
        Args: { p_days: number; p_shop: string }
        Returns: string
      }
      admin_set_flag: {
        Args: {
          p_enabled: boolean
          p_key: string
          p_message?: string
          p_note?: string
        }
        Returns: Json
      }
      admin_set_flag_rollout: {
        Args: { p_key: string; p_pct: number }
        Returns: undefined
      }
      admin_set_help_videos: { Args: { p_videos: Json }; Returns: Json }
      admin_set_invitee_reward: {
        Args: { p_months: number }
        Returns: undefined
      }
      admin_set_launch_offer: {
        Args: { p_free_until: string; p_launch_on: string }
        Returns: number
      }
      admin_set_manual_pay: { Args: { p: Json }; Returns: Json }
      admin_set_marketing_offer: {
        Args: {
          p_ad_value_egp?: number
          p_key: string
          p_orderable: boolean
          p_price_egp: number
        }
        Returns: Json
      }
      admin_set_pay_accounts: { Args: { p_accounts: Json }; Returns: Json }
      admin_set_pay_targets: {
        Args: {
          p_instapay: string
          p_instapay_link?: string
          p_name?: string
          p_vodafone: string
        }
        Returns: undefined
      }
      admin_set_plan: {
        Args: {
          p_discount_pct: number
          p_egp_month: number
          p_monthly_tickets: number
          p_plan: string
        }
        Returns: Json
      }
      admin_set_plan_details: {
        Args: {
          p_description: string
          p_name: string
          p_plan: string
          p_signup_hidden: boolean
        }
        Returns: Json
      }
      admin_set_plan_features: {
        Args: { p_color?: string; p_features: string[]; p_plan: string }
        Returns: Json
      }
      admin_set_promotion_price: { Args: { p_code: string; p_price: number }; Returns: Json }
      admin_set_plan_limits: {
        Args: { p_max_chairs: number; p_max_staff: number; p_plan: string }
        Returns: Json
      }
      admin_set_plan_order: { Args: { p_keys: string[] }; Returns: Json }
      admin_set_review_suggestions: {
        Args: { p_ar: string[]; p_en: string[]; p_stars: number }
        Returns: undefined
      }
      admin_set_role: {
        Args: { p_phone: string; p_role: string }
        Returns: Json
      }
      admin_set_support: {
        Args: { p_email: string; p_whatsapp: string }
        Returns: Json
      }
      admin_set_terms_version: {
        Args: { p_summary: string; p_version: string }
        Returns: Json
      }
      admin_set_verified: {
        Args: { p_shop: string; p_verified: boolean }
        Returns: undefined
      }
      admin_shop_activity: { Args: { p_shop: string }; Returns: Json }
      admin_shop_detail: { Args: { p_shop: string }; Returns: Json }
      admin_shop_draft_cancel: { Args: { p_draft: string }; Returns: undefined }
      admin_shop_draft_create: {
        Args: {
          p_area: string
          p_city: number
          p_confirm?: boolean
          p_consent?: string
          p_lat: number
          p_lng: number
          p_note: string
          p_owner_name: string
          p_owner_phone: string
          p_plan: string
          p_shop_name: string
        }
        Returns: string
      }
      admin_shop_draft_editable: { Args: { p_draft: string }; Returns: boolean }
      admin_shop_draft_setup: { Args: { p_draft: string; p_setup: Json }; Returns: undefined }
      shop_draft_apply: { Args: { p_setup: Json; p_shop: string }; Returns: string[] }
      admin_shop_draft_invite: { Args: { p_draft: string }; Returns: Json }
      admin_shop_drafts: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_shop_edit_identity: {
        Args: { p_area: string; p_name: string; p_shop: string }
        Returns: undefined
      }
      admin_shop_locations: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_money_shop: {
        Args: { p_reason: string; p_shop: string }
        Returns: Database["public"]["Tables"]["subscriptions"]["Row"]
      }
      admin_shop_free_days: {
        Args: { p_days: number; p_reason: string; p_shop: string }
        Returns: string
      }
      admin_shop_plan_changes: { Args: { p_shop: string }; Returns: Json }
      admin_shop_set_control: {
        Args: { p_action: string; p_reason?: string; p_shop: string }
        Returns: undefined
      }
      admin_shop_set_deal: {
        Args: {
          p_months: number
          p_pct: number
          p_reason: string
          p_shop: string
        }
        Returns: undefined
      }
      admin_shop_set_limits: {
        Args: {
          p_max_chairs: number
          p_max_staff: number
          p_monthly_tickets: number
          p_reason: string
          p_shop: string
        }
        Returns: undefined
      }
      admin_shop_set_plan: {
        Args: { p_plan: string; p_reason: string; p_shop: string }
        Returns: undefined
      }
      admin_shop_support_end: {
        Args: { p_session: string }
        Returns: undefined
      }
      admin_shop_support_history: { Args: { p_shop: string }; Returns: Json }
      admin_shop_support_start: {
        Args: { p_minutes?: number; p_reason: string; p_shop: string }
        Returns: string
      }
      admin_shop_support_view: { Args: { p_shop: string }; Returns: Json }
      admin_shops: { Args: { p_q?: string }; Returns: Json }
      admin_signup_sources: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_site_visits: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_staff_list: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_staff_session_end: {
        Args: { p_session: string }
        Returns: undefined
      }
      admin_stats: { Args: { p_days?: number } | { p_from: string; p_to: string }; Returns: Json }
      admin_subscription_receipt: { Args: { p_invoice: string }; Returns: Json }
      admin_support_canned: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_support_canned_save: { Args: { p_items: Json }; Returns: undefined }
      admin_support_report: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      admin_system_status: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_ticket_detail: { Args: { p_ticket: string }; Returns: Json }
      admin_ticket_note_add: {
        Args: { p_body: string; p_ticket: string }
        Returns: string
      }
      admin_ticket_update: {
        Args: {
          p_assignee: string
          p_category: string
          p_priority: string
          p_stage: string
          p_ticket: string
        }
        Returns: undefined
      }
      admin_tickets: {
        Args: {
          p_assignee?: string
          p_before?: string
          p_category?: string
          p_priority?: string
          p_q?: string
          p_stage?: string
          p_unassigned?: boolean
        }
        Returns: Json
      }
      admin_treasury_add: {
        Args: { p_kind: string; p_name: string; p_request: string }
        Returns: string
      }
      admin_treasury_opening: {
        Args: {
          p_amount: number
          p_day?: string
          p_request: string
          p_treasury: string
        }
        Returns: string
      }
      admin_treasury_set: {
        Args: { p_active: boolean; p_name: string; p_treasury: string }
        Returns: undefined
      }
      admin_v2_offers: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_v2_set_addon_price: {
        Args: { p_egp: number; p_quantity: number }
        Returns: Json
      }
      admin_v2_set_offer_limits: {
        Args: {
          p_max_chairs: number
          p_max_staff: number
          p_monthly_tickets: number
          p_plan: string
        }
        Returns: Json
      }
      admin_v2_set_offer_price: {
        Args: { p_egp_month: number; p_plan: string }
        Returns: Json
      }
      ai_chat_allowed: {
        Args: { p_role: string; p_shop: string }
        Returns: boolean
      }
      ai_chat_delete: { Args: { p_chat: string }; Returns: undefined }
      ai_chat_open: { Args: { p_chat: string }; Returns: Json }
      ai_chat_save: {
        Args: {
          p_answer: Json
          p_chat: string
          p_question: string
          p_role: string
          p_shop: string
        }
        Returns: string
      }
      ai_chats_mine: {
        Args: { p_role: string; p_shop: string }
        Returns: Json
      }
      app_flags: { Args: Record<PropertyKey, never>; Returns: Json }
      apply_scheduled_plan: { Args: { p_shop: string }; Returns: undefined }
      appt_in_break: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: boolean
      }
      appt_load: {
        Args: { p_from: string; p_shop: string; p_skip?: string; p_to: string }
        Returns: number
      }
      appt_minutes: { Args: { p_dur: number }; Returns: number }
      appt_start: { Args: { p_at: string }; Returns: string }
      ar_norm: { Args: { p: string }; Returns: string }
      areas_live: { Args: Record<PropertyKey, never>; Returns: Json }
      areas_public: { Args: Record<PropertyKey, never>; Returns: Json }
      audit_clean: { Args: { p: Json }; Returns: Json }
      audit_write: {
        Args: {
          p_action: string
          p_after?: Json
          p_before?: Json
          p_entity: string
          p_entity_id: string
          p_reason?: string
          p_shop: string
        }
        Returns: undefined
      }
      auth_email_of: { Args: { p_user: string }; Returns: string }
      auth_user_id_by_email: { Args: { p_email: string }; Returns: string }
      auth_user_unfinished: { Args: { p_user: string }; Returns: boolean }
      banners_now: { Args: Record<PropertyKey, never>; Returns: Json }
      barber_json: {
        Args: {
          bp: Omit<
            Database["public"]["Tables"]["barber_profiles"]["Row"],
            Database["public"]["Tables"]["barber_profiles"]["ComputedFields"]
          >
          c: Omit<
            Database["public"]["Tables"]["chairs"]["Row"],
            Database["public"]["Tables"]["chairs"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      barber_profile_get: { Args: { p_chair: string }; Returns: Json }
      barber_profile_update: {
        Args: { p: Json; p_chair: string }
        Returns: Json
      }
      barber_public: { Args: { p_chair: string }; Returns: Json }
      billing_tick: { Args: Record<PropertyKey, never>; Returns: number }
      book: {
        Args: {
          p_at?: string
          p_members: Json
          p_mode?: string
          p_pref_chair?: string
          p_request_id?: string
          p_shop: string
          p_travel_min?: number
        }
        Returns: Json
      }
      booking_arrival: {
        Args: { p_group: string; p_state: string }
        Returns: string
      }
      booking_arrival_state: { Args: { p_group: string }; Returns: string }
      booking_chat_access: {
        Args: { p_group: string; p_user: string }
        Returns: {
          chat_open: boolean
          customer_id: string
          shop_id: string
          staff: boolean
        }[]
      }
      booking_chat_badges: { Args: { p_groups: string[] }; Returns: Json }
      booking_chat_bump: { Args: { p_group: string }; Returns: undefined }
      booking_chat_head: { Args: { p_group: string }; Returns: Json }
      booking_chat_images: {
        Args: { p_group: string; p_ids: number[] }
        Returns: Json
      }
      booking_chat_list: {
        Args: { p_before?: number; p_group: string }
        Returns: Json
      }
      booking_chat_member: { Args: { p_group: string }; Returns: boolean }
      booking_chat_seen: {
        Args: { p_group: string; p_viewing: boolean }
        Returns: undefined
      }
      booking_chat_send: {
        Args: {
          p_body?: string
          p_client?: string
          p_group: string
          p_image?: string
          p_kind?: string
        }
        Returns: number
      }
      booking_clock: { Args: { p_at: string }; Returns: string }
      booking_comms: { Args: Record<PropertyKey, never>; Returns: Json }
      booking_comms_defaults: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      booking_comms_on: {
        Args: { p_shop: string; p_what: string }
        Returns: boolean
      }
      booking_late: {
        Args: { p_group: string; p_minutes: number }
        Returns: number
      }
      booking_notify: {
        Args: {
          p_body: string
          p_chat?: boolean
          p_group?: string
          p_kind: string
          p_shop: string
          p_title: string
          p_topic: string
          p_url: string
          p_user: string
        }
        Returns: boolean
      }
      booking_phone_key: { Args: { p_phone: string }; Returns: string }
      booking_quality_numbers: {
        Args: {
          p_from: string
          p_governorate: string
          p_plan: string
          p_to: string
        }
        Returns: Json
      }
      booking_quality_rows: {
        Args: {
          p_from: string
          p_governorate: string
          p_plan: string
          p_to: string
        }
        Returns: {
          accepted: boolean
          arrived: boolean
          auto: boolean
          booking_id: string
          cancelled_by: string
          customer_late: boolean
          early: boolean
          governorate: string
          reply_min: number
          result: string
          shop_id: string
          shop_late: boolean
        }[]
      }
      booking_reminders_sync: { Args: { p_group: string }; Returns: undefined }
      booking_reminders_tick: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      booking_share_create: { Args: { p_group: string }; Returns: Json }
      booking_share_revoke: { Args: { p_group: string }; Returns: number }
      booking_share_view: { Args: { p_token: string }; Returns: Json }
      booking_staff_ok: {
        Args: { p_group: string; p_shop: string; p_user: string }
        Returns: boolean
      }
      booking_staff_recipients: { Args: { p_group: string }; Returns: string[] }
      booking_system_message: {
        Args: { p_body: string; p_event: string; p_group: string }
        Returns: boolean
      }
      booking_text: { Args: { p_key: string; p_vars: Json }; Returns: string }
      booking_ticket_info: { Args: { p_group: string }; Returns: Json }
      branch_create: {
        Args: { p_area?: string; p_main: string; p_name: string }
        Returns: string
      }
      branch_fee_lines: {
        Args: { p_main: string }
        Returns: {
          branch_id: string
          egp: number
          from_at: string
          name: string
          paid_until: string
        }[]
      }
      branch_fees_order: {
        Args: { p_main: string; p_method: string }
        Returns: Json
      }
      branch_manager_set: {
        Args: { p_chair: string; p_manager: boolean }
        Returns: undefined
      }
      branch_move_stock: {
        Args: { p_item: string; p_note?: string; p_qty: number; p_to: string }
        Returns: Json
      }
      branch_move_worker: {
        Args: { p_chair: string; p_note?: string; p_to: string }
        Returns: string
      }
      branch_set_status: {
        Args: { p_branch: string; p_note?: string; p_status: string }
        Returns: undefined
      }
      branch_transfer_log: {
        Args: { p_before?: string; p_limit?: number; p_shop: string }
        Returns: Json
      }
      branches_overview: {
        Args: { p_day?: string; p_shop: string }
        Returns: Json
      }
      bundle_price: {
        Args: { p_keys: string[]; p_shop: string }
        Returns: number
      }
      business_main: { Args: { p_shop: string }; Returns: string }
      business_next_no: { Args: { p_shop: string }; Returns: number }
      cairo_dow: { Args: { p_at: string }; Returns: number }
      can_edit_barber: { Args: { p_chair: string }; Returns: boolean }
      can_edit_custom: { Args: { p_key: string }; Returns: boolean }
      cancel: { Args: { p_ticket: string }; Returns: undefined }
      check_in: { Args: { p_ticket: string }; Returns: undefined }
      claim_shop_draft: { Args: { p_draft: string }; Returns: string }
      claim_shop_welcomes: { Args: Record<PropertyKey, never>; Returns: Json }
      claim_subscription_payment_emails: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      clean_phone: { Args: { p: string }; Returns: string }
      clean_tags: { Args: { p: string[] }; Returns: string[] }
      close_deleted_shop: { Args: { p_shop: string }; Returns: Json }
      checkout_quote: {
        Args: { p_shop: string; p_plan: string; p_cycle: string; p_code: string }
        Returns: Json
      }
      coupon_check: {
        Args: {
          p_code: string
          p_cycle?: string
          p_plan?: string
          p_shop: string
        }
        Returns: Json
      }
      coupon_for: {
        Args: {
          p_code: string
          p_cycle?: string
          p_lock?: boolean
          p_plan?: string
          p_shop: string
        }
        Returns: {
          active: boolean
          amount_egp: number | null
          campaign_batch: string | null
          campaign_id: string | null
          code: string
          created_at: string
          cycles: string[] | null
          expires_at: string
          free_months: number | null
          kind: string
          legacy_max_uses: number | null
          max_uses: number
          new_only: boolean
          note: string
          pct: number | null
          plans: string[] | null
          shops: string[] | null
          starts_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "coupons"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      coupon_norm: { Args: { p_code: string }; Returns: string }
      crm_stage: { Args: { p_shop: string }; Returns: string }
      custom_check: {
        Args: { p_duration: number; p_name: string; p_price: number }
        Returns: undefined
      }
      custom_service_add: {
        Args: {
          p_chair: string
          p_duration: number
          p_name: string
          p_only_me?: boolean
          p_price: number
        }
        Returns: string
      }
      custom_service_delete: { Args: { p_key: string }; Returns: undefined }
      custom_service_update: {
        Args: { p_duration: number; p_key: string; p_price: number }
        Returns: undefined
      }
      customer_answer_proposal: {
        Args: { p_accept: boolean; p_request: string }
        Returns: Json
      }
      customer_auto_tag: { Args: { p_visits: number }; Returns: string }
      customer_card: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["shop_customers"]["Row"],
            Database["public"]["Tables"]["shop_customers"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      customer_merge_check: {
        Args: { p_drop: string; p_keep: string }
        Returns: undefined
      }
      customer_merged: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["shop_customers"]["Row"],
            Database["public"]["Tables"]["shop_customers"]["ComputedFields"]
          >
          k: Omit<
            Database["public"]["Tables"]["shop_customers"]["Row"],
            Database["public"]["Tables"]["shop_customers"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      customer_slot_starts: {
        Args: { p_day: string; p_shop: string }
        Returns: string[]
      }
      customer_slot_state: {
        Args: {
          p_at: string
          p_minutes: number[]
          p_shop: string
          p_skip?: string
          p_workers: string[]
        }
        Returns: string
      }
      customer_visits: { Args: { p_customer: string }; Returns: number }
      days_label_ar: { Args: { d: number }; Returns: string }
      decline_shop_draft: { Args: { p_draft: string }; Returns: undefined }
      delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      desk_boot: { Args: { p_shop: string }; Returns: Json }
      desk_favorites_get: { Args: { p_shop: string }; Returns: string[] }
      desk_favorites_set: {
        Args: { p_keys: string[]; p_shop: string }
        Returns: string[]
      }
      digits_norm: { Args: { p: string }; Returns: string }
      dispatch_platform_notices: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      effective_subscription: {
        Args: { p_at: string; p_shop: string }
        Returns: {
          auto_renew: boolean
          cycle: string
          next_plan_invoice: string | null
          period_end: string | null
          plan: string
          renew_approved_at: string | null
          shop_id: string
          status: string
          temp_invoice: string | null
          temp_until: string | null
          temp_used_at: string | null
          trial_ends_at: string | null
          trial_offer_ends_at: string | null
          trial_started_at: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "subscriptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      enforce_guest_booking_limits: {
        Args: { p_at: string; p_phone: string; p_shop: string }
        Returns: undefined
      }
      ensure_profile: {
        Args: { p_name: string; p_phone: string }
        Returns: {
          created_at: string
          deleted_at: string | null
          full_name: string
          haircut_remind_days: number | null
          id: string
          no_shows: number
          phone: string | null
          phone_verified: boolean
          points: number
          role: string
          suspended_at: string | null
          suspended_by: string | null
          suspended_reason: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          visits: number
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      erase_customer_bookings: { Args: { p_user: string }; Returns: number }
      expire_grace: {
        Args: { p_chair: string; p_now: string }
        Returns: undefined
      }
      export_my_data: { Args: Record<PropertyKey, never>; Returns: Json }
      faq_hit: { Args: { p_faq: string }; Returns: undefined }
      faq_json: {
        Args: {
          f: Omit<
            Database["public"]["Tables"]["faq"]["Row"],
            Database["public"]["Tables"]["faq"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      faq_list: { Args: { p_audience: string; p_plan?: string }; Returns: Json }
      faq_miss: {
        Args: { p_audience: string; p_body: string; p_section: string }
        Returns: undefined
      }
      favorite_set: {
        Args: { p_chair?: string; p_on?: boolean; p_shop: string }
        Returns: boolean
      }
      fill_shop: { Args: { p_now: string; p_shop: string }; Returns: undefined }
      finish_shop_welcome: { Args: { p_shop: string }; Returns: undefined }
      finish_subscription_payment_email: {
        Args: { p_attempt: number; p_id: string; p_sent: boolean }
        Returns: undefined
      }
      flag_on: { Args: { p_key: string }; Returns: boolean }
      flag_on_for: { Args: { p_key: string; p_user: string }; Returns: boolean }
      gen_invite_code: { Args: Record<PropertyKey, never>; Returns: string }
      gen_ref_code: { Args: Record<PropertyKey, never>; Returns: string }
      has_gmail: { Args: { p_user?: string }; Returns: boolean }
      has_linked_phone: { Args: { p_user?: string }; Returns: boolean }
      help_bot_enabled: { Args: Record<PropertyKey, never>; Returns: boolean }
      help_videos: { Args: Record<PropertyKey, never>; Returns: Json }
      home_cancel: { Args: { p_request: string }; Returns: undefined }
      home_card_keys: { Args: Record<PropertyKey, never>; Returns: string[] }
      home_module_hide_keys: { Args: Record<PropertyKey, never>; Returns: string[] }
      home_module_keys: { Args: Record<PropertyKey, never>; Returns: string[] }
      home_chat_allowed: { Args: { p_request: string }; Returns: boolean }
      home_choose: { Args: { p_offer: string }; Returns: undefined }
      home_done: { Args: { p_request: string }; Returns: undefined }
      home_messages_list: {
        Args: { p_after?: number; p_request: string }
        Returns: Json
      }
      home_my_requests: { Args: Record<PropertyKey, never>; Returns: Json }
      home_offer: {
        Args: {
          p_note?: string
          p_price: number
          p_request: string
          p_shop: string
        }
        Returns: string
      }
      home_period_numbers: {
        Args: { p_from: string; p_owner: boolean; p_shop: string; p_to: string }
        Returns: Json
      }
      home_prev_period: {
        Args: { p_from: string; p_to: string }
        Returns: Record<string, unknown>
      }
      home_request_create: {
        Args: {
          p_address: string
          p_area: string
          p_at: string
          p_for: string
          p_lat: number
          p_lng: number
          p_notes?: string
          p_people: number
          p_services: string[]
        }
        Returns: string
      }
      home_send: {
        Args: { p_body: string; p_request: string }
        Returns: number
      }
      home_shop_requests: { Args: { p_shop: string }; Returns: Json }
      home_shops_for: {
        Args: { p_req: string }
        Returns: {
          admin_hidden: boolean
          admin_suspended: boolean
          approval_at: string | null
          approval_blocked: boolean
          approval_note: string | null
          approval_reason: string | null
          approval_status: string | null
          approval_trial_started: boolean
          area: string
          auto_accept: boolean
          auto_advance: boolean
          auto_close: boolean
          badge: boolean
          book_ahead_days: number
          book_lead_min: number
          bookings_paused_until: string | null
          branch_paid_until: string | null
          branch_status: string
          city_id: number | null
          contact_phone: string | null
          created_at: string
          deleted_at: string | null
          desk_hide: string[]
          desk_view_default: string
          everywhere: boolean
          explicit_services: boolean
          featured_from: string | null
          featured_order: number
          featured_until: string | null
          free_chairs: number
          google_place_id: string | null
          governorate: string | null
          grace_minutes: number
          home_price: number | null
          home_radius_km: number
          home_service: boolean
          hours: string
          hours_open_seen: boolean | null
          id: string
          invite_code: string
          is_open: boolean
          is_verified: boolean
          lat: number
          lng: number
          location_accuracy_m: number | null
          location_asked_at: string | null
          location_checked_at: string | null
          location_note: string | null
          location_source: string | null
          location_status: string
          location_updated_at: string | null
          logo_url: string | null
          loyalty_every: number
          loyalty_reward: string
          loyalty_value: number
          loyalty10: boolean
          main_shop_id: string | null
          max_wait_min: number | null
          name: string
          next_receipt_no: number
          next_ticket_no: number
          offer: string | null
          owner_id: string
          photos: string[]
          price_multiplier: number
          queue_len: number
          rating_avg: number
          rating_count: number
          receipt_note: string
          ref_code: string | null
          referral_invitee_months: number | null
          referral_rewarded_at: string | null
          referred_by: string | null
          setup_dismissed: boolean
          share_contact_after_booking: boolean
          slug: string
        }[]
        SetofOptions: {
          from: "*"
          to: "shops"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      home_withdraw: { Args: { p_offer: string }; Returns: undefined }
      hour_words: { Args: { p_t: string }; Returns: string }
      housekeeping: { Args: Record<PropertyKey, never>; Returns: Json }
      inventory_expiry: {
        Args: { p_days?: number; p_shop: string }
        Returns: Json
      }
      inventory_valuation: { Args: { p_shop: string }; Returns: Json }
      invoice_refunded: { Args: { p_invoice: string }; Returns: number }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_anonymous: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_shop_owner: { Args: { p_shop: string }; Returns: boolean }
      is_shop_staff: { Args: { p_shop: string }; Returns: boolean }
      is_test_profile: { Args: { p_user: string }; Returns: boolean }
      is_test_shop: { Args: { p_shop: string }; Returns: boolean }
      item_json: {
        Args: {
          i: Omit<
            Database["public"]["Tables"]["shop_items"]["Row"],
            Database["public"]["Tables"]["shop_items"]["ComputedFields"]
          >
          p_owner: boolean
        }
        Returns: Json
      }
      item_presets_add: {
        Args: { p_items: Json; p_shop: string }
        Returns: number
      }
      item_presets_list: {
        Args: { p_kind: string; p_shop: string }
        Returns: Json
      }
      join_as_worker: {
        Args: { p_code: string; p_name: string; p_phone: string }
        Returns: string
      }
      join_qr: {
        Args: {
          p_name: string
          p_phone?: string
          p_service?: string
          p_shop: string
        }
        Returns: Json
      }
      jwt_claims: { Args: Record<PropertyKey, never>; Returns: Json }
      km_between: {
        Args: { a_lat: number; a_lng: number; b_lat: number; b_lng: number }
        Returns: number
      }
      landing_cta_count: {
        Args: { p_kind: string; p_section: string }
        Returns: undefined
      }
      landing_vital_count: {
        Args: { p_metric: string; p_rating: string }
        Returns: undefined
      }
      landing_proof: { Args: Record<PropertyKey, never>; Returns: Json }
      late: { Args: { p_ticket: string }; Returns: undefined }
      launch_offer_apply: { Args: Record<PropertyKey, never>; Returns: number }
      launch_offer_dates: {
        Args: Record<PropertyKey, never>
        Returns: Record<string, unknown>
      }
      like_text: { Args: { p: string }; Returns: string }
      line_kind: { Args: { l: Json }; Returns: string }
      line_total: { Args: { l: Json }; Returns: number }
      listing_request: {
        Args: {
          p_kind: string
          p_listing: string
          p_name: string
          p_note?: string
          p_phone: string
        }
        Returns: undefined
      }
      listings_find_matches: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      location_ask_owner: {
        Args: { p_shop: string; p_text?: string }
        Returns: boolean
      }
      location_issue: { Args: { p_shop: string }; Returns: string }
      location_listed: { Args: { p_status: string }; Returns: boolean }
      location_status_for: { Args: { p_issue: string }; Returns: string }
      lock_shop: {
        Args: { p_shop: string }
        Returns: {
          admin_hidden: boolean
          admin_suspended: boolean
          approval_at: string | null
          approval_blocked: boolean
          approval_note: string | null
          approval_reason: string | null
          approval_status: string | null
          approval_trial_started: boolean
          area: string
          auto_accept: boolean
          auto_advance: boolean
          auto_close: boolean
          badge: boolean
          book_ahead_days: number
          book_lead_min: number
          bookings_paused_until: string | null
          branch_paid_until: string | null
          branch_status: string
          city_id: number | null
          contact_phone: string | null
          created_at: string
          deleted_at: string | null
          desk_hide: string[]
          desk_view_default: string
          everywhere: boolean
          explicit_services: boolean
          featured_from: string | null
          featured_order: number
          featured_until: string | null
          free_chairs: number
          google_place_id: string | null
          governorate: string | null
          grace_minutes: number
          home_price: number | null
          home_radius_km: number
          home_service: boolean
          hours: string
          hours_open_seen: boolean | null
          id: string
          invite_code: string
          is_open: boolean
          is_verified: boolean
          lat: number
          lng: number
          location_accuracy_m: number | null
          location_asked_at: string | null
          location_checked_at: string | null
          location_note: string | null
          location_source: string | null
          location_status: string
          location_updated_at: string | null
          logo_url: string | null
          loyalty_every: number
          loyalty_reward: string
          loyalty_value: number
          loyalty10: boolean
          main_shop_id: string | null
          max_wait_min: number | null
          name: string
          next_receipt_no: number
          next_ticket_no: number
          offer: string | null
          owner_id: string
          photos: string[]
          price_multiplier: number
          queue_len: number
          rating_avg: number
          rating_count: number
          receipt_note: string
          ref_code: string | null
          referral_invitee_months: number | null
          referral_rewarded_at: string | null
          referred_by: string | null
          setup_dismissed: boolean
          share_contact_after_booking: boolean
          slug: string
        }
        SetofOptions: {
          from: "*"
          to: "shops"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      login_owner: { Args: { p_email: string }; Returns: string }
      loyalty_free_next: {
        Args: { p_customer: string; p_shop: string }
        Returns: boolean
      }
      loyalty_gift: {
        Args: { p_price: number; p_shop: string }
        Returns: number
      }
      manual_pay_cfg: { Args: Record<PropertyKey, never>; Returns: Json }
      manual_pay_text: {
        Args: { p_default: string; p_key: string; p_provider: string }
        Returns: string
      }
      marketing_offers_list: { Args: Record<PropertyKey, never>; Returns: Json }
      marketing_offers_public: { Args: Record<PropertyKey, never>; Returns: Json }
      marketing_order_cancel: { Args: { p_order: string }; Returns: Json }
      marketing_order_create: {
        Args: { p_key: string; p_note?: string; p_offer: string; p_shop: string }
        Returns: Json
      }
      marketing_order_json: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["marketing_orders"]["Row"],
            Database["public"]["Tables"]["marketing_orders"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      merge_guest_account: {
        Args: { p_guest: string; p_into: string }
        Returns: Json
      }
      mfa_enrolled: { Args: { p_user: string }; Returns: boolean }
      month_key: { Args: { p_at: string }; Returns: string }
      months_label: { Args: { p_n: number }; Returns: string }
      my_bookings: { Args: Record<PropertyKey, never>; Returns: Json }
      my_chair: {
        Args: { p_shop: string }
        Returns: {
          barber_name: string
          commission_pct: number
          custom_role_id: string | null
          ends_at: string | null
          fixed_seat: boolean
          grace_until: string | null
          id: string
          label: string | null
          off_reason: string | null
          position: number
          profile_id: string | null
          role: string
          seat: string | null
          seat_day: string | null
          shop_id: string
          status: string
          ticket_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "chairs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      my_chair_id: { Args: { p_shop: string }; Returns: string }
      my_favorite_ids: { Args: Record<PropertyKey, never>; Returns: Json }
      my_favorites: { Args: Record<PropertyKey, never>; Returns: Json }
      my_haircut_reminder: { Args: Record<PropertyKey, never>; Returns: number }
      my_haircut_reminder_set: { Args: { p_days: number }; Returns: number }
      my_has_gmail: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_loyalty: { Args: Record<PropertyKey, never>; Returns: Json }
      my_marketing_orders: { Args: { p_shop: string }; Returns: Json }
      my_missed_booking: {
        Args: { p_booking: string }
        Returns: {
          counted: boolean
          missed_at: string
          shop_id: string
        }[]
      }
      my_no_show_objection: { Args: { p_booking: string }; Returns: string }
      my_owned_shop_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_recovery_email: { Args: Record<PropertyKey, never>; Returns: string }
      my_review: { Args: { p_ticket: string }; Returns: Json }
      my_sessions: { Args: Record<PropertyKey, never>; Returns: Json }
      my_settings: { Args: Record<PropertyKey, never>; Returns: Json }
      my_shop_drafts: { Args: Record<PropertyKey, never>; Returns: Json }
      my_shop_join_requests: { Args: Record<PropertyKey, never>; Returns: Json }
      my_shops: { Args: Record<PropertyKey, never>; Returns: Json }
      my_sign_in_ways: { Args: Record<PropertyKey, never>; Returns: Json }
      my_staff_shop_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_terms_status: { Args: Record<PropertyKey, never>; Returns: Json }
      my_ticket_locked: {
        Args: { p_ticket: string }
        Returns: {
          arrival: string | null
          arrival_at: string | null
          booking_day: string | null
          booking_no: number | null
          bumps: number
          called_at: string | null
          chair_id: string | null
          chat_closed_at: string | null
          checked_in: boolean
          checkout_managed: boolean
          confirmed_at: string | null
          created_at: string
          customer_id: string | null
          duration_min: number
          finished_at: string | null
          grace_used: boolean
          group_id: string | null
          group_index: number | null
          group_size: number | null
          id: string
          initial_wait_min: number
          late_at: string | null
          late_count: number
          late_minutes: number | null
          loyalty_reward: boolean
          name: string
          no: number | null
          notified_leave_at: string | null
          paid_total: number | null
          pay_confirmed: boolean
          pay_confirmed_at: string | null
          pay_confirmed_by: string | null
          pay_discount: number
          pay_method: string | null
          pay_received: number | null
          phone: string | null
          preferred_chair_id: string | null
          price: number
          proposed_at: string | null
          queue_pos: number | null
          rebook_nudged_at: string | null
          reject_reason: string | null
          reminded_at: string | null
          requested_at: string | null
          responded_at: string | null
          scheduled_at: string | null
          services: string[]
          shop_id: string
          source: string
          staff_late_at: string | null
          staff_late_count: number
          staff_late_minutes: number | null
          started_at: string | null
          status: string
          style: string | null
          style_note: string | null
          tip: number
          travel_min: number
          travel_mode: string
        }
        SetofOptions: {
          from: "*"
          to: "tickets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      my_unrated: { Args: Record<PropertyKey, never>; Returns: Json }
      my_verified_phone: { Args: Record<PropertyKey, never>; Returns: string }
      nearby_listings: {
        Args: {
          p_lat: number
          p_limit?: number
          p_lng: number
          p_radius_km?: number
        }
        Returns: {
          address: string
          distance_km: number
          hours: string
          id: string
          lat: number
          lng: number
          name: string
          phone: string
          whatsapp: string
        }[]
      }
      nearby_shops: {
        Args: { p_lat: number; p_lng: number; p_radius_km?: number }
        Returns: {
          area: string
          badge: boolean
          chairs: number
          distance_km: number
          everywhere: boolean
          featured: boolean
          free_chairs: number
          google_place_id: string
          hours: string
          id: string
          is_open: boolean
          lat: number
          lng: number
          min_price: number
          name: string
          offer: string
          opens_at: string
          photo: string
          queue_len: number
          rating_avg: number
          rating_count: number
          service_names: string[]
          services: string[]
          slug: string
        }[]
      }
      nearby_shops_card: {
        Args: { p_shop: string }
        Returns: {
          area: string
          badge: boolean
          chairs: number
          everywhere: boolean
          featured: boolean
          free_chairs: number
          google_place_id: string
          hours: string
          id: string
          is_open: boolean
          lat: number
          lng: number
          min_price: number
          name: string
          offer: string
          opens_at: string
          photo: string
          queue_len: number
          rating_avg: number
          rating_count: number
          service_names: string[]
          services: string[]
          slug: string
        }[]
      }
      nearby_shops_ranked: {
        Args: { p_lat: number; p_lng: number; p_radius_km?: number }
        Returns: Json[]
      }
      nearest_city: { Args: { p_lat: number; p_lng: number }; Returns: number }
      no_show_counted: { Args: { p_ticket: string }; Returns: boolean }
      no_show_object: { Args: { p_booking: string; p_reason: string }; Returns: undefined }
      no_show_pause_until: { Args: { p_customer: string }; Returns: string }
      notify_booking_near: { Args: { p_shop: string }; Returns: undefined }
      notify_topic: {
        Args: { p_kind: string; p_shop: string; p_title: string }
        Returns: string
      }
      notify_user: {
        Args: {
          p_body: string
          p_kind: string
          p_shop: string
          p_title: string
          p_user: string
        }
        Returns: undefined
      }
      offer_phone_key: { Args: { p_phone: string }; Returns: string }
      offer_trial: { Args: { p_launch: boolean }; Returns: Json }
      offer_trial_days: { Args: Record<PropertyKey, never>; Returns: number }
      offer_used_elsewhere: {
        Args: { p_paid: boolean; p_shop: string }
        Returns: boolean
      }
      open_items_of: { Args: { p_shop: string }; Returns: Json }
      otp_cleanup: { Args: Record<PropertyKey, never>; Returns: undefined }
      pay: {
        Args: {
          p_comment?: string
          p_method: string
          p_stars?: number
          p_tags?: string[]
          p_ticket: string
          p_tip?: number
        }
        Returns: undefined
      }
      admin_expense_schedule_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: undefined
      }
      admin_expense_schedule_pay: {
        Args: {
          p_amount?: number
          p_day?: string
          p_id: string
          p_period: string
          p_request: string
          p_treasury?: string
        }
        Returns: string
      }
      admin_expense_schedule_save: {
        Args: {
          p_amount: number
          p_category: string
          p_due_day: number
          p_id: string
          p_name: string
          p_remind_days?: number
          p_request?: string
          p_starts_on: string
          p_treasury: string
        }
        Returns: string
      }
      admin_expense_schedule_skip: {
        Args: { p_id: string; p_period: string; p_reason?: string; p_skip: boolean }
        Returns: undefined
      }
      admin_expense_schedules: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      platform_period_open: { Args: { p_day: string }; Returns: undefined }
      platform_bill_paid: { Args: { p_bill: string }; Returns: number }
      platform_period_totals: { Args: { p_month: string }; Returns: Json }
      platform_period_until: { Args: Record<PropertyKey, never>; Returns: string }
      platform_expense_due: {
        Args: { p_due_day: number; p_period: string }
        Returns: string
      }
      pay_accounts: { Args: Record<PropertyKey, never>; Returns: Json }
      pay_targets: { Args: Record<PropertyKey, never>; Returns: Json }
      phone_e164: { Args: { p: string }; Returns: string }
      phone_owner: {
        Args: { p_local: string; p_login: string }
        Returns: string
      }
      phone_unlink: { Args: Record<PropertyKey, never>; Returns: undefined }
      photo_ok: { Args: { p_url: string }; Returns: boolean }
      place_issue: {
        Args: { p_city: number; p_lat: number; p_lng: number }
        Returns: string
      }
      plan_cancel_trial: { Args: { p_shop: string }; Returns: undefined }
      plan_change_quote: {
        Args: { p_cycle: string; p_plan: string; p_shop: string }
        Returns: Json
      }
      plan_checkout: {
        Args: {
          p_approved: boolean
          p_auto_renew: boolean
          p_cycle: string
          p_key: string
          p_plan: string
          p_shop: string
        }
        Returns: string
      }
      plan_end_reminders_tick: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      plan_feature_keys: { Args: Record<PropertyKey, never>; Returns: string[] }
      plan_for_shop: {
        Args: { p_plan: string; p_shop: string }
        Returns: {
          active: boolean
          branch_usd: number | null
          color: string | null
          description: string | null
          discount_pct: number
          features: string[]
          icon: string | null
          key: string
          max_chairs: number | null
          max_staff: number | null
          mode: string
          monthly_tickets: number | null
          name: string
          name_en: string | null
          public_listing: boolean
          public_offer: boolean
          referral_rewards: boolean
          signup_hidden: boolean
          sort: number
          tier: number | null
          usd: number
        }
        SetofOptions: {
          from: "*"
          to: "plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      plan_invoice: { Args: { p_invoice: string }; Returns: Json }
      plan_order: {
        Args: {
          p_coupon?: string
          p_cycle: string
          p_method: string
          p_plan: string
          p_shop: string
        }
        Returns: Json
      }
      plan_order_cancel: { Args: { p_shop: string }; Returns: undefined }
      plan_order_with_provider: {
        Args: {
          p_coupon: string
          p_cycle: string
          p_method: string
          p_online: boolean
          p_plan: string
          p_shop: string
        }
        Returns: Json
      }
      plan_payment_history: {
        Args: { p_before?: string; p_limit?: number; p_shop: string }
        Returns: Json
      }
      plan_payment_sent: {
        Args: { p_invoice: string; p_payer: string; p_ref: string }
        Returns: undefined
      }
      plan_quote: { Args: { p_cycle: string; p_plan: string }; Returns: Json }
      plan_quote_for: {
        Args: { p_cycle: string; p_plan: string; p_shop: string }
        Returns: Json
      }
      plan_set_auto_renew: {
        Args: { p_approved?: boolean; p_on: boolean; p_shop: string }
        Returns: undefined
      }
      plan_status: { Args: { p_shop: string }; Returns: Json }
      plan_worker_count: { Args: { p_shop: string }; Returns: number }
      plans_public: { Args: { p_shop?: string }; Returns: Json }
      platform_aal_ok: { Args: Record<PropertyKey, never>; Returns: boolean }
      platform_can: {
        Args: { p_perm: string; p_sensitive?: boolean }
        Returns: boolean
      }
      platform_custom_permissions: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      platform_ledger_day: {
        Args: { p_day: string; p_request: string }
        Returns: string
      }
      platform_ledger_post: {
        Args: {
          p_day: string
          p_kind: string
          p_lines: Json
          p_memo?: string
          p_reason?: string
          p_request?: string
          p_reverses?: string
          p_source_id?: string
          p_source_type?: string
        }
        Returns: string
      }
      platform_me: { Args: Record<PropertyKey, never>; Returns: Json }
      platform_notices_tick: { Args: Record<PropertyKey, never>; Returns: undefined }
      platform_piasters: {
        Args: { p_amount: number; p_zero?: boolean }
        Returns: number
      }
      platform_recent_mfa: { Args: { p_minutes?: number }; Returns: boolean }
      platform_role: { Args: { p_user: string }; Returns: string }
      platform_role_perms: { Args: { p_role: string }; Returns: string[] }
      platform_treasury_route: { Args: { p_method: string }; Returns: string }
      platform_treasury_usable: { Args: { p_key: string }; Returns: string }
      pos_accounts: { Args: { p_shop: string }; Returns: Json }
      pos_collect: {
        Args: { p_amount?: number; p_pay?: string; p_receipt: string }
        Returns: Json
      }
      pos_edit: {
        Args: {
          p_discount?: number
          p_key: string
          p_lines: Json
          p_pay?: string
          p_payments?: Json
          p_reason?: string
          p_receipt: string
        }
        Returns: Json
      }
      pos_may_change: {
        Args: {
          r: Omit<
            Database["public"]["Tables"]["receipts"]["Row"],
            Database["public"]["Tables"]["receipts"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      pos_print_log: {
        Args: { p_kind?: string; p_receipt: string }
        Returns: number
      }
      pos_return: {
        Args: {
          p_lines: Json
          p_pay?: string
          p_reason?: string
          p_receipt: string
        }
        Returns: Json
      }
      pos_sell: {
        Args: {
          p_account?: string
          p_barber?: string
          p_customer?: string
          p_discount?: number
          p_key: string
          p_lines: Json
          p_name?: string
          p_note?: string
          p_pay?: string
          p_payments?: Json
          p_phone?: string
          p_promo?: string
          p_shop: string
          p_source?: string
          p_ticket?: string
          p_tip?: number
        }
        Returns: Json
      }
      pos_void: {
        Args: { p_reason?: string; p_receipt: string }
        Returns: Json
      }
      pull_next: { Args: { p_chair: string; p_now: string }; Returns: boolean }
      push_claim: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          body: string
          claimed_at: string | null
          created_at: string
          failed_at: string | null
          id: number
          kind: string
          notice_id: string | null
          reached_at: string | null
          sent_at: string | null
          shop_id: string | null
          title: string
          url: string | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "notifications"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      push_endpoint_ok: { Args: { p: string }; Returns: boolean }
      push_finish: {
        Args: { p_failed: number[]; p_sent: number[] }
        Returns: undefined
      }
      push_flush_call: { Args: Record<PropertyKey, never>; Returns: undefined }
      push_reached: { Args: { p_ids: number[] }; Returns: undefined }
      push_subscribe: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string }
        Returns: undefined
      }
      push_unsubscribe: { Args: { p_endpoint: string }; Returns: undefined }
      quota_addon_cancel: { Args: { p_shop: string }; Returns: undefined }
      quota_addon_order: {
        Args: { p_method: string; p_quantity: number; p_shop: string }
        Returns: Json
      }
      quota_addon_status: { Args: { p_shop: string }; Returns: Json }
      rate_cleanup: { Args: Record<PropertyKey, never>; Returns: undefined }
      rate_take: {
        Args: { p_key: string; p_max: number; p_window_sec: number }
        Returns: boolean
      }
      rate_visit: {
        Args: {
          p_comment?: string
          p_stars: number
          p_tags?: string[]
          p_ticket: string
        }
        Returns: undefined
      }
      rebook_tick: { Args: Record<PropertyKey, never>; Returns: number }
      recovery_email_remove: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      referral_available: { Args: { p_shop: string }; Returns: number }
      referral_claim: { Args: { p_shop: string }; Returns: boolean }
      referral_claim_code: { Args: { p_code: string }; Returns: Json }
      referral_invitee_months: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      referral_milestones: { Args: { p_shop: string }; Returns: undefined }
      referral_qualified: { Args: { p_shop: string }; Returns: number }
      refresh_shop_counts: { Args: { p_shop: string }; Returns: undefined }
      register_owner:
        | {
            Args: {
              p_area: string
              p_lat: number
              p_lng: number
              p_name: string
              p_phone: string
              p_shop_name: string
            }
            Returns: string
          }
        | {
            Args: {
              p_area: string
              p_barbers: string[]
              p_hours: string
              p_lat: number
              p_lng: number
              p_name: string
              p_phone: string
              p_prices: Json
              p_shop_name: string
            }
            Returns: string
          }
      register_shop: {
        Args: {
          p_accuracy?: number
          p_address: string
          p_city: number
          p_confirm_far?: boolean
          p_lat: number
          p_lng: number
          p_name: string
          p_phone: string
          p_shop_name: string
          p_source: string
        }
        Returns: Json
      }
      request_fits: {
        Args: { p_at: string; p_request: string; p_shop: string }
        Returns: boolean
      }
      request_shop_join: {
        Args: { p_code: string; p_name: string; p_phone: string }
        Returns: Json
      }
      requests_tick: { Args: Record<PropertyKey, never>; Returns: number }
      require_downgrade_staff_limit: {
        Args: { p_invoice?: string; p_plan: string; p_shop: string }
        Returns: undefined
      }
      require_feature: {
        Args: { p_feature: string; p_shop: string }
        Returns: undefined
      }
      require_live_session: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      require_owner: { Args: { p_shop: string }; Returns: undefined }
      require_same_business: {
        Args: { p_from: string; p_to: string }
        Returns: string
      }
      require_shop_perm: {
        Args: { p_perm: string; p_shop: string }
        Returns: undefined
      }
      require_staff: { Args: { p_shop: string }; Returns: undefined }
      require_tier: {
        Args: { p_shop: string; p_tier: number }
        Returns: undefined
      }
      require_user: { Args: Record<PropertyKey, never>; Returns: string }
      reserve_booking_number: {
        Args: { p_day: string; p_shop: string }
        Returns: number
      }
      safety_action: {
        Args: { p_block?: boolean; p_id: string; p_kind: string }
        Returns: undefined
      }
      safety_filter: { Args: { p_text: string }; Returns: undefined }
      safety_visible: {
        Args: { p_author: string; p_id: string; p_kind: string }
        Returns: boolean
      }
      session_alive: { Args: Record<PropertyKey, never>; Returns: boolean }
      set_my_account_type: { Args: { p_role: string }; Returns: string }
      set_request_style: {
        Args: { p_items: Json; p_request: string }
        Returns: undefined
      }
      settings_save: { Args: { p_prefs: Json }; Returns: Json }
      settle_invoice: {
        Args: { p_invoice: string; p_ok: boolean; p_provider_ref?: string }
        Returns: undefined
      }
      settle_shop: {
        Args: { p_now: string; p_shop: string }
        Returns: undefined
      }
      shop_accepted: { Args: { p_shop: string }; Returns: Json }
      shop_add_walk_in: {
        Args: {
          p_name?: string
          p_pref_chair?: string
          p_services: string[]
          p_shop: string
        }
        Returns: string
      }
      shop_apply_referral: {
        Args: { p_code: string; p_shop: string }
        Returns: string
      }
      shop_approval_info: { Args: { p_shop: string }; Returns: Json }
      shop_approval_issue: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["shops"]["Row"],
            Database["public"]["Tables"]["shops"]["ComputedFields"]
          >
        }
        Returns: string
      }
      shop_arrived: { Args: { p_chair: string }; Returns: undefined }
      shop_audit_log: {
        Args: { p_before?: number; p_limit?: number; p_shop: string }
        Returns: Json
      }
      shop_auto_close_set: {
        Args: { p_on: boolean; p_shop: string }
        Returns: undefined
      }
      shop_barber_report: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_barbers: { Args: { p_shop: string }; Returns: Json }
      shop_billing: { Args: { p_shop: string }; Returns: Json }
      shop_block_request: { Args: { p_request: string }; Returns: undefined }
      shop_blocked_customers: { Args: { p_shop: string }; Returns: Json }
      shop_book_window: { Args: { p_shop: string }; Returns: Json }
      shop_bookable: { Args: { p_shop: string }; Returns: boolean }
      shop_booking_contact_visible: {
        Args: { p_shop: string; p_visible?: boolean }
        Returns: boolean
      }
      shop_bookings_pause: {
        Args: { p_minutes: number; p_shop: string }
        Returns: string
      }
      shop_bookings_paused: { Args: { p_shop: string }; Returns: boolean }
      shop_branches: { Args: { p_shop: string }; Returns: Json }
      shop_breaks_get: { Args: { p_shop: string }; Returns: Json }
      shop_breaks_set: {
        Args: { p_breaks: Json; p_shop: string }
        Returns: undefined
      }
      shop_bundle_delete: { Args: { p_id: string }; Returns: undefined }
      shop_bundle_save: {
        Args: {
          p_active?: boolean
          p_id: string
          p_name: string
          p_price: number
          p_services: string[]
          p_shop: string
        }
        Returns: string
      }
      shop_calendar: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_call_simple: { Args: { p_ticket: string }; Returns: undefined }
      shop_can: { Args: { p_perm: string; p_shop: string }; Returns: boolean }
      shop_catalog_save: {
        Args: {
          p_active: boolean
          p_barcode: string
          p_category: string
          p_cost: number
          p_description: string
          p_id: string
          p_kind: string
          p_low_stock: number
          p_name: string
          p_opening_stock: number
          p_pack: number
          p_photo: string
          p_price: number
          p_request: string
          p_shop: string
          p_track_stock: boolean
          p_unit: string
        }
        Returns: Json
      }
      shop_catalog_save_variant: {
        Args: {
          p_active: boolean
          p_barcode: string
          p_category: string
          p_cost: number
          p_description: string
          p_id: string
          p_kind: string
          p_low_stock: number
          p_name: string
          p_opening_stock: number
          p_pack: number
          p_photo: string
          p_price: number
          p_request: string
          p_shop: string
          p_track_stock: boolean
          p_unit: string
          p_variant: string
        }
        Returns: Json
      }
      shop_chair_fixed: {
        Args: { p_chair: string; p_fixed: boolean }
        Returns: undefined
      }
      shop_chair_label: {
        Args: { p_chair: string; p_label: string }
        Returns: undefined
      }
      shop_chair_move: {
        Args: { p_chair: string; p_dir: number }
        Returns: undefined
      }
      shop_chair_seat: {
        Args: { p_chair: string; p_seat: string }
        Returns: undefined
      }
      shop_chair_state: {
        Args: { p_chair: string; p_state: string }
        Returns: undefined
      }
      shop_choose_arrival_services: {
        Args: { p_services: string[]; p_ticket: string }
        Returns: undefined
      }
      shop_choose_tier: {
        Args: { p_plan: string; p_shop: string }
        Returns: undefined
      }
      shop_close_ticket: {
        Args: { p_outcome: string; p_ticket: string }
        Returns: undefined
      }
      shop_confirm_payment: {
        Args: { p_amount: number; p_method: string; p_ticket: string }
        Returns: undefined
      }
      shop_custom_get: { Args: { p_shop: string }; Returns: Json }
      shop_custom_permissions: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      shop_custom_role_delete: { Args: { p_id: string }; Returns: undefined }
      shop_custom_role_save: {
        Args: {
          p_id: string
          p_name: string
          p_perms: string[]
          p_shop: string
        }
        Returns: string
      }
      shop_custom_services: { Args: { p_shop: string }; Returns: Json }
      shop_custom_set: {
        Args: { p_hide: string[]; p_receipt_note: string; p_shop: string }
        Returns: undefined
      }
      shop_customer_duplicates: { Args: { p_shop: string }; Returns: Json }
      shop_customer_get: { Args: { p_customer: string }; Returns: Json }
      shop_customer_merge: {
        Args: { p_confirm?: boolean; p_drop: string; p_keep: string }
        Returns: Json
      }
      shop_customer_merge_preview: {
        Args: { p_drop: string; p_keep: string }
        Returns: Json
      }
      shop_customer_save: {
        Args: {
          p_id: string
          p_name: string
          p_notes?: string
          p_phone?: string
          p_shop: string
        }
        Returns: Json
      }
      shop_customer_search: {
        Args: { p_q?: string; p_shop: string; p_tag?: string }
        Returns: Json
      }
      shop_customer_slots: {
        Args: {
          p_day: string
          p_minutes: number[]
          p_shop: string
          p_workers: string[]
        }
        Returns: Json
      }
      shop_customer_tags_set: {
        Args: { p_customer: string; p_tags: string[] }
        Returns: Json
      }
      shop_dashboard: { Args: { p_shop: string }; Returns: Json }
      shop_debts: { Args: { p_shop: string }; Returns: Json }
      shop_desk_book: {
        Args: {
          p_at?: string
          p_name: string
          p_phone: string
          p_pref_chair?: string
          p_services: string[]
          p_shop: string
        }
        Returns: Json
      }
      shop_desk_book_retryable: {
        Args: {
          p_at?: string
          p_name: string
          p_phone: string
          p_pref_chair?: string
          p_request_id: string
          p_services: string[]
          p_shop: string
        }
        Returns: Json
      }
      shop_desk_info: { Args: { p_shop: string }; Returns: Json }
      shop_edit: {
        Args: {
          p_area?: string
          p_hours?: string
          p_name?: string
          p_offer?: string
          p_prices?: Json
          p_shop: string
        }
        Returns: undefined
      }
      shop_entitlements: { Args: { p_shop: string }; Returns: Json }
      shop_estimate: {
        Args: { p_now?: string; p_shop: string }
        Returns: {
          chair_id: string
          start_min: number
          ticket_id: string
        }[]
      }
      shop_expense_add: {
        Args: {
          p_amount: number
          p_category: string
          p_day?: string
          p_note?: string
          p_shop: string
        }
        Returns: string
      }
      shop_expense_delete: { Args: { p_expense: string }; Returns: undefined }
      shop_expense_update: {
        Args: {
          p_amount: number
          p_category: string
          p_expense: string
          p_note?: string
        }
        Returns: undefined
      }
      shop_expenses_list: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_extras: { Args: { p_shop: string }; Returns: Json }
      shop_finish: { Args: { p_chair: string }; Returns: undefined }
      shop_has: {
        Args: { p_feature: string; p_shop: string }
        Returns: boolean
      }
      shop_home_cards_order_set: {
        Args: { p_order: string[]; p_shop: string }
        Returns: string[]
      }
      shop_home_cards_set: {
        Args: { p_hide: string[]; p_shop: string }
        Returns: string[]
      }
      shop_home_modules_set: {
        Args: { p_hide: string[]; p_order: string[]; p_shop: string }
        Returns: Json
      }
      shop_home_numbers: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_home_price_get: { Args: { p_shop: string }; Returns: number }
      shop_home_price_set: {
        Args: { p_price: number; p_shop: string }
        Returns: undefined
      }
      shop_home_status: { Args: { p_shop: string }; Returns: Json }
      shop_hours_get: { Args: { p_shop: string }; Returns: Json }
      shop_hours_set: {
        Args: { p_hours: Json; p_shop: string }
        Returns: undefined
      }
      shop_hours_text: { Args: { p_shop: string }; Returns: string }
      shop_invite_code: { Args: { p_shop: string }; Returns: string }
      shop_invite_info: { Args: { p_shop: string }; Returns: Json }
      shop_invite_open: { Args: { p_token: string }; Returns: Json }
      shop_invite_reset: { Args: { p_shop: string }; Returns: string }
      shop_invite_reward: {
        Args: {
          p_invoice: Omit<
            Database["public"]["Tables"]["invoices"]["Row"],
            Database["public"]["Tables"]["invoices"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      shop_invoice: { Args: { p_receipt: string }; Returns: Json }
      shop_invoices: {
        Args: { p_from: string; p_q?: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_item_add_expiry: {
        Args: { p_expires_on: string; p_item: string; p_qty: number }
        Returns: undefined
      }
      shop_item_by_barcode: {
        Args: { p_code: string; p_shop: string }
        Returns: Json
      }
      shop_item_list: {
        Args: { p_kind?: string; p_shop: string }
        Returns: Json
      }
      shop_item_moves: { Args: { p_item: string }; Returns: Json }
      shop_item_save: {
        Args: {
          p_active?: boolean
          p_category?: string
          p_cost?: number
          p_description?: string
          p_id: string
          p_kind: string
          p_low_stock?: number
          p_name: string
          p_opening_stock?: number
          p_photo?: string
          p_price: number
          p_shop: string
          p_track_stock?: boolean
        }
        Returns: Json
      }
      shop_item_set_barcode: {
        Args: { p_code: string; p_item: string }
        Returns: Json
      }
      shop_item_stock: {
        Args: {
          p_delta: number
          p_item: string
          p_note?: string
          p_reason?: string
        }
        Returns: Json
      }
      shop_join_decide: {
        Args: {
          p_accept: boolean
          p_chair?: string
          p_request: string
          p_shop: string
        }
        Returns: undefined
      }
      shop_join_pending: { Args: { p_shop: string }; Returns: Json }
      shop_landing_show: {
        Args: { p_on?: boolean; p_shop: string }
        Returns: boolean
      }
      shop_listed: { Args: { p_shop: string }; Returns: boolean }
      shop_loyalty: { Args: { p_shop: string }; Returns: Json }
      shop_loyalty_config: {
        Args: {
          p_every: number
          p_reward: string
          p_shop: string
          p_value: number
        }
        Returns: Json
      }
      shop_max_wait_get: { Args: { p_shop: string }; Returns: number }
      shop_max_wait_set: {
        Args: { p_min: number; p_shop: string }
        Returns: undefined
      }
      shop_mode: { Args: { p_shop: string }; Returns: string }
      shop_my_access: { Args: { p_shop: string }; Returns: Json }
      shop_next_open: {
        Args: { p_at?: string; p_shop: string }
        Returns: string
      }
      shop_no_show: { Args: { p_chair: string }; Returns: undefined }
      shop_offer_audience: { Args: { p_shop: string }; Returns: number }
      shop_offer_send: {
        Args: { p_body: string; p_shop: string; p_title: string }
        Returns: number
      }
      shop_offers: { Args: { p_shop: string }; Returns: Json }
      shop_open_at: { Args: { p_at: string; p_shop: string }; Returns: boolean }
      shop_open_items: { Args: { p_shop: string }; Returns: Json }
      shop_option_delete: { Args: { p_id: string }; Returns: undefined }
      shop_option_save: {
        Args: {
          p_active?: boolean
          p_id: string
          p_key: string
          p_name: string
          p_price: number
          p_shop: string
        }
        Returns: string
      }
      shop_page_boot: { Args: { p_shop: string }; Returns: Json }
      shop_plan: {
        Args: { p_shop: string }
        Returns: {
          active: boolean
          branch_usd: number | null
          color: string | null
          description: string | null
          discount_pct: number
          features: string[]
          icon: string | null
          key: string
          max_chairs: number | null
          max_staff: number | null
          mode: string
          monthly_tickets: number | null
          name: string
          name_en: string | null
          public_listing: boolean
          public_offer: boolean
          referral_rewards: boolean
          signup_hidden: boolean
          sort: number
          tier: number | null
          usd: number
        }
        SetofOptions: {
          from: "*"
          to: "plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      shop_promo_save: {
        Args: {
          p_code: string
          p_expires: string
          p_kind: string
          p_max_uses?: number
          p_shop: string
          p_value: number
        }
        Returns: Json
      }
      shop_promo_set_active: {
        Args: { p_active: boolean; p_code: string; p_shop: string }
        Returns: undefined
      }
      shop_promos_list: { Args: { p_shop: string }; Returns: Json }
      shop_propose_time: {
        Args: { p_at: string; p_request: string }
        Returns: Json
      }
      shop_public: { Args: { p_slug: string }; Returns: Json }
      shop_queue_cancel: {
        Args: { p_reason: string; p_ticket: string }
        Returns: undefined
      }
      shop_queue_move: {
        Args: { p_chair: string; p_ticket: string }
        Returns: undefined
      }
      shop_queue_reorder: {
        Args: { p_before: string; p_ticket: string }
        Returns: undefined
      }
      shop_queue_skip: { Args: { p_ticket: string }; Returns: undefined }
      shop_queue_state: { Args: { p_shop: string }; Returns: Json }
      shop_rating_recount: { Args: { p_shop: string }; Returns: undefined }
      shop_receipt_create: {
        Args: {
          p_barber?: string
          p_discount?: number
          p_items: Json
          p_name?: string
          p_note?: string
          p_pay?: string
          p_phone?: string
          p_shop: string
          p_source: string
          p_ticket?: string
        }
        Returns: Json
      }
      shop_receipt_delete: { Args: { p_receipt: string }; Returns: undefined }
      shop_receipts: { Args: { p_day?: string; p_shop: string }; Returns: Json }
      shop_recent_booking_chats: { Args: { p_shop: string }; Returns: Json }
      shop_record_archive: {
        Args: { p_page?: number; p_section: string; p_shop: string }
        Returns: Json
      }
      shop_referral_code: { Args: { p_shop: string }; Returns: string }
      shop_referrals: { Args: { p_shop: string }; Returns: Json }
      shop_remove: { Args: { p_ticket: string }; Returns: undefined }
      shop_report: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_request_history: {
        Args: {
          p_barber?: string
          p_before?: string
          p_before_id?: string
          p_days?: number
          p_query?: string
          p_service?: string
          p_shop: string
          p_statuses?: string[]
        }
        Returns: Json
      }
      shop_request_log: {
        Args: { p_days?: number; p_shop: string }
        Returns: Json
      }
      shop_requests: { Args: { p_shop: string }; Returns: Json }
      shop_respond: {
        Args: { p_accept: boolean; p_reason?: string; p_request: string }
        Returns: Json
      }
      shop_resubmit: {
        Args: { p_note: string; p_shop: string }
        Returns: undefined
      }
      shop_review_list: { Args: { p_shop: string }; Returns: Json }
      shop_review_reply: {
        Args: { p_reply: string; p_ticket: string }
        Returns: undefined
      }
      shop_reviews: {
        Args: { p_limit?: number; p_shop: string; p_sort?: string }
        Returns: Json
      }
      shop_reward_grant: {
        Args: {
          p_kind: string
          p_months: number
          p_note: string
          p_ref: string
          p_shop: string
        }
        Returns: undefined
      }
      shop_rewards_apply: { Args: { p_shop: string }; Returns: number }
      shop_role: { Args: { p_shop: string }; Returns: string }
      shop_role_perms: { Args: { p_role: string }; Returns: string[] }
      shop_sales_report: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: Json
      }
      shop_search: { Args: { p_q: string; p_shop: string }; Returns: Json }
      shop_service_add: {
        Args: {
          p_duration: number
          p_name: string
          p_price: number
          p_shop: string
        }
        Returns: string
      }
      shop_service_category_set: {
        Args: { p_category: string; p_key: string; p_shop: string }
        Returns: string
      }
      shop_service_configure: {
        Args: {
          p_active: boolean
          p_description: string
          p_duration: number
          p_key: string
          p_name: string
          p_photo: string
          p_price: number
          p_shop: string
        }
        Returns: undefined
      }
      shop_service_cost_set: {
        Args: { p_cost: number; p_key: string; p_shop: string }
        Returns: undefined
      }
      shop_service_costs_get: { Args: { p_shop: string }; Returns: Json }
      shop_service_list: { Args: { p_shop: string }; Returns: Json }
      shop_service_minutes: {
        Args: { p_key: string; p_minutes: number; p_shop: string }
        Returns: undefined
      }
      shop_service_minutes_batch: {
        Args: { p_items: Json; p_shop: string }
        Returns: undefined
      }
      shop_service_remove: {
        Args: { p_key: string; p_shop: string }
        Returns: undefined
      }
      shop_service_save: {
        Args: {
          p_active?: boolean
          p_description?: string
          p_duration?: number
          p_key: string
          p_photo?: string
          p_price: number
          p_shop: string
        }
        Returns: undefined
      }
      shop_services_configure_batch: {
        Args: { p_items: Json; p_shop: string }
        Returns: undefined
      }
      shop_set_auto_accept: {
        Args: { p_on: boolean; p_shop: string }
        Returns: undefined
      }
      shop_set_book_window: {
        Args: { p_ahead_days: number; p_lead_min: number; p_shop: string }
        Returns: Json
      }
      shop_set_contact_location: {
        Args: { p_lat: number; p_lng: number; p_phone: string; p_shop: string }
        Returns: undefined
      }
      shop_set_home: {
        Args: { p_on: boolean; p_radius?: number; p_shop: string }
        Returns: undefined
      }
      shop_set_logo: {
        Args: { p_shop: string; p_url: string }
        Returns: undefined
      }
      shop_set_loyalty: {
        Args: { p_on: boolean; p_shop: string }
        Returns: undefined
      }
      shop_set_pay: {
        Args: {
          p_card_pos: boolean
          p_instapay: string
          p_shop: string
          p_vodafone: string
        }
        Returns: undefined
      }
      shop_set_photos: {
        Args: { p_photos: string[]; p_shop: string }
        Returns: undefined
      }
      shop_set_place:
        | {
            Args: {
              p_accuracy?: number
              p_address: string
              p_city: number
              p_confirm_far?: boolean
              p_lat: number
              p_lng: number
              p_shop: string
              p_source: string
            }
            Returns: string
          }
        | { Args: { p_place_id: string; p_shop: string }; Returns: undefined }
      shop_set_signup_source: {
        Args: { p_shop: string; p_source: Json }
        Returns: undefined
      }
      shop_setup_dismiss: { Args: { p_shop: string }; Returns: undefined }
      shop_setup_get: { Args: { p_shop: string }; Returns: Json }
      shop_slots: {
        Args: { p_day: string; p_minutes?: number; p_shop: string }
        Returns: Json
      }
      shop_special_days_clear: {
        Args: { p_from: string; p_shop: string; p_to: string }
        Returns: undefined
      }
      shop_special_days_get: { Args: { p_shop: string }; Returns: Json }
      shop_special_days_set: {
        Args: {
          p_closed: boolean
          p_closes?: string
          p_from: string
          p_label?: string
          p_opens?: string
          p_shop: string
          p_to: string
        }
        Returns: undefined
      }
      shop_start_next: { Args: { p_chair: string }; Returns: undefined }
      shop_state: { Args: { p_shop: string }; Returns: Json }
      shop_stock_entry: {
        Args: {
          p_action: string
          p_expected_pack: number
          p_expected_stock: number
          p_item: string
          p_packs: boolean
          p_qty: number
          p_request: string
        }
        Returns: Json
      }
      shop_support_active: { Args: { p_shop: string }; Returns: Json }
      shop_support_end_mine: { Args: { p_shop: string }; Returns: number }
      shop_team: { Args: { p_shop: string }; Returns: Json }
      shop_team_add: {
        Args: { p_name: string; p_shop: string }
        Returns: string
      }
      shop_team_set: {
        Args: {
          p_chair: string
          p_commission: number
          p_custom_role?: string
          p_role: string
        }
        Returns: undefined
      }
      shop_team_unlink: { Args: { p_chair: string }; Returns: undefined }
      shop_tier: { Args: { p_shop: string }; Returns: number }
      shop_toggle_break: { Args: { p_chair: string }; Returns: undefined }
      shop_unbilled_history: {
        Args: { p_before?: string; p_before_id?: string; p_shop: string }
        Returns: Json
      }
      shop_unblock_customer: {
        Args: { p_customer: string; p_shop: string }
        Returns: undefined
      }
      shop_update: {
        Args: {
          p_auto_advance?: boolean
          p_grace?: number
          p_is_open?: boolean
          p_offer?: string
          p_photos?: string[]
          p_shop: string
        }
        Returns: undefined
      }
      shop_visible: { Args: { p_shop: string }; Returns: boolean }
      shop_worker_price_set: {
        Args: { p_chair: string; p_key: string; p_price: number }
        Returns: undefined
      }
      shop_worker_prices: { Args: { p_shop: string }; Returns: Json }
      shops_hours_tick: { Args: Record<PropertyKey, never>; Returns: number }
      shops_search: {
        Args: {
          p_city?: number
          p_governorate?: string
          p_lat?: number
          p_limit?: number
          p_lng?: number
          p_offset?: number
          p_q?: string
          p_radius_km?: number
          p_service?: string
        }
        Returns: Json
      }
      sign_out_session: { Args: { p_session: string }; Returns: undefined }
      slot_of: { Args: { p_at: string }; Returns: string }
      slot_taken: { Args: { p_shop: string; p_slot: string }; Returns: number }
      open_now_count: { Args: { p_kind: string }; Returns: undefined }
      site_visit_count: { Args: { p_device: string; p_first: boolean; p_source: string }; Returns: undefined }
      staff_advance_decide: {
        Args: {
          p_account?: string
          p_note?: string
          p_ok: boolean
          p_req: string
        }
        Returns: undefined
      }
      staff_advance_requests_list: { Args: { p_shop: string }; Returns: Json }
      staff_attendance_fix: {
        Args: {
          p_attendance?: string
          p_chair: string
          p_in: string
          p_out: string
          p_reason: string
        }
        Returns: undefined
      }
      staff_attendance_report: {
        Args: { p_month: string; p_shop: string }
        Returns: Json
      }
      staff_chair: {
        Args: { p_chair: string }
        Returns: {
          barber_name: string
          commission_pct: number
          custom_role_id: string | null
          ends_at: string | null
          fixed_seat: boolean
          grace_until: string | null
          id: string
          label: string | null
          off_reason: string | null
          position: number
          profile_id: string | null
          role: string
          seat: string | null
          seat_day: string | null
          shop_id: string
          status: string
          ticket_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "chairs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_check: { Args: { p_in: boolean; p_shop: string }; Returns: Json }
      staff_leave_add: {
        Args: {
          p_chair: string
          p_from: string
          p_kind: string
          p_note?: string
          p_to: string
        }
        Returns: string
      }
      staff_leave_decide: {
        Args: { p_leave: string; p_note?: string; p_ok: boolean }
        Returns: undefined
      }
      staff_me: { Args: { p_shop: string }; Returns: Json }
      staff_me_pay: {
        Args: { p_month?: string; p_shop: string }
        Returns: Json
      }
      staff_payslips_list: { Args: { p_chair: string }; Returns: Json }
      staff_request_advance: {
        Args: { p_amount: number; p_note?: string; p_shop: string }
        Returns: string
      }
      staff_request_leave: {
        Args: {
          p_from: string
          p_kind: string
          p_note?: string
          p_shop: string
          p_to: string
        }
        Returns: string
      }
      staff_schedule_set: {
        Args: { p_chair: string; p_days: Json }
        Returns: Json
      }
      start_service: {
        Args: { p_chair: string; p_now: string; p_ticket: string }
        Returns: undefined
      }
      stock_count_decide: {
        Args: { p_approve: boolean; p_count: string }
        Returns: Json
      }
      stock_count_get: { Args: { p_shop: string }; Returns: Json }
      stock_count_json: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["stock_counts"]["Row"],
            Database["public"]["Tables"]["stock_counts"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      stock_count_set: {
        Args: { p_count: string; p_counted: number; p_item: string }
        Returns: Json
      }
      stock_count_start: {
        Args: { p_note?: string; p_shop: string }
        Returns: Json
      }
      stock_count_submit: { Args: { p_count: string }; Returns: Json }
      sub_state: { Args: { p_now?: string; p_shop: string }; Returns: string }
      submit_subscription_transfer: {
        Args: {
          p_image: string
          p_invoice: string
          p_mime: string
          p_payer: string
          p_ref: string
        }
        Returns: undefined
      }
      submit_subscription_transfer_to: {
        Args: {
          p_image: string
          p_invoice: string
          p_mime: string
          p_payer: string
          p_ref: string
          p_to: string
        }
        Returns: undefined
      }
      support_can_rate: { Args: { p_ticket: string }; Returns: boolean }
      support_contacts: { Args: Record<PropertyKey, never>; Returns: Json }
      support_requester_shop: { Args: { p_user: string }; Returns: Json }
      support_ticket_create: {
        Args: { p_body: string; p_key: string; p_subject: string }
        Returns: string
      }
      support_ticket_list: {
        Args: {
          p_before_at?: string
          p_before_id?: string
          p_staff?: boolean
          p_status?: string
        }
        Returns: Json
      }
      support_ticket_rate: {
        Args: { p_rating: number; p_ticket: string }
        Returns: undefined
      }
      support_ticket_read: { Args: { p_ticket: string }; Returns: Json }
      support_ticket_reply: {
        Args: { p_body: string; p_key: string; p_ticket: string }
        Returns: undefined
      }
      support_ticket_set_status: {
        Args: { p_status: string; p_ticket: string }
        Returns: undefined
      }
      svc_minutes: { Args: { p_key: string; p_shop: string }; Returns: number }
      svc_offered: { Args: { p_key: string; p_shop: string }; Returns: boolean }
      svc_price: {
        Args: {
          p_key: string
          p_shop: Omit<
            Database["public"]["Tables"]["shops"]["Row"],
            Database["public"]["Tables"]["shops"]["ComputedFields"]
          >
        }
        Returns: number
      }
      svc_price_for: {
        Args: {
          p_chair: string
          p_key: string
          p_shop: Omit<
            Database["public"]["Tables"]["shops"]["Row"],
            Database["public"]["Tables"]["shops"]["ComputedFields"]
          >
        }
        Returns: number
      }
      take_tickets: {
        Args: { p_n: number; p_now?: string; p_shop: string }
        Returns: string
      }
      terms_required: { Args: Record<PropertyKey, never>; Returns: Json }
      tick: { Args: Record<PropertyKey, never>; Returns: number }
      ticket_limit: {
        Args: { p_now?: string; p_shop: string }
        Returns: number
      }
      transfer_receipts_purge: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      visits_at: {
        Args: { p_customer: string; p_shop: string }
        Returns: number
      }
      whoami: { Args: Record<PropertyKey, never>; Returns: Json }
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
