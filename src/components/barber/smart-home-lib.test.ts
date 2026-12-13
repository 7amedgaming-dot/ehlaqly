import { describe, expect, it } from 'vitest';
import { chairPresentation, homeAppointmentCountdown, homeDateTime, homeTimeline, nextHomeAppointment } from './smart-home-lib';

describe('smart home presentation', () => {
  const now = Date.parse('2026-12-12T15:00:00Z');
  const item = (id: string, scheduled_at: string | null, status = 'booked', accepted_at: string | null = '2026-12-12T14:00:00Z') =>
    ({ id, scheduled_at, accepted_at, status });

  it('chooses the nearest future confirmed scheduled customer, not a walk-in, queue item or overdue booking', () => {
    const items = [
      item('later', '2026-12-12T16:00:00Z'),
      item('past', '2026-12-12T14:59:00Z'),
      item('serving', '2026-12-12T15:01:00Z', 'serving'),
      item('walk-in', null, 'queued', '2026-12-12T15:02:00Z'),
      item('invalid', 'invalid'),
      item('next', '2026-12-12T15:10:00Z'),
    ];
    expect(nextHomeAppointment(items, now)?.id).toBe('next');
    expect(items[0].id).toBe('later');
    expect(nextHomeAppointment(items, Date.parse('2026-12-12T17:00:00Z'))).toBeUndefined();
    expect(nextHomeAppointment([], now)).toBeUndefined();
  });

  it('shows every active booking in chronological order and uses accepted time for queue-only rows', () => {
    const items = [
      item('later', '2026-12-12T16:00:00Z'),
      item('queue', null, 'queued', '2026-12-12T15:05:00Z'),
      item('called', '2026-12-12T15:10:00Z', 'called'),
      item('done', '2026-12-12T15:20:00Z', 'done'),
      item('invalid', null, 'serving', 'invalid'),
    ];
    expect(homeTimeline(items).map(x => x.id)).toEqual(['queue', 'called', 'later']);
  });

  it('formats booking dates in Cairo time and calculates remaining/overdue countdowns', () => {
    expect(homeDateTime('2026-12-13T00:00:00.000Z', 'en-GB')).toContain('02:00');
    expect(homeDateTime('not-a-date', 'en-GB')).toBe('');
    expect(homeAppointmentCountdown('2026-12-13T00:20:00.000Z', Date.parse('2026-12-13T00:00:00.000Z')))
      .toEqual({ kind: 'remaining', minutes: 20 });
    expect(homeAppointmentCountdown('2026-12-13T00:00:00.000Z', Date.parse('2026-12-13T00:05:00.000Z')))
      .toEqual({ kind: 'overdue', minutes: 5 });
    expect(homeAppointmentCountdown('not-a-date', now)).toBeNull();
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
});
