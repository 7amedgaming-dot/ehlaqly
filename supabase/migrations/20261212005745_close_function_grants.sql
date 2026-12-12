-- security: close function grants (refactor plan PR 1, audit 2026-12-11)
--
-- 1. The old 9-argument register_owner skips every check added in 20261212000332 (phone format, lat/lng range,
--    name length, the 10-minute lock). Only the 6-argument version calls it, as definer, so nobody else needs it.
-- 2. Every function the app calls by name keeps exactly the roles that can run it today, now as an explicit grant.
-- 3. New functions start closed: Supabase's default privileges granted execute to anon and authenticated on every
--    new function. From now on a migration that adds a function the browser calls must grant it by name.
-- 4. sub_state, ticket_limit, plan_quote_for and slot_taken told anyone any shop's plan state, quota and load.
--    The app never calls them directly (other definer functions do), so they close to the browser.
-- 5. faq_miss is open to visitors: a cap per user / IP on top of the daily total.

-- ============================================================ 1. old register_owner
revoke all on function register_owner(text, text, text, text, double precision, double precision, text, text[], jsonb)
  from public, anon, authenticated;

-- ============================================================ 4. plan state, quota and load
revoke all on function sub_state(uuid, timestamptz) from public, anon, authenticated;
revoke all on function ticket_limit(uuid, timestamptz) from public, anon, authenticated;
revoke all on function plan_quote_for(uuid, text, text) from public, anon, authenticated;
revoke all on function slot_taken(uuid, timestamptz) from public, anon, authenticated;

