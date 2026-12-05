-- R29.1 indexes (phase 15). A foreign key column the app filters by (a shop, chair, customer, user, account or
-- item) had no index that starts with it, so every lookup by it, and every delete of the row it points to, read
-- the whole table. Columns only written for the record (created_by, voided_by, decided_by, ...) are left out:
-- nothing looks rows up by them and profiles are never hard-deleted. Partial (where … is not null), so rows
-- without a value cost nothing. Kept in step by the test «phase 15: performance indexes (R29.1)».
create index if not exists acc_ledger_from_account_fk on acc_ledger (from_account) where from_account is not null;
create index if not exists acc_ledger_to_account_fk on acc_ledger (to_account) where to_account is not null;
create index if not exists acc_purchases_po_id_fk on acc_purchases (po_id) where po_id is not null;
create index if not exists acc_recurring_shop_id_fk on acc_recurring (shop_id) where shop_id is not null;
create index if not exists acc_recurring_account_id_fk on acc_recurring (account_id) where account_id is not null;
create index if not exists acc_staff_moves_shop_id_fk on acc_staff_moves (shop_id) where shop_id is not null;
create index if not exists acc_staff_moves_account_id_fk on acc_staff_moves (account_id) where account_id is not null;
create index if not exists acc_staff_pay_shop_id_fk on acc_staff_pay (shop_id) where shop_id is not null;
create index if not exists acc_suppliers_shop_id_fk on acc_suppliers (shop_id) where shop_id is not null;
create index if not exists attendance_profile_id_fk on attendance (profile_id) where profile_id is not null;
create index if not exists attendance_chair_id_fk on attendance (chair_id) where chair_id is not null;
create index if not exists booking_message_reads_reader_fk on booking_message_reads (reader) where reader is not null;
create index if not exists booking_requests_customer_id_fk on booking_requests (customer_id) where customer_id is not null;
create index if not exists branch_transfers_item_from_fk on branch_transfers (item_from) where item_from is not null;
create index if not exists branch_transfers_chair_to_fk on branch_transfers (chair_to) where chair_to is not null;
create index if not exists branch_transfers_chair_from_fk on branch_transfers (chair_from) where chair_from is not null;
create index if not exists branch_transfers_item_to_fk on branch_transfers (item_to) where item_to is not null;
create index if not exists branch_transfers_to_shop_fk on branch_transfers (to_shop) where to_shop is not null;
create index if not exists branch_transfers_from_shop_fk on branch_transfers (from_shop) where from_shop is not null;
create index if not exists desk_favorites_user_id_fk on desk_favorites (user_id) where user_id is not null;
create index if not exists favorites_shop_id_fk on favorites (shop_id) where shop_id is not null;
create index if not exists favorites_chair_id_fk on favorites (chair_id) where chair_id is not null;
create index if not exists home_messages_sender_fk on home_messages (sender) where sender is not null;
create index if not exists home_offers_shop_id_fk on home_offers (shop_id) where shop_id is not null;
create index if not exists home_requests_customer_id_fk on home_requests (customer_id) where customer_id is not null;
create index if not exists listing_requests_listing_id_fk on listing_requests (listing_id) where listing_id is not null;
create index if not exists listings_claimed_shop_id_fk on listings (claimed_shop_id) where claimed_shop_id is not null;
create index if not exists notifications_shop_id_fk on notifications (shop_id) where shop_id is not null;
create index if not exists platform_notice_schedule_template_id_fk on platform_notice_schedule (template_id) where template_id is not null;
create index if not exists push_tokens_user_id_fk on push_tokens (user_id) where user_id is not null;
create index if not exists receipts_account_id_fk on receipts (account_id) where account_id is not null;
create index if not exists reviews_chair_id_fk on reviews (chair_id) where chair_id is not null;
create index if not exists reviews_customer_id_fk on reviews (customer_id) where customer_id is not null;
create index if not exists safety_blocks_blocked_fk on safety_blocks (blocked) where blocked is not null;
create index if not exists service_catalog_chair_id_fk on service_catalog (chair_id) where chair_id is not null;
create index if not exists shop_customer_blocks_customer_id_fk on shop_customer_blocks (customer_id) where customer_id is not null;
create index if not exists shop_expenses_account_id_fk on shop_expenses (account_id) where account_id is not null;
create index if not exists shop_home_prefs_profile_id_fk on shop_home_prefs (profile_id) where profile_id is not null;
create index if not exists shop_support_sessions_shop_id_fk on shop_support_sessions (shop_id) where shop_id is not null;
create index if not exists staff_advance_requests_shop_id_fk on staff_advance_requests (shop_id) where shop_id is not null;
create index if not exists staff_advance_requests_move_id_fk on staff_advance_requests (move_id) where move_id is not null;
create index if not exists staff_advance_requests_chair_id_fk on staff_advance_requests (chair_id) where chair_id is not null;
create index if not exists staff_leaves_shop_id_fk on staff_leaves (shop_id) where shop_id is not null;
create index if not exists staff_payslips_shop_id_fk on staff_payslips (shop_id) where shop_id is not null;
create index if not exists staff_schedules_shop_id_fk on staff_schedules (shop_id) where shop_id is not null;
create index if not exists stock_count_lines_item_id_fk on stock_count_lines (item_id) where item_id is not null;
create index if not exists stock_expiry_purchase_id_fk on stock_expiry (purchase_id) where purchase_id is not null;
create index if not exists stock_expiry_shop_id_fk on stock_expiry (shop_id) where shop_id is not null;
create index if not exists stock_moves_receipt_id_fk on stock_moves (receipt_id) where receipt_id is not null;
create index if not exists stock_moves_shop_id_fk on stock_moves (shop_id) where shop_id is not null;
create index if not exists tickets_chair_id_fk on tickets (chair_id) where chair_id is not null;
create index if not exists tickets_preferred_chair_id_fk on tickets (preferred_chair_id) where preferred_chair_id is not null;
