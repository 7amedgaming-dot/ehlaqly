import { describe, expect, it } from 'vitest';
import { mergeCustom } from './BarberProfileEditor';

describe('extra services reload keeps unsaved profile edits (T-A3)', () => {
  it('takes only the custom list from the server', () => {
    const local = { chair_id: 'c1', bio: 'لسه بكتب', skills: ['فيد'], custom: [] as unknown[] };
    const server = { chair_id: 'c1', bio: 'القديم', skills: [], custom: [{ key: 'x' }] as unknown[] };
    expect(mergeCustom(local, server)).toEqual({ chair_id: 'c1', bio: 'لسه بكتب', skills: ['فيد'], custom: [{ key: 'x' }] });
  });
  it('another barber (or nothing loaded) takes the server copy', () => {
    const server = { chair_id: 'c2', bio: 'x', custom: [] as unknown[] };
    expect(mergeCustom({ chair_id: 'c1', bio: 'y', custom: [] }, server)).toBe(server);
    expect(mergeCustom(null, server)).toBe(server);
  });
});
