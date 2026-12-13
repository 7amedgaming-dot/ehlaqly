/** Presentation and action-gating helpers for Smart Home; all booking and chair states remain owned by the server. */
type HomeAppointmentBase = { id: string; at: string; scheduled: boolean; status: string };
export type HomeAppointment = HomeAppointmentBase & {
  name: string;
  no: number;
  services: string[];
  price?: number;
  chair_id?: string | null;
  barber?: string | null;
  group_id?: string | null;
  arrival?: string | null;
  late_min?: number | null;
  can_chat?: boolean;
};
export type HomeChair = { id: string; position: number; barber: string; status: string; ends_at?: string | null; label?: string | null; off_reason?: string | null };
export type HomeAcceptedMeta = { id: string; group_id: string | null; arrival?: string | null; late_min?: number | null; can_chat?: boolean; status?: string; scheduled_at?: string | null; name?: string; no?: number | null; services?: string[] };
export type HomeQueueMeta = { id: string; chair_id?: string | null; arrival?: string | null; late_min?: number | null; chat?: string | null };

export function nextHomeAppointment<T extends HomeAppointmentBase>(items: readonly T[], now: number): T | undefined {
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

export function bookingStatusPresentation(status: string): { label: string; tone: 'app' | 'ok' | 'warn' | 'busy' | 'off' } {
  switch (status) {
    case 'booked': return { label: 'مؤكد', tone: 'app' };
    case 'queued': return { label: 'في الدور', tone: 'ok' };
    case 'called': return { label: 'اتنادى', tone: 'warn' };
    case 'serving': return { label: 'بيحلق', tone: 'busy' };
    default: return { label: 'الحالة غير معروفة', tone: 'off' };
  }
}

export function arrivalPresentation(arrival?: string | null, lateMin?: number | null): { label: string; tone: 'ok' | 'app' | 'warn'; lateMin?: number } | null {
  if (arrival === 'arrived') return { label: 'وصل المحل', tone: 'ok' };
  if (arrival === 'on_way') return { label: 'في الطريق', tone: 'app' };
  if (arrival === 'late') {
    return typeof lateMin === 'number' && lateMin > 0
      ? { label: 'هيتأخر {v0} د', tone: 'warn', lateMin }
      : { label: 'هيتأخر', tone: 'warn' };
  }
  return null;
}

const cairoDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
export function cairoDayKey(ms: number): string {
  return cairoDayFmt.format(new Date(ms));
}

export function formatHomeSchedule(iso: string, now: number, locale: string): { dateKind: 'today' | 'tomorrow' | 'date'; dateLabel?: string; time: string } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
  const day = cairoDayKey(ms);
  if (day === cairoDayKey(now)) return { dateKind: 'today', time };
  if (day === cairoDayKey(now + 86_400_000)) return { dateKind: 'tomorrow', time };
  return {
    dateKind: 'date',
    dateLabel: d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' }),
    time,
  };
}

export function homeCountdown(iso: string, now: number, locale: string): { key: string; vars?: Record<string, string> } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms < now) return null;
  const diffMin = Math.ceil((ms - now) / 60_000);
  if (diffMin <= 0) return { key: 'دلوقتي' };
  if (diffMin < 60) return { key: 'متبقي {n} دقيقة', vars: { n: diffMin.toLocaleString(locale) } };
  if (diffMin < 1440) {
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return m === 0
      ? { key: 'متبقي {h} ساعة', vars: { h: h.toLocaleString(locale) } }
      : { key: 'متبقي {h} ساعة و{m} دقيقة', vars: { h: h.toLocaleString(locale), m: m.toLocaleString(locale) } };
  }
  const d = Math.floor(diffMin / 1440);
  const h = Math.floor((diffMin % 1440) / 60);
  return h === 0
    ? { key: 'متبقي {d} يوم', vars: { d: d.toLocaleString(locale) } }
    : { key: 'متبقي {d} يوم و{h} ساعة', vars: { d: d.toLocaleString(locale), h: h.toLocaleString(locale) } };
}