-- ============================================================ 2. explicit grants for what the app calls
-- The names `call('…')` / `.rpc('…')` use in src/ (every overload). A role gets the grant only if it can run the
-- function today, so nothing that was closed opens.
do $$
declare f regprocedure; r text;
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then return; end if;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype and p.proname = any (array[
  'acc_account_save', 'acc_category_save', 'acc_close_period', 'acc_consolidated', 'acc_day_report',
  'acc_expense_add', 'acc_expense_attach', 'acc_expense_review', 'acc_ledger_list', 'acc_overview',
  'acc_payslip_approve', 'acc_payslip_pay', 'acc_periods', 'acc_po_cancel', 'acc_po_create', 'acc_po_receive',
  'acc_purchase_attach', 'acc_purchase_receive', 'acc_purchase_return', 'acc_purchase_void', 'acc_receipt_set',
  'acc_recurring_save', 'acc_reopen_period', 'acc_report', 'acc_set_credit_limit', 'acc_set_discount_limit',
  'acc_settings_get', 'acc_settings_set', 'acc_shift_close', 'acc_shift_open', 'acc_shift_reopen',
  'acc_shift_report', 'acc_shifts_list', 'acc_staff_advance_plan', 'acc_staff_final_settlement', 'acc_staff_list',
  'acc_staff_move', 'acc_staff_move_void', 'acc_staff_pay_set', 'acc_staff_profile_set', 'acc_staff_profiles',
  'acc_staff_set', 'acc_supplier_pay', 'acc_supplier_save', 'acc_supplier_statement', 'acc_suppliers_list',
  'acc_transfer', 'acc_void', 'accept_terms', 'account_delete_due', 'account_deletion_cancel',
  'account_deletion_start', 'account_deletion_status', 'account_deletions_due', 'admin_account_detail',
  'admin_account_suspend', 'admin_accounts', 'admin_add_listing', 'admin_area_delete', 'admin_area_save',
  'admin_areas', 'admin_audit_actors', 'admin_audit_log', 'admin_banner_save', 'admin_banners',
  'admin_booking_cancel', 'admin_booking_comms', 'admin_booking_comms_set', 'admin_booking_comms_stats',
  'admin_booking_detail', 'admin_booking_reminder_retry', 'admin_booking_reminders', 'admin_booking_report',
  'admin_bookings', 'admin_books', 'admin_campaign_codes', 'admin_campaign_create', 'admin_campaign_issue',
  'admin_campaign_set_active', 'admin_campaigns', 'admin_config_history', 'admin_config_rollback',
  'admin_confirm_payment', 'admin_coupon_save', 'admin_coupon_set_active', 'admin_coupons', 'admin_crm_note_add',
  'admin_crm_notes', 'admin_crm_save', 'admin_crm_staff', 'admin_crm_templates', 'admin_custom_roles',
  'admin_customers', 'admin_deletion_requests', 'admin_end_temp', 'admin_expense_add', 'admin_expense_void',
  'admin_faq_delete', 'admin_faq_list', 'admin_faq_miss_handle', 'admin_faq_save', 'admin_flags', 'admin_geo',
  'admin_help_bot', 'admin_help_bot_set', 'admin_launch_offer', 'admin_listing', 'admin_listing_match_decide',
  'admin_listing_matches', 'admin_listing_requests', 'admin_listing_stats', 'admin_location_audit',
  'admin_location_log', 'admin_location_notify', 'admin_location_overview', 'admin_location_set', 'admin_manual_pay',
  'admin_mfa_require', 'admin_notice_cancel', 'admin_notice_schedule', 'admin_notice_template_save',
  'admin_payment_note', 'admin_payment_resubmit', 'admin_payment_summary', 'admin_pending_payments',
  'admin_pending_shops', 'admin_plan_changes', 'admin_plans', 'admin_platform_notices', 'admin_referral_overview',
  'admin_referral_settings', 'admin_refund_payment', 'admin_review_hide', 'admin_review_history',
  'admin_review_referral_reward', 'admin_review_shop', 'admin_reviews_search', 'admin_reward_refuse',
  'admin_safety_image', 'admin_safety_reports', 'admin_safety_resolve', 'admin_save_custom_role',
  'admin_schedule_featured', 'admin_search', 'admin_set_flag', 'admin_set_flag_rollout', 'admin_set_help_videos',
  'admin_set_invitee_reward', 'admin_set_launch_offer', 'admin_set_manual_pay', 'admin_set_pay_accounts',
  'admin_set_plan', 'admin_set_plan_details', 'admin_set_plan_features', 'admin_set_plan_limits',
  'admin_set_plan_order', 'admin_set_review_suggestions', 'admin_set_role', 'admin_set_support',
  'admin_set_terms_version', 'admin_set_verified', 'admin_shop_detail', 'admin_shop_edit_identity',
  'admin_shop_locations', 'admin_shop_plan_changes', 'admin_shop_support_end', 'admin_shop_support_history',
  'admin_shop_support_start', 'admin_shop_support_view', 'admin_shops', 'admin_staff_list',
  'admin_staff_session_end', 'admin_stats', 'admin_subscription_receipt', 'admin_support_canned',
  'admin_support_report', 'admin_ticket_detail', 'admin_ticket_note_add', 'admin_ticket_update', 'app_flags',
  'areas_live', 'areas_public', 'auth_email_of', 'auth_user_id_by_email', 'auth_user_unfinished', 'banners_now',
  'barber_profile_get', 'barber_profile_update', 'barber_public', 'book', 'booking_arrival', 'booking_chat_head',
  'booking_chat_images', 'booking_chat_list', 'booking_chat_seen', 'booking_chat_send', 'booking_late',
  'booking_share_create', 'booking_share_revoke', 'booking_share_view', 'booking_ticket_info', 'branch_create',
  'branch_fees_order', 'branch_manager_set', 'branch_move_stock', 'branch_move_worker', 'branch_set_status',
  'branch_transfer_log', 'branches_overview', 'cancel', 'claim_subscription_payment_emails', 'coupon_check',
  'customer_answer_proposal', 'desk_favorites_get', 'desk_favorites_set', 'ensure_profile', 'export_my_data',
  'faq_hit', 'faq_list', 'faq_miss', 'favorite_set', 'finish_subscription_payment_email', 'help_bot_enabled',
  'help_videos', 'inventory_expiry', 'inventory_valuation', 'item_presets_add', 'item_presets_list',
  'listing_request', 'login_owner', 'merge_guest_account', 'my_bookings', 'my_favorite_ids', 'my_favorites',
  'my_haircut_reminder', 'my_haircut_reminder_set', 'my_has_gmail', 'my_loyalty', 'my_recovery_email', 'my_review',
  'my_sessions', 'my_shop_join_requests', 'my_shops', 'my_sign_in_ways', 'my_terms_status', 'my_unrated',
  'nearby_listings', 'nearby_shops', 'pay_targets', 'paymob_bind_order', 'paymob_confirm_order',
  'paymob_create_order', 'phone_owner', 'phone_unlink', 'place_issue', 'plan_change_quote', 'plan_invoice',
  'plan_order', 'plan_order_cancel', 'plan_payment_history', 'plan_status', 'plans_public', 'platform_me',
  'pos_accounts', 'pos_collect', 'pos_edit', 'pos_print_log', 'pos_return', 'pos_sell', 'pos_void', 'push_subscribe',
  'rate_take', 'rate_visit', 'recovery_email_remove', 'referral_claim', 'referral_claim_code', 'register_shop',
  'request_shop_join', 'safety_action', 'set_request_style', 'settings_save', 'shop_accepted', 'shop_apply_referral',
  'shop_approval_info', 'shop_audit_log', 'shop_barber_report', 'shop_barbers', 'shop_blocked_customers',
  'shop_book_window', 'shop_booking_contact_visible', 'shop_branches', 'shop_bundle_delete', 'shop_bundle_save',
  'shop_calendar', 'shop_catalog_save_variant', 'shop_choose_tier', 'shop_custom_role_delete',
  'shop_custom_role_save', 'shop_custom_services', 'shop_custom_set', 'shop_customer_duplicates',
  'shop_customer_get', 'shop_customer_merge', 'shop_customer_merge_preview', 'shop_customer_save',
  'shop_customer_search', 'shop_customer_slots', 'shop_customer_tags_set', 'shop_dashboard', 'shop_debts',
  'shop_desk_book_retryable', 'shop_desk_info', 'shop_edit', 'shop_entitlements', 'shop_expense_add',
  'shop_expense_delete', 'shop_expense_update', 'shop_expenses_list', 'shop_extras', 'shop_home_cards_order_set',
  'shop_home_cards_set', 'shop_home_numbers', 'shop_home_status', 'shop_hours_get', 'shop_hours_set',
  'shop_invite_info', 'shop_invite_reset', 'shop_invoice', 'shop_invoices', 'shop_item_add_expiry',
  'shop_item_by_barcode', 'shop_item_list', 'shop_item_moves', 'shop_item_save', 'shop_join_decide',
  'shop_join_pending', 'shop_loyalty', 'shop_loyalty_config', 'shop_mode', 'shop_my_access', 'shop_offer_audience',
  'shop_offer_send', 'shop_offers', 'shop_open_items', 'shop_option_delete', 'shop_option_save', 'shop_promo_save',
  'shop_promo_set_active', 'shop_promos_list', 'shop_public', 'shop_queue_state', 'shop_receipt_create',
  'shop_receipt_delete', 'shop_receipts', 'shop_recent_booking_chats', 'shop_record_archive', 'shop_referrals',
  'shop_report', 'shop_request_history', 'shop_requests', 'shop_resubmit', 'shop_review_list', 'shop_reviews',
  'shop_sales_report', 'shop_search', 'shop_service_add', 'shop_service_category_set', 'shop_service_configure',
  'shop_service_cost_set', 'shop_service_list', 'shop_service_minutes', 'shop_service_remove',
  'shop_set_contact_location', 'shop_set_logo', 'shop_set_loyalty', 'shop_set_photos', 'shop_set_place',
  'shop_setup_dismiss', 'shop_setup_get', 'shop_slots', 'shop_state', 'shop_stock_entry', 'shop_support_active',
  'shop_support_end_mine', 'shop_team', 'shop_team_add', 'shop_team_set', 'shop_team_unlink',
  'shop_unbilled_history', 'shop_unblock_customer', 'shop_worker_prices', 'sign_out_session', 'staff_advance_decide',
  'staff_advance_requests_list', 'staff_attendance_fix', 'staff_attendance_report', 'staff_check', 'staff_leave_add',
  'staff_leave_decide', 'staff_me', 'staff_me_pay', 'staff_payslips_list', 'staff_request_advance',
  'staff_request_leave', 'staff_schedule_set', 'stock_count_decide', 'stock_count_get', 'stock_count_set',
  'stock_count_start', 'stock_count_submit', 'submit_subscription_transfer_to', 'support_contacts',
  'support_ticket_create', 'support_ticket_list', 'support_ticket_read', 'support_ticket_reply',
  'support_ticket_set_status', 'terms_required', 'whoami'
           ]) loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'execute') then execute format('grant execute on function %s to %I', f, r); end if;
    end loop;
  end loop;
