const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const SHORT_SHOP_SLUG = /^s-[a-f0-9]{10}$/;

type PublicRoute = { kind: 'pass' } | { kind: 'missing' } | { kind: 'shop' | 'short-shop'; slug: string } | { kind: 'barber'; id: string };

export function publicRoute(pathname: string, preview: boolean): PublicRoute {
  const [, prefix, raw] = pathname.split('/');
  if (SHORT_SHOP_SLUG.test(prefix) && !raw) return { kind: 'short-shop', slug: prefix };
  if (!raw) return { kind: 'pass' };

  let id: string;
  try { id = decodeURIComponent(raw); } catch { return { kind: 'missing' }; }
  if (prefix === 'r') return UUID.test(id) ? { kind: 'pass' } : { kind: 'missing' };
  if (prefix === 'b') return UUID.test(id) ? { kind: 'barber', id } : { kind: 'missing' };
  if (prefix === 's' && preview) return { kind: 'pass' };
  if (prefix === 's' || prefix === 'screen') return { kind: 'shop', slug: id };
  return { kind: 'pass' };
}
