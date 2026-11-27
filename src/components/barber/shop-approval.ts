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
