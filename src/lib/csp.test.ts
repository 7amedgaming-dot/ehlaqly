import { afterEach, describe, expect, it, vi } from 'vitest';
import { CSP_ENFORCED, CSP_REPORT_PATH, cspReportOnly, cspViolation } from './csp';
import { POST } from '@/app/api/csp-report/route';

const directives = (p: string) => new Map(p.split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v]; }));

describe('cspReportOnly', () => {
  const env = {
    supabaseUrl: 'https://abc.supabase.co',
    sentryDsn: 'https://publickey@o1.ingest.de.sentry.io/42',
    metaPixel: true,
  };

  it('allows the database over https and wss, and Sentry by origin without its key', () => {
    const d = directives(cspReportOnly(env));
    expect(d.get('connect-src')).toEqual(expect.arrayContaining(["'self'", 'https://abc.supabase.co', 'wss://abc.supabase.co', 'https://o1.ingest.de.sentry.io']));
    expect(cspReportOnly(env)).not.toContain('publickey');
    expect(d.get('img-src')).toContain('https://abc.supabase.co');
  });

  it('keeps the enforced rules and reports to the site itself', () => {
    const d = directives(cspReportOnly(env));
    for (const rule of CSP_ENFORCED.split('; ')) expect(cspReportOnly(env)).toContain(rule);
    expect(d.get('report-uri')).toEqual([CSP_REPORT_PATH]);
    expect(d.get('script-src')).not.toContain("'unsafe-eval'");
    expect(d.get('script-src')).toContain("'wasm-unsafe-eval'"); // Arabic names on the map
  });

  it('lists Meta only when the pixel is on, and skips unset or bad URLs', () => {
    const p = cspReportOnly({ supabaseUrl: 'not a url', sentryDsn: '' });
    expect(p).not.toContain('facebook');
    expect(p).not.toContain('undefined');
    expect(p).not.toContain('null');
    expect(directives(p).get('connect-src')).toEqual(["'self'", 'https://tiles.openfreemap.org']);
    expect(cspReportOnly(env)).toContain('https://connect.facebook.net');
    expect(directives(cspReportOnly(env)).get('img-src')).toEqual(expect.arrayContaining(['https://connect.facebook.net', 'https://www.facebook.com']));
    expect(directives(p).get('img-src')).not.toContain('https://connect.facebook.net');
    // the pixel's gateway: exact hosts, never a whole cloud domain
    expect(directives(cspReportOnly(env)).get('connect-src')).toEqual(expect.arrayContaining([
      'https://8b-ffbbe167ddcc42afb5f860276d91024e.ecs.us-west-2.on.aws', 'https://vwdb33u4tj1q.cloud.run', 'properties:']));
    expect(cspReportOnly(env)).not.toContain('*');
  });
});

describe('cspViolation', () => {
  it('keeps the directive, the blocked origin and the first path segment only', () => {
    const v = cspViolation(JSON.stringify({ 'csp-report': {
      'document-uri': 'https://ehlaqly.com/share/secret-token?x=1',
      'effective-directive': 'connect-src',
      'blocked-uri': 'https://evil.example/steal?phone=0100',
    } }));
    expect(v).toEqual({ directive: 'connect-src', blocked: 'https://evil.example', page: '/share' });
  });

  it('reads Reporting API bodies and inline / eval keywords', () => {
    expect(cspViolation(JSON.stringify([{ type: 'csp-violation', body: { documentURL: 'https://ehlaqly.com/', effectiveDirective: 'script-src-elem', blockedURL: 'inline' } }])))
      .toEqual({ directive: 'script-src-elem', blocked: 'inline', page: '/' });
    expect(cspViolation(JSON.stringify({ 'csp-report': { 'violated-directive': 'script-src', 'blocked-uri': 'eval' } })))
      .toEqual({ directive: 'script-src', blocked: 'eval', page: '/' });
  });

  it('rejects anything else', () => {
    expect(cspViolation('nope')).toBeNull();
    expect(cspViolation('{}')).toBeNull();
    expect(cspViolation(JSON.stringify({ 'csp-report': { 'effective-directive': '<script>' } }))).toBeNull();
  });
});

describe('POST /api/csp-report', () => {
  afterEach(() => vi.restoreAllMocks());
  const send = (body: string) => POST(new Request('https://example.invalid/api/csp-report', { method: 'POST', body }));
  const report = JSON.stringify({ 'csp-report': { 'document-uri': 'https://ehlaqly.com/r/123', 'effective-directive': 'img-src', 'blocked-uri': 'https://cdn.example/a.png' } });

  it('logs a new kind once, then stays quiet', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await send(report)).status).toBe(204);
    expect((await send(report)).status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe('csp report-only: img-src https://cdn.example /r');
  });

  it('refuses bad or oversized bodies', async () => {
    expect((await send('x')).status).toBe(400);
    expect((await send('x'.repeat(20_000))).status).toBe(400);
  });
});
