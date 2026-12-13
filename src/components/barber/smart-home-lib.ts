/** Presentation helpers; all booking and chair states remain owned by the server. */
type HomeAppointment = { id: string; scheduled_at: string | null; accepted_at?: string | null; status: string };
export type HomeChair = { id: string; position: number; barber: string; status: string; ends_at?: string | null; label?: string | null; off_reason?: string | null };
const ACTIVE_BOOKING_STATES = new Set(['booked', 'queued', 'called', 'serving']);
const homeAt = (item: HomeAppointment) => item.scheduled_at ?? item.accepted_at ?? null;
export function homeTimeline<T extends HomeAppointment>(items: readonly T[]): T[] {
  return items.filter(x => ACTIVE_BOOKING_STATES.has(x.status) && !!homeAt(x) && Number.isFinite(Date.parse(homeAt(x)!)))
    .slice().sort((a, b) => Date.parse(homeAt(a)!) - Date.parse(homeAt(b)!));
}
export function nextHomeAppointment<T extends HomeAppointment>(items: readonly T[], now: number): T | undefined {
  return homeTimeline(items).filter(x => x.status === 'booked' && !!x.scheduled_at && Date.parse(x.scheduled_at) >= now)
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!))[0];
}
export function homeAppointmentCountdown(iso: string, now: number): { kind: 'remaining' | 'overdue'; minutes: number } | null {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const delta = at - now;
  return { kind: delta >= 0 ? 'remaining' : 'overdue', minutes: Math.ceil(Math.abs(delta) / 60000) };
}
export function homeDateTime(iso: string, locale = 'ar-EG'): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(at);
}
export function chairPresentation(status: string, reason?: string | null) {
  switch (status) {
    case 'free': return { label: 'فاضي', tone: 'free' };
    case 'busy': return { label: 'بيحلق', tone: 'busy' };
    case 'waiting': return { label: 'مستني زبون', tone: 'waiting' };
    case 'off': return reason === 'break' ? { label: 'استراحة', tone: 'waiting' } : reason === 'out_of_service' ? { label: 'خارج الخدمة', tone: 'off' } : { label: 'مقفول', tone: 'off' };
    case 'closed': return { label: 'مقفول', tone: 'off' };
    default: return { label: 'الحالة غير معروفة', tone: 'off' };
  }
}
