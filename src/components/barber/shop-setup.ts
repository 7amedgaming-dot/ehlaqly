export const SETUP_TASKS = [
  { key: 'photos', label: 'صور المحل' },
  { key: 'services', label: 'الخدمات والأسعار' },
  { key: 'hours', label: 'مواعيد الشغل' },
  { key: 'breaks', label: 'أوقات الراحة' },
  { key: 'team', label: 'الحلاقين' },
  { key: 'profile', label: 'صورة ونبذة الحلاق' },
] as const;

export type SetupKey = typeof SETUP_TASKS[number]['key'];
export type SetupStatus = Record<SetupKey, boolean> & { dismissed: boolean };

export function setupProgress(status: SetupStatus) {
  const done = SETUP_TASKS.filter(({ key }) => status[key]).length;
  return { done, total: SETUP_TASKS.length, visible: !status.dismissed && done < SETUP_TASKS.length };
}
