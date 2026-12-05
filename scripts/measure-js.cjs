#!/usr/bin/env node
/**
 * R29.1 first-load JavaScript per page, from a finished `next build`.
 * Reads each prerendered page (.next/server/app/<route>.html), takes the scripts it loads before any interaction
 * (<script src> and preloads under /_next/static) and sums their size raw and gzipped.
 *   node scripts/measure-js.cjs            → table for the main pages
 *   node scripts/measure-js.cjs --json     → the same as JSON (to compare before / after)
 * Only static pages have an HTML file; dynamic ones (/s/[slug], /r/[id]) are measured in the browser.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const NEXT = path.resolve(__dirname, '../.next');
const PAGES = ['index', 'explore', 'bookings', 'barber', 'admin', 'settings', 'login', 'ticket', 'barbers'];

function measure(route) {
  const file = path.join(NEXT, 'server/app', `${route}.html`);
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8');
  const srcs = new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+?\.js)"/g)].map((m) => m[1])
    .filter((s) => !s.includes('/polyfills-')));   // noModule: modern browsers never load it
  let raw = 0, gz = 0;
  for (const s of srcs) {
    const p = path.join(NEXT, 'static', decodeURIComponent(s.replace('/_next/static/', '')));
    if (!fs.existsSync(p)) continue;
    const b = fs.readFileSync(p);
    raw += b.length;
    gz += zlib.gzipSync(b, { level: 9 }).length;
  }
  return { route: route === 'index' ? '/' : `/${route}`, files: srcs.size, raw, gz };
}

if (!fs.existsSync(NEXT)) { console.error('Run `next build` first.'); process.exit(1); }
const rows = PAGES.map(measure).filter(Boolean);
if (process.argv.includes('--json')) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }
const kb = (n) => (n / 1024).toFixed(1).padStart(7);
console.log('page            files   raw KB   gzip KB');
for (const r of rows) console.log(`${r.route.padEnd(15)} ${String(r.files).padStart(5)}  ${kb(r.raw)}  ${kb(r.gz)}`);
