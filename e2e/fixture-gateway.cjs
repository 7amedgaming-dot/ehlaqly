const { createServer } = require('node:http');

createServer((req, res) => {
  req.resume();
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'GET' && req.url === '/health') {
    res.end('{"fixture":true}');
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/shop_public') {
    res.end(JSON.stringify({ name: 'صالون الاختبار', slug: 'fixture', area: 'المعادي', photos: [] }));
  } else if (req.method === 'POST' && req.url === '/rest/v1/rpc/plans_public') {
    res.end('[]');
  } else {
    res.statusCode = 404;
    res.end('null');
  }
}).listen(3199, '127.0.0.1');
