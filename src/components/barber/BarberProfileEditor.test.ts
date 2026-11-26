import { expect, it } from 'vitest';
import { mergeProfileServices } from './BarberProfileEditor';

it('refreshes services without replacing unsaved edits or switching chairs', () => {
  const draft = { chair_id: 'a', bio: 'Unsaved', custom: ['old'] };
  const latest = { chair_id: 'a', bio: 'Saved', custom: ['new'] };
  expect(mergeProfileServices(draft, latest)).toEqual({ ...draft, custom: ['new'] });
  expect(mergeProfileServices(draft, { ...latest, chair_id: 'b' })).toBe(draft);
});
