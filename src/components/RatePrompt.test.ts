import { describe, expect, it } from 'vitest';
import { shouldAsk } from './RatePrompt';

/** A tiny Storage stand-in. */
function mem(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}

describe('rate / follow prompt', () => {
  it('asks on the third app open, counts each open once, and never after it was shown', () => {
    const local = mem();
    const open = () => shouldAsk({ local, session: mem() });   // a new app open = fresh sessionStorage
    expect(open()).toBe(false);
    expect(open()).toBe(false);
    const session = mem();
    expect(shouldAsk({ local, session })).toBe(true);
    expect(shouldAsk({ local, session })).toBe(true);           // same open: not counted twice
    expect(local.getItem('ehlaqly:opens')).toBe('3');
    local.setItem('ehlaqly:rate-asked', '1');
    expect(open()).toBe(false);
  });
});
