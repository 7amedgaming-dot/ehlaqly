/** Presentation helpers; all booking and chair states remain owned by the server. */
export type HomeAppointment = { id: string; at: string; scheduled: boolean; status: string };
export type HomeChair = { id: string; position: number; barber: string; status: string; ends_at?: string | null; label?: string | null; off_reason?: string | null };
export function nextHomeAppointment<T extends HomeAppointment>(items: readonly T[], now: number): T | undefined {
  return items.filter(x => x.scheduled && x.status === 'booked' && Number.isFinite(Date.parse(x.at)) && Date.parse(x.at) >= now)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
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
