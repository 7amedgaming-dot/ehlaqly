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
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/plans_public') {
    req.resume();
    res.end('[]');
  } else {
    req.resume();
    res.statusCode = 404;
    res.end('null');
  }
}).listen(3199, '127.0.0.1');
