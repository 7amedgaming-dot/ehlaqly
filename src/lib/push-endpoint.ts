/**
 * Web Push endpoints the server may send to: the browser push services only. The database refuses any
 * other address (push_endpoint_ok in 20261212000139_security_audit_fixes.sql); /api/push/flush checks it
 * again before it sends, so a row that slipped in can never make the server call another host (SSRF).
 * Keep the pattern the same as the SQL one.
 */
const PUSH_SERVICE = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

export function pushEndpointOk(endpoint: string): boolean {
  return endpoint.length <= 800 && PUSH_SERVICE.test(endpoint);
}
