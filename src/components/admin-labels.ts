// Labels shared by admin sections and the shop 360° panel (passed through t() where shown).
export const BOOKING_STATUS: Record<string, string> = {
  requested: 'في انتظار الرد', booked: 'ميعاد متأكد', queued: 'في الدور', called: 'اتنادى عليه',
  serving: 'بيحلق', done: 'خلص', paid: 'اتدفع', cancelled: 'اتلغى', rejected: 'اترفض',
  expired: 'ما اتردش عليه', no_show: 'مجاش',
};
export const BOOKING_ACTOR: Record<string, string> = { customer: 'الزبون', shop: 'المحل', admin: 'إدارة احلقلي', system: 'تلقائي' };
export const CRM_KINDS: Record<string, string> = { call: 'مكالمة', whatsapp: 'واتساب', visit: 'زيارة', note: 'ملاحظة' };
export const CRM_OUTCOMES: Record<string, string> = { reached: 'اتكلمنا', no_answer: 'ما ردّش', interested: 'مهتم', not_interested: 'مش مهتم',
  will_pay: 'هيدفع', paid: 'دفع', needs_help: 'محتاج مساعدة' };
export const AUDIT_TABLES: [string, string][] = [['', 'كل الحاجات'], ['shops', 'المحلات'], ['profiles', 'الحسابات'], ['invoices', 'المدفوعات'],
  ['subscriptions', 'الاشتراكات'], ['plans', 'الباقات'], ['coupons', 'الكوبونات'], ['coupon_campaigns', 'حملات الكوبونات'],
  ['platform_roles', 'الصلاحيات'], ['app_settings', 'الإعدادات'], ['reviews', 'التقييمات'], ['platform_expenses', 'المصاريف'], ['platform_suppliers', 'الموردين'], ['platform_period_closes', 'تقفيل الشهر'],
  ['subscription_transfer_receipts', 'صور التحويل'], ['listings', 'الخريطة'], ['safety_reports', 'البلاغات'],
  ['platform_expense_schedules', 'المصاريف الثابتة'], ['platform_expense_skips', 'شهور اتشالت من مصروف ثابت'], ['platform_expense_suppliers', 'موردين المصاريف'], ['platform_supplier_bills', 'فواتير الموردين'],
  ['platform_bill_payments', 'دفعات الموردين'], ['platform_treasuries', 'الخزن'], ['platform_journal', 'قيود الحسابات'], ['platform_journal_lines', 'سطور القيود'],
  ['fx_rates', 'سعر الدولار'], ['plan_refunds', 'استرداد الفلوس'], ['shop_plan_admin_changes', 'تغيير باقة من الإدارة'], ['shop_plan_overrides', 'اتفاق خاص لمحل'],
  ['offer_versions', 'أسعار الباقات الجديدة'], ['quota_addon_options', 'أسعار الإضافات'], ['promotion_offers', 'أسعار ظهور المحلات'], ['promotions', 'طلبات ظهور المحلات'],
  ['marketing_offers', 'عروض التسويق'], ['marketing_orders', 'طلبات التسويق'], ['shop_rewards', 'مكافآت المحلات'], ['referral_reward_reviews', 'مراجعة الإحالات'],
  ['platform_custom_roles', 'الأدوار المخصصة'], ['feature_flags', 'مفاتيح المزايا'], ['platform_goals', 'أهداف الشهر'], ['platform_alerts', 'التنبيهات'],
  ['platform_banners', 'البانرات'], ['platform_areas', 'المناطق'], ['platform_notice_schedule', 'الإشعارات المجدولة'], ['platform_notice_templates', 'قوالب الإشعارات'],
  ['faq', 'الأسئلة الشائعة'], ['review_suggestions', 'اقتراحات التقييم'], ['shop_crm', 'متابعة المحلات'], ['shop_crm_notes', 'ملاحظات المتابعة'],
  ['shop_drafts', 'محلات لسه بتتجهز'], ['shop_moderation_actions', 'إجراءات على المحلات'], ['shop_freezes', 'تجميد المحلات'], ['shop_rule_exemptions', 'استثناءات من القواعد'],
  ['shop_support_sessions', 'دخول الدعم على المحل'], ['no_show_objections', 'اعتراضات عدم الحضور'], ['booking_reminders', 'تذكير الحجوزات'], ['safety_hidden', 'محتوى مخفي']];
export const AUDIT_ACTIONS: Record<string, string> = { insert: 'إضافة', update: 'تعديل', delete: 'مسح', purge: 'مسح نهائي' };
