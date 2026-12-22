import { describe, expect, it } from 'vitest';
import { customOk, subBannerText, homeDelta, homeSpan, subBanner, orderCards, moveCard, HOME_MODULES, cleanHomeModuleHide, moveHomeModule, orderHomeModules } from './home-lib';

describe('barber home helpers', () => {
  it('builds each period ending today', () => {
    expect(homeSpan('day', '2026-12-15')).toEqual({ from: '2026-12-15', to: '2026-12-15' });
    expect(homeSpan('week', '2026-12-03')).toEqual({ from: '2026-11-27', to: '2026-12-03' });
    expect(homeSpan('month', '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(homeSpan('year', '2026-12-15')).toEqual({ from: '2026-01-01', to: '2026-12-15' });
    expect(homeSpan('custom', '2026-12-15', { from: '2026-10-01', to: '2026-10-10' })).toEqual({ from: '2026-10-01', to: '2026-10-10' });
  });

  it('accepts only a custom period the database accepts', () => {
    expect(customOk('2026-10-01', '2026-10-10')).toBe(true);
    expect(customOk('2026-10-10', '2026-10-01')).toBe(false);
    expect(customOk('2025-01-01', '2026-12-01')).toBe(false);
    expect(customOk('', '2026-12-01')).toBe(false);
  });

  it('shows the change from the period before', () => {
    expect(homeDelta(120, 100)).toEqual({ dir: 'up', pct: 20 });
    expect(homeDelta(50, 100)).toEqual({ dir: 'down', pct: 50 });
    expect(homeDelta(0, 0)).toEqual({ dir: 'same', pct: 0 });
    expect(homeDelta(80, 0)).toEqual({ dir: 'up', pct: null });
    expect(homeDelta(-20, -10)).toEqual({ dir: 'down', pct: 100 });
  });

  it('warns from 7 days before the end, stronger at 3 and on the last day', () => {
    const sub = (state: string, days_left: number | null) => ({ state, days_left, ends_at: null, auto_renew: false });
    expect(subBanner(sub('active', 8))).toBeNull();
    expect(subBanner(sub('active', 7))).toEqual({ level: 'soon', days: 7, trial: false });
    expect(subBanner(sub('trial', 3))).toEqual({ level: 'close', days: 3, trial: true });
    expect(subBanner(sub('grace', 1))).toEqual({ level: 'last', days: 1, trial: false });
    expect(subBanner(sub('ended', null))).toBeNull();
    expect(subBanner(null)).toBeNull();
    expect(subBannerText({ days: 0, trial: false })).toEqual(['الاشتراك بيخلص النهارده.', undefined]);
    expect(subBannerText({ days: 1, trial: true })).toEqual(['الفترة المجانية بتخلص بكرة.', undefined]);
    expect(subBannerText({ days: 2, trial: false })).toEqual(['الاشتراك بيخلص بعد يومين.', undefined]);
    expect(subBannerText({ days: 5, trial: false })).toEqual(['الاشتراك بيخلص بعد {n} أيام.', { n: '٥' }]);
  });
});

describe('each person orders their home cards (R7.5)', () => {
  const cards = [{ k: 'sales' }, { k: 'services' }, { k: 'debts' }, { k: 'profit' }];
  it('puts the saved order first and keeps the rest in the default order', () => {
    expect(orderCards(cards, ['debts', 'profit']).map((c) => c.k)).toEqual(['debts', 'profit', 'sales', 'services']);
    expect(orderCards(cards, []).map((c) => c.k)).toEqual(['sales', 'services', 'debts', 'profit']);
    expect(orderCards(cards, ['gone', 'sales']).map((c) => c.k)).toEqual(['sales', 'services', 'debts', 'profit']);
  });
  it('moves a card one step and stops at the ends', () => {
    expect(moveCard(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveCard(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
});


describe('Smart Home module preferences (package C)', () => {
  it('keeps a stable default order and moves only valid modules', () => {
    expect(orderHomeModules([])).toEqual(HOME_MODULES.map((m) => m.k));
    expect(orderHomeModules(['favorites', 'unknown', 'summary', 'favorites']).slice(0, 2)).toEqual(['favorites', 'summary']);
    expect(moveHomeModule([], 'numbers', -1).slice(2, 4)).toEqual(['numbers', 'quick']);
    expect(moveHomeModule([], 'summary', -1)).toEqual(HOME_MODULES.map((m) => m.k));
  });

  it('does not let the permanent all-sections route enter the hidden list', () => {
    expect(cleanHomeModuleHide(['attention', 'sections', 'unknown', 'attention'])).toEqual(['attention']);
    expect(HOME_MODULES.find((m) => m.k === 'sections')?.hideable).toBe(false);
  });

  it('reorders only available modules without changing inaccessible slots', () => {
    const all = HOME_MODULES.map((m) => m.k);
    expect(moveHomeModule(all, 'favorites', -1, ['summary', 'favorites', 'sections']))
      .toEqual(['favorites', 'next', 'quick', 'numbers', 'attention', 'chairs', 'unbilled', 'timeline', 'summary', 'sections']);
  });
});
