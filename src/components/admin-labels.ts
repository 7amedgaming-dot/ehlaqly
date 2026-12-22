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
  ['subscription_transfer_receipts', 'صور التحويل'], ['listings', 'الخريطة'], ['safety_reports', 'البلاغات']];
export const AUDIT_ACTIONS: Record<string, string> = { insert: 'إضافة', update: 'تعديل', delete: 'مسح', purge: 'مسح نهائي' };
