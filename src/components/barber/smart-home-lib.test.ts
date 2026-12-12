import { describe, expect, it } from 'vitest';
import { chairPresentation, nextHomeAppointment } from './smart-home-lib';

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
});
