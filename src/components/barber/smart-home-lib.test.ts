import { describe, expect, it } from 'vitest';
import {
  arrivalPresentation, bookingStatusPresentation, chairPresentation, completeHomeTimeline, enrichHomeAppointments,
  formatHomeSchedule, homeBookingActions, homeCountdown, nextHomeAppointment,
  type HomeAppointment, type HomeChair,
} from './smart-home-lib';

describe('smart home presentation', () => {
  const now = Date.parse('2026-12-12T15:00:00Z');
  const item = (id: string, at: string, status = 'booked', scheduled = true) => ({ id, at, status, scheduled });
  it('chooses the nearest future confirmed scheduled customer, not a walk-in or overdue booking', () => {
    const items = [
      item('later', '2026-12-12T16:00:00Z'), item('past', '2026-12-12T14:59:00Z'),
      item('serving', '2026-12-12T15:01:00Z', 'serving'), item('walk-in', '2026-12-12T15:02:00Z', 'booked', false),
      item('invalid', 'invalid'), item('next', '2026-12-12T15:10:00Z'),
    ];
    expect(nextHomeAppointment(items, now)?.id).toBe('next');
    expect(items[0].id).toBe('later');
    expect(nextHomeAppointment(items, Date.parse('2026-12-12T17:00:00Z'))).toBeUndefined();
    expect(nextHomeAppointment([], now)).toBeUndefined();
  });

  it('does not invent a chair status', () => {
    expect(chairPresentation('free')).toEqual({ label: 'فاضي', tone: 'free' });
    expect(chairPresentation('busy').tone).toBe('busy');
    expect(chairPresentation('waiting').tone).toBe('waiting');
    expect(chairPresentation('off', 'break')).toEqual({ label: 'استراحة', tone: 'waiting' });
    expect(chairPresentation('off', 'out_of_service')).toEqual({ label: 'خارج الخدمة', tone: 'off' });
    expect(chairPresentation('off').tone).toBe('off');
    expect(chairPresentation('unexpected').label).toBe('الحالة غير معروفة');
  });

  it('formats scheduled date and countdown using Africa/Cairo timezone', () => {
    // 2026-12-12T21:30:00Z is 23:30 in Cairo (2026-12-12); 22:30Z is 00:30 next day in Cairo (2026-12-13).
    const cairoLateNight = Date.parse('2026-12-12T21:30:00Z');
    expect(formatHomeSchedule('2026-12-12T21:45:00Z', cairoLateNight, 'en-US')?.dateKind).toBe('today');
    expect(formatHomeSchedule('2026-12-12T22:30:00Z', cairoLateNight, 'en-US')?.dateKind).toBe('tomorrow');
    const laterDate = formatHomeSchedule('2026-12-15T12:00:00Z', cairoLateNight, 'en-US');
    expect(laterDate?.dateKind).toBe('date');
    expect(laterDate?.dateLabel).toBeTruthy();
    expect(formatHomeSchedule('not-a-date', cairoLateNight, 'en-US')).toBeNull();

    expect(homeCountdown('2026-12-12T15:20:00Z', now, 'en-US')).toEqual({ key: 'متبقي {n} دقيقة', vars: { n: '20' } });
    expect(homeCountdown('2026-12-12T17:00:00Z', now, 'en-US')).toEqual({ key: 'متبقي {h} ساعة', vars: { h: '2' } });
    expect(homeCountdown('2026-12-12T17:30:00Z', now, 'en-US')).toEqual({ key: 'متبقي {h} ساعة و{m} دقيقة', vars: { h: '2', m: '30' } });
    expect(homeCountdown('2026-12-14T18:00:00Z', now, 'en-US')).toEqual({ key: 'متبقي {d} يوم و{h} ساعة', vars: { d: '2', h: '3' } });
    expect(homeCountdown('2026-12-12T15:00:00Z', now, 'en-US')).toEqual({ key: 'دلوقتي' });
    expect(homeCountdown('2026-12-12T14:59:00Z', now, 'en-US')).toBeNull();
    expect(homeCountdown('bad', now, 'en-US')).toBeNull();
  });

  it('maps real booking and arrival statuses without inventing values', () => {
    expect(bookingStatusPresentation('booked')).toEqual({ label: 'مؤكد', tone: 'app' });
    expect(bookingStatusPresentation('queued')).toEqual({ label: 'في الدور', tone: 'ok' });
    expect(bookingStatusPresentation('called')).toEqual({ label: 'اتنادى', tone: 'warn' });
    expect(bookingStatusPresentation('serving')).toEqual({ label: 'بيحلق', tone: 'busy' });
    expect(bookingStatusPresentation('other').label).toBe('الحالة غير معروفة');

    expect(arrivalPresentation('arrived')).toEqual({ label: 'وصل المحل', tone: 'ok' });
    expect(arrivalPresentation('on_way')).toEqual({ label: 'في الطريق', tone: 'app' });
    expect(arrivalPresentation('late', 15)).toEqual({ label: 'هيتأخر {v0} د', tone: 'warn', lateMin: 15 });
    expect(arrivalPresentation('late', null)).toEqual({ label: 'هيتأخر', tone: 'warn' });
    expect(arrivalPresentation('none')).toBeNull();
  });

  it('gates arrival, start, call and chat actions strictly by state and permission', () => {
    const chairs: HomeChair[] = [
      { id: 'c-wait', position: 0, barber: 'أحمد', status: 'waiting' },
      { id: 'c-free', position: 1, barber: 'محمد', status: 'free' },
      { id: 'c-busy', position: 2, barber: 'علي', status: 'busy' },
    ];
    const baseCtx = { simple: false, canQueue: true, canRequests: true, chairs };

    // Called customer on a waiting chair -> arrival/start permitted, chat permitted when can_chat=true
    expect(homeBookingActions({ id: 't1', status: 'called', chair_id: 'c-wait', group_id: 'g1', can_chat: true }, baseCtx))
      .toEqual({ arriveChairId: 'c-wait', startChairId: null, callTicketId: null, chatGroupId: 'g1' });

    // Same called customer without queue permission -> arrival/start denied
    expect(homeBookingActions({ id: 't1', status: 'called', chair_id: 'c-wait', group_id: 'g1', can_chat: true }, { ...baseCtx, canQueue: false }))
      .toEqual({ arriveChairId: null, startChairId: null, callTicketId: null, chatGroupId: 'g1' });

    // Queued customer with free chair -> start permitted
    expect(homeBookingActions({ id: 't2', status: 'queued', chair_id: 'c-free', group_id: 'g2', can_chat: false }, baseCtx))
      .toEqual({ arriveChairId: null, startChairId: 'c-free', callTicketId: null, chatGroupId: null });

    // Queued customer assigned to busy chair -> start NOT permitted
    expect(homeBookingActions({ id: 't3', status: 'queued', chair_id: 'c-busy', group_id: null, can_chat: false }, baseCtx))
      .toEqual({ arriveChairId: null, startChairId: null, callTicketId: null, chatGroupId: null });

    // Simple plan queued customer -> callTicketId permitted, queue chair actions denied
    expect(homeBookingActions({ id: 't4', status: 'queued', chair_id: null, group_id: 'g4', can_chat: true }, { ...baseCtx, simple: true, canQueue: false }))
      .toEqual({ arriveChairId: null, startChairId: null, callTicketId: 't4', chatGroupId: 'g4' });

    // Booked or serving -> never expose arrival/start/call
    expect(homeBookingActions({ id: 't5', status: 'booked', chair_id: 'c-free', group_id: 'g5', can_chat: true }, baseCtx))
      .toEqual({ arriveChairId: null, startChairId: null, callTicketId: null, chatGroupId: 'g5' });
    expect(homeBookingActions({ id: 't6', status: 'serving', chair_id: 'c-busy', group_id: 'g6', can_chat: false }, baseCtx))
      .toEqual({ arriveChairId: null, startChairId: null, callTicketId: null, chatGroupId: null });
  });

  it('enriches upcoming items from loaded desk state without inventing bookings or staff', () => {
    const upcoming: HomeAppointment[] = [
      { id: 't1', name: 'كريم', at: '2026-12-12T15:20:00Z', scheduled: true, status: 'booked', no: 0, services: ['hair'] },
      { id: 't2', name: 'طارق', at: '2026-12-12T15:30:00Z', scheduled: false, status: 'queued', no: 3, services: [] },
    ];
    const enriched = enrichHomeAppointments(
      upcoming,
      [{ id: 't1', group_id: 'g1', arrival: 'on_way', late_min: null, can_chat: true }, { id: 'other', group_id: 'g9', can_chat: true }],
      [{ id: 'c1', position: 0, barber: 'أحمد', status: 'free' }],
      [{ id: 't2', chair_id: 'c1', arrival: 'arrived', chat: 'g2' }],
    );
    expect(enriched).toHaveLength(2);
    expect(enriched[0]).toMatchObject({ id: 't1', group_id: 'g1', arrival: 'on_way', can_chat: true, barber: null });
    expect(enriched[1]).toMatchObject({ id: 't2', chair_id: 'c1', barber: 'أحمد', arrival: 'arrived', group_id: 'g2', can_chat: true });
  });
  it('includes confirmed future appointments beyond the dashboard preview without duplicating rows or inventing assignment', () => {
    const existing: HomeAppointment = { id: 'today', name: 'Today', at: '2026-12-12T16:00:00Z', scheduled: true, status: 'booked', no: 1, services: [] };
    const tomorrow = { id: 'tomorrow', group_id: 'g1', name: 'Tomorrow', status: 'booked', scheduled_at: '2026-12-13T09:00:00Z', can_chat: true };
    const result = completeHomeTimeline([existing], [
      tomorrow, tomorrow, { ...tomorrow, id: 'today' }, { ...tomorrow, id: 'cancelled', status: 'cancelled' },
      { ...tomorrow, id: 'bad', scheduled_at: 'bad' }, { ...tomorrow, id: 'walk-in', scheduled_at: null },
    ]);
    expect(result.map(x => x.id)).toEqual(['today', 'tomorrow']);
    expect(result[0]).toEqual(existing);
    expect(result[1]).toMatchObject({ name: 'Tomorrow', at: tomorrow.scheduled_at, scheduled: true, can_chat: true });
    expect(result[1].chair_id).toBeUndefined();
    expect(result[1].barber).toBeUndefined();
    expect(nextHomeAppointment(completeHomeTimeline([], [tomorrow]), now)?.id).toBe('tomorrow');
  });

});
