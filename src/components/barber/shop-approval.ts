export type ApprovalIssue = 'held' | 'name' | 'location' | 'phone';

const MESSAGES: Record<ApprovalIssue, string> = {
  held: 'إدارة احلقلي وقفت ظهور المحل. كلم الدعم.',
  name: 'اكتب اسم محل من ٢ لـ ٨٠ حرف وفيه حروف.',
  location: 'حدد مكان المحل جوه مصر.',
  phone: 'ضيف رقم تواصل صحيح للمحل.',
};

export function approvalMessage(issue: ApprovalIssue | null | undefined) {
  return issue ? MESSAGES[issue] : 'المحل لسه مش ظاهر للزباين. راجع بيانات المحل.';
}

/**
 * Why customers can't find the shop, one reason each (shop_home_status.hidden_reasons, master plan R7.9).
 * The subscription is one reason among the others, never mixed with them.
 */
type HiddenReason = ApprovalIssue | 'review' | 'subscription' | 'plan' | 'deleted' | 'frozen';
const HIDDEN: Record<Exclude<HiddenReason, ApprovalIssue | 'review'>, string> = {
  subscription: 'الاشتراك خلص. جدّد عشان المحل يرجع يظهر للزباين.',
  plan: 'باقتك للشغل جوه المحل بس، فالمحل مش بيظهر للزباين.',
  deleted: 'المحل ده اتمسح.',
  frozen: 'المحل متوقف مؤقتًا حسب قواعد احلقلي.',
};
export function hiddenMessage(reason: string) {
  if (reason in HIDDEN) return HIDDEN[reason as keyof typeof HIDDEN];
  return approvalMessage(reason === 'review' ? null : (reason as ApprovalIssue));
}
/** Reasons the owner fixes from «بيانات المحل». */
export const fixInShopData = (reason: string) => ['name', 'location', 'phone', 'review'].includes(reason);