end $$;

-- ============================================================ 3. new functions start closed
-- Postgres gives PUBLIC execute on every new function by a global default (not per schema), so that one is revoked
-- without «in schema»; Supabase's grants to anon / authenticated are per schema.
alter default privileges revoke execute on functions from public;
do $$
declare r text;
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then return; end if;
  alter default privileges in schema public revoke execute on functions from anon, authenticated;
  foreach r in array array['postgres', 'supabase_admin'] loop
    continue when not exists (select 1 from pg_roles where rolname = r);
    begin
      execute format('alter default privileges for role %I revoke execute on functions from public', r);
      execute format('alter default privileges for role %I in schema public revoke execute on functions from public, anon, authenticated', r);
    exception when insufficient_privilege then
      raise warning 'default privileges of % not changed: % (run as that role in the SQL editor)', r, sqlerrm;
    end;
  end loop;
end $$;

-- ============================================================ 5. faq_miss cap per user / IP
-- live version from 20261212000349_help_bot_admin.sql, plus 10 questions an hour per signed-in user or per IP
create or replace function faq_miss(p_audience text, p_section text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, ''));
        who text := coalesce(auth.uid()::text,
          nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::jsonb->>'x-forwarded-for', ''), ',', 1)), ''));
begin
  if char_length(b) not between 3 and 200 then raise exception 'اكتب سؤالك (من 3 لـ 200 حرف).' using errcode = 'P0001'; end if;
  if who is not null and not rate_take('faq-miss:' || who, 3600, 10) then return; end if;
  if (select count(*) from faq_misses where created_at > now() - interval '1 day') >= 300 then return; end if;
  insert into faq_misses (section, audience, body)
  values (case when p_section in ('bookings', 'account', 'reviews', 'problems', 'subscriptions', 'system', 'support') then p_section end,
          case when p_audience = 'barber' then 'barber' else 'customer' end, b);
end $$;
