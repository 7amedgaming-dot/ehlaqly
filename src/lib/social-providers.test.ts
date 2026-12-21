import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('social provider availability', () => {
  async function loadProviders() {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key');
    return (await import('./sb')).socialProviders;
  }

  it('keeps Google available on a settings network failure when requested', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const providers = await loadProviders();
    expect(await providers(true)).toEqual({ google: true, apple: false, facebook: false });
    expect(await providers()).toEqual({ google: false, apple: false, facebook: false });
  });

  it('honors an explicit disabled Google setting', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ external: { google: false, facebook: true } }),
    }));
    const providers = await loadProviders();
    expect(await providers(true)).toEqual({ google: false, apple: false, facebook: true });
  });

  it('handles an unsuccessful settings response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    const providers = await loadProviders();
    expect((await providers(true)).google).toBe(true);
  });
});
