import type { BrowserContext, Page, Route } from '@playwright/test';

export const ID = '00000000-0000-0000-0000-000000000017';
type Role = 'admin' | 'barber' | 'customer';
type Reply = (name: string, route: Route) => Promise<void> | undefined;

/** Fake account state and isolated network replies. No browser test uses production credentials or writes to a real service. */
export async function useFixture(context: BrowserContext, role: Role, reply?: Reply, { askLocation = false } = {}) {
  const user = { id: ID, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const encode = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
  const session = {
    user, access_token: `${encode({ alg: 'HS256' })}.${encode({ sub: ID, exp })}.fixture`,
    refresh_token: 'fixture', expires_at: exp, token_type: 'bearer',
  };
  await context.addInitScript(({ session, role, id, askLocation }) => {
    if (!askLocation) sessionStorage.setItem('ehlaqly:location-later', '1');   // the location sheet has its own tests
    localStorage.setItem('ehlaqly-auth', JSON.stringify(session));
    localStorage.setItem('ehlaqly:app', JSON.stringify({
      v: 1, me: { loggedIn: true, role, name: 'حساب اختباري', phone: '01000000000' },
      location: { lat: 30, lng: 31, label: '' }, locationSet: false,
    }));
    localStorage.setItem(`ehlaqly:tour:v1:${id}`, 'seen');
  }, { session, role, id: ID, askLocation });
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === 'http://localhost:3179') return req.method() === 'GET' ? route.continue() : route.abort();
    if (url.origin !== 'http://127.0.0.1:3199') return route.abort();
    const name = url.pathname.split('/').at(-1) ?? '';
    const replies: Record<string, unknown> = {
      user, profiles: { role, full_name: 'حساب اختباري', phone: '01000000000', phone_verified: true },
      whoami: { id: ID, role, is_admin: role === 'admin' }, my_settings: null, app_flags: {},
      my_favorite_ids: { shops: [], chairs: [] },
    };
    return reply?.(name, route) ?? route.fulfill({ json: Object.hasOwn(replies, name) ? replies[name] : [] });
  });
}

export async function openFixture(page: Page, path: string) {
  await page.goto(path);
  await page.locator('a[href="#main"]').first().waitFor({ state: 'attached' });
}
