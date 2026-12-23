const { createServer } = require('node:http');

// A whole public shop, read by the server so the page paints it before any browser call (shop-ssr.spec.ts).
const SSR_SHOP = {
  id: '00000000-0000-0000-0000-000000000018', slug: 'fixture-ssr', name: 'صالون السيرفر', area: 'المعادي', lat: 30, lng: 31,
  photos: [], hours: '', offer: null, rating_avg: 0, rating_count: 0, is_open: true, bookable: true, chairs: [], queue_len: 0,
  free_chairs: 1, google_place_id: null, mode: 'system', services: [{ key: 'hair', name: 'قص شعر', price: 95, duration_min: 25 }], shop_code: 1024,
};

createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'GET' && req.url === '/health') {
    req.resume();
    res.end('{"fixture":true}');
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/shop_public') {
    req.on('end', () => {
      let slug = '';
      try { slug = JSON.parse(body).p_slug; } catch { /* not JSON */ }
      res.end(JSON.stringify(slug === 'fixture-ssr' ? SSR_SHOP : { name: 'صالون الاختبار', slug: 'fixture', area: 'المعادي', photos: [] }));
    });
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/shops_search') {
    req.resume();
    // The shops /explore puts in its HTML (explore-ssr.spec.ts); a trial shop open «everywhere» is left out.
    const card = { area: 'شارع 9', city_name: 'المعادي', photo: null, rating_avg: 4.8, rating_count: 5, min_price: 80, everywhere: false };
    res.end(JSON.stringify({ located: false, radius: null, total: 2, offset: 0, shops: [
      { ...card, id: 'e1', slug: 'fixture-explore', name: 'صالون </script> اكتشف' },
      { ...card, id: 'e2', slug: 'fixture-everywhere', name: 'محل تجربة', everywhere: true },
    ] }));
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/areas_live') {
    req.resume();
    res.end(JSON.stringify([{ name: 'المعادي', lat: 29.96, lng: 31.26, shops: 1 }]));
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/plans_public') {
    req.resume();
    // Public SSR catalogue fixture, not production prices.
    const quote = (egp, intro) => ({ trial: { days: 7 }, month: { egp, intro_egp: intro ?? null, intro_pct: intro ? 50 : 0 }, year: { egp: egp * 10, intro_pct: 0 } });
    res.end(JSON.stringify([
      { key: 'system', name: 'سيستم الاختبار', tier: 3, mode: 'system', public_listing: false, public_offer: false, monthly_tickets: null, max_staff: 5, max_chairs: 5, ...quote(150) },
      { key: 'start', name: 'أساسي الاختبار', tier: 3, mode: 'simple', public_listing: true, monthly_tickets: 100, max_staff: 2, ...quote(500, 250) },
      { key: 'pro', name: 'مخفي الاختبار', tier: 2, mode: 'system', signup_hidden: true, monthly_tickets: 500, ...quote(1000) },
    ]));
  } else {
    req.resume();
    res.statusCode = 404;
    res.end('null');
  }
}).listen(3199, '127.0.0.1');
