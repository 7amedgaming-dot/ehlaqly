export type JoinResult = 'pending' | 'rejected' | 'limited' | 'bad_code' | 'shop_busy' | 'member';
export type JoinStatus = 'pending' | 'accepted' | 'rejected' | 'expired';
export type JoinRequest = { id: string; shop: string; status: JoinStatus };

export const JOIN_RESULT: Record<JoinResult, string> = {
  pending: 'الطلب اتبعت. صاحب المحل لازم يوافق الأول.',
  rejected: 'صاحب المحل رفض الطلب. كلمه قبل ما تبعت تاني.',
  limited: 'حاولت كذا مرة. جرّب تاني بعد ربع ساعة.',
  bad_code: 'الكود ده مش مظبوط. اطلب كود جديد من صاحب المحل.',
  shop_busy: 'فيه طلبات انضمام كتير مستنية. كلم صاحب المحل.',
  member: 'إنت بالفعل في فريق المحل.',
};

export const JOIN_STATUS: Record<JoinStatus, string> = {
  pending: 'مستني موافقة صاحب المحل', accepted: 'صاحب المحل وافق',
  rejected: 'صاحب المحل رفض الطلب', expired: 'الطلب انتهى',
};

export function staffInviteInput(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}
