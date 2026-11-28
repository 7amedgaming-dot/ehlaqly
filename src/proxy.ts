import { NextRequest, NextResponse } from 'next/server';
import { publicRoute } from '@/lib/public-route';
import { iosRoute, isEhlaqlyIos } from '@/lib/ios-app';
import { publicBarberLink, publicShopLink } from '@/lib/server/shop-link';

export async function proxy(request: NextRequest) {
  if (isEhlaqlyIos(request.headers.get('user-agent') ?? '')) {
    const path = iosRoute(request.nextUrl.pathname);
    if (path) {
      const result = NextResponse.redirect(new URL(path, request.url));
      result.headers.set('Cache-Control', 'private, no-store');
      result.headers.set('Vary', 'User-Agent');
      return result;
    }
  }
  const route = publicRoute(request.nextUrl.pathname, request.nextUrl.searchParams.get('preview') === '1');
  const missing = () => NextResponse.rewrite(new URL('/__ehlaqly/missing', request.url), { status: 404 });
  if (route.kind === 'pass') return NextResponse.next();
  if (route.kind === 'missing') return missing();
  if (route.kind === 'barber') return await publicBarberLink(route.id) === null ? missing() : NextResponse.next();

  const shop = await publicShopLink(route.slug);
  if (shop === null) return missing();
  if (route.kind === 'short-shop') {
    const target = request.nextUrl.clone();
    target.pathname = `/s/${encodeURIComponent(route.slug)}`;
    return NextResponse.redirect(target);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/s/:slug', '/screen/:slug', '/b/:id', '/r/:id', '/:slug(s-[a-f0-9]{10})', '/barbers', '/app', '/admin/:path*', '/auth/connect'],
};