export type HomeBookingActions = {
  arriveChairId: string | null;
  startChairId: string | null;
  callTicketId: string | null;
  chatGroupId: string | null;
};

/** Returns only existing authorized actions permitted by both permissions and live booking/chair state. */
export function homeBookingActions(
  item: Pick<HomeAppointment, 'id' | 'status' | 'chair_id' | 'group_id' | 'can_chat'>,
  ctx: { simple: boolean; canQueue: boolean; canRequests: boolean; chairs: readonly HomeChair[] | null },
): HomeBookingActions {
  const chairs = ctx.chairs ?? [];
  const arriveChairId = !ctx.simple && ctx.canQueue && item.status === 'called' && item.chair_id
    ? (chairs.find((c) => c.id === item.chair_id && c.status === 'waiting')?.id ?? null)
    : null;
  const startChairId = !ctx.simple && ctx.canQueue && item.status === 'queued'
    ? (item.chair_id
        ? (chairs.find((c) => c.id === item.chair_id && c.status === 'free')?.id ?? null)
        : (chairs.find((c) => c.status === 'free')?.id ?? null))
    : null;
  const callTicketId = ctx.simple && ctx.canRequests && item.status === 'queued' && item.group_id ? item.id : null;
  const chatGroupId = (ctx.canRequests || ctx.canQueue) && item.can_chat === true && item.group_id ? item.group_id : null;
  return { arriveChairId, startChairId, callTicketId, chatGroupId };
}

/** Enriches server upcoming items with matching already-loaded desk metadata without inventing bookings or staff. */
export function enrichHomeAppointments(
  upcoming: readonly HomeAppointment[],
  accepted: readonly HomeAcceptedMeta[] | undefined,
  chairs: readonly HomeChair[] | null | undefined,
  queue: readonly HomeQueueMeta[] | undefined,
): HomeAppointment[] {
  const acceptedById = new Map((accepted ?? []).map((a) => [a.id, a]));
  const queueById = new Map((queue ?? []).map((q) => [q.id, q]));
  const chairById = new Map((chairs ?? []).map((c) => [c.id, c]));
  return upcoming.map((item) => {
    const acc = acceptedById.get(item.id);
    const q = queueById.get(item.id);
    const chairId = item.chair_id ?? q?.chair_id ?? null;
    const chair = chairId ? chairById.get(chairId) : undefined;
    const barber = item.barber || chair?.label || chair?.barber || null;
    const groupId = item.group_id ?? acc?.group_id ?? q?.chat ?? null;
    const arrival = item.arrival ?? acc?.arrival ?? q?.arrival ?? null;
    const lateMin = item.late_min ?? acc?.late_min ?? q?.late_min ?? null;
    const canChat = item.can_chat ?? (acc ? acc.can_chat === true : q?.chat ? true : false);
    return { ...item, chair_id: chairId, barber, group_id: groupId, arrival, late_min: lateMin, can_chat: canChat };
  });
}

/** The dashboard preview is day/size bounded. Reuse confirmed scheduled bookings already loaded by the desk. */
export function completeHomeTimeline(upcoming: readonly HomeAppointment[], accepted?: readonly HomeAcceptedMeta[]): HomeAppointment[] {
  const rows = [...upcoming];
  const ids = new Set(rows.map(item => item.id));
  for (const item of accepted ?? []) {
    if (ids.has(item.id) || item.status !== 'booked' || !item.scheduled_at || !Number.isFinite(Date.parse(item.scheduled_at))) continue;
    ids.add(item.id);
    rows.push({ id: item.id, at: item.scheduled_at, scheduled: true, status: item.status,
      name: item.name ?? '', no: item.no ?? 0, services: item.services ?? [], group_id: item.group_id,
      arrival: item.arrival, late_min: item.late_min, can_chat: item.can_chat === true });
  }
  const time = (item: HomeAppointment) => Number.isFinite(Date.parse(item.at)) ? Date.parse(item.at) : Number.POSITIVE_INFINITY;
  return rows.sort((a, b) => time(a) - time(b));
}
