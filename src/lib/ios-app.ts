const IOS_AGENT = /\bEhlaqlyIOS\b/;

export function isEhlaqlyIos(userAgent: string): boolean {
  return IOS_AGENT.test(userAgent);
}

export function iosRoute(path: string): string | null {
  const segment = path.split('/')[1];
  if (segment === 'barbers') return '/barber';
  if (segment === 'app' || segment === 'admin' || segment === 'auth' && path.startsWith('/auth/connect')) return '/explore';
  return null;
}

export function iosBookingLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://ehlaqly.com' || url.username || url.password) return null;
    if (!/^\/(?:s\/[a-z0-9-]+|s-[a-f0-9]{10}|r\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i.test(url.pathname)) return null;
    return url.pathname;
  } catch { return null; }
}
