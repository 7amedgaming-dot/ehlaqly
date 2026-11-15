import { NextRequest } from 'next/server';

export async function GET(req: NextRequest) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  const name = req.nextUrl.searchParams.get('name') ?? '';
  if (!key) return new Response(null, { status: 503 });
  if (!/^places\/[\w-]+\/photos\/[\w~.-]+$/.test(name)) return new Response(null, { status: 400 });

  const url = new URL(`https://places.googleapis.com/v1/${name}/media`);
  url.searchParams.set('maxWidthPx', '640');
  url.searchParams.set('key', key);
  const upstream = await fetch(url, { cache: 'no-store' });
  if (!upstream.ok || !upstream.body) return new Response(null, { status: 404 });
  return new Response(upstream.body, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
      'Cache-Control': 'no-store',
    },
  });
}
