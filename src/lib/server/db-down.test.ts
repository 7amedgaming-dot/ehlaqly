import { expect, it } from 'vitest';
import { logLine } from './db-down';

it('logs the title of an HTML error page, not the whole page', () => {
  const page = '<!DOCTYPE html>\n<html><head>\n<title>supabase.co | 522: Connection timed out</title></head>\n<body>long</body></html>';
  expect(logLine(`push flush: claim failed: ${page}`)).toBe('push flush: claim failed: supabase.co | 522: Connection timed out');
  expect(logLine('claim failed: <!doctype html><p>x')).toBe('claim failed: HTML error page');
  expect(logLine('db: 57014 canceling statement due to statement timeout')).toBe('db: 57014 canceling statement due to statement timeout');
});
