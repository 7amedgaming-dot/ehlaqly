/**
 * Development test data: two barber shops («Hamed (test)», «Maher (test)»), their owners, a worker,
 * three customers and an admin, with bookings in different states, a review and a pending plan payment.
 *
 * Everything is created through the REAL app paths: Supabase Auth for the accounts, then the same
 * database functions the app calls (register_owner, book, shop_respond, ...), signed in as each user.
 * So the data obeys every business rule, and the run itself checks sign-in and role access.
 *
 *   node scripts/seed-dev.cjs --staging   add the test data, then print a report
 *   node scripts/seed-dev.cjs --staging --remove --confirm-removal   only with explicit owner approval and backup
 *
 * Needs in .env.local: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
 * All test accounts share one password, saved in .env.local as SEED_DEV_PASSWORD (never printed).
 * Test phones are 0159999xxxx; the admin is admin@ehlaqly.test (.test is a reserved, never-real domain).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Both creation and removal must use the dedicated staging checkout.
const args = process.argv.slice(2);
const removing = args.includes('--remove');
const expected = removing ? ['--staging', '--remove', '--confirm-removal'] : ['--staging'];
if (args.length !== expected.length || !expected.every(flag => args.includes(flag))) {
  console.error('Refusing fixture changes. Use --staging only. Cleanup requires explicit approval and confirmation.');
  process.exit(1);
}

const ENV = path.join(__dirname, '..', '.env.local');
const env = {};
for (const l of fs.readFileSync(ENV, 'utf8').split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1'); }
const URL_ = 'https://skqqziqnfvfwjjdbqavc.supabase.co';
if (![URL_, URL_ + '/'].includes(env.NEXT_PUBLIC_SUPABASE_URL)) {
  console.error('Refusing fixture changes outside the designated staging project.');
  process.exit(1);
}
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
if (!ANON || !SERVICE) { console.error('Missing Supabase settings in .env.local'); process.exit(1); }

const phoneEmail = (local) => `20${local.slice(1)}@phone.ehlaqly.app`;   // same as phoneLogin() in src/lib/phone.ts
const USERS = {
  admin: { name: 'Test Admin', phone: '01599990000', email: 'admin@ehlaqly.test' },
  hamed: { name: 'Hamed Test', phone: '01599990001' },
  maher: { name: 'Maher Test', phone: '01599990002' },
  worker: { name: 'Worker Test', phone: '01599990003' },
  c1: { name: 'Customer One Test', phone: '01599990011' },
  c2: { name: 'Customer Two Test', phone: '01599990012' },
  c3: { name: 'Customer Three Test', phone: '01599990013' },
};
for (const u of Object.values(USERS)) u.email ??= phoneEmail(u.phone);

const svc = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
async function http(method, url, headers, body) {
  const r = await fetch(url, { redirect: 'error', method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) throw new Error(`${method} ${url.replace(URL_, '')} → ${r.status} ${data?.message ?? data?.msg ?? data?.error_description ?? text}`.slice(0, 300));
  return data;
}
const rest = (method, q, body, extra = {}) => http(method, `${URL_}/rest/v1/${q}`, { ...svc, ...extra }, body);

/** Every test account that exists now (matched by its exact e-mail). */
async function existing() {
  const want = new Map(Object.entries(USERS).map(([k, u]) => [u.email, k]));
  const found = {};
  for (let page = 1; ; page++) {
    const r = await http('GET', `${URL_}/auth/v1/admin/users?page=${page}&per_page=200`, svc);
    for (const u of r.users ?? []) if (want.has(u.email)) found[want.get(u.email)] = u.id;
    if (!r.users || r.users.length < 200) break;
  }
  return found;
}

async function remove() {
  const found = await existing();
  const ids = Object.values(found);
  if (!ids.length) { console.log('No test accounts found. Nothing to remove.'); return; }
  const list = `(${ids.join(',')})`;
  const shops = await rest('DELETE', `shops?owner_id=in.${list}&select=name`, undefined, { Prefer: 'return=representation' });
  console.log(`Deleted ${shops.length} test shop(s): ${shops.map((s) => s.name).join(', ') || '-'} (their chairs, bookings, invoices and reviews go with them)`);
  // Anything a test customer left in a shop that is not a test shop (should be nothing).
  const left = await rest('DELETE', `tickets?customer_id=in.${list}&select=id`, undefined, { Prefer: 'return=representation' });
  if (left.length) console.log(`Deleted ${left.length} test booking(s) in other shops`);
  let failed = 0;
  for (const [k, id] of Object.entries(found)) {
    try { await http('DELETE', `${URL_}/auth/v1/admin/users/${id}`, svc); console.log(`Deleted account ${USERS[k].name}`); }
    catch (e) { failed++; console.log(`Could not delete ${USERS[k].name}: ${e.message}`); }
  }
  console.log(failed ? `Done with ${failed} problem(s) above.` : 'All test data removed.');
}

const report = [];
const ok = (what, detail = '') => { report.push(['✔', what, detail]); };
const bad = (what, detail = '') => { report.push(['✘', what, detail]); };
async function check(what, fn, expectFail = false) {
  try { const r = await fn(); if (expectFail) bad(what, 'was allowed, should be refused'); else ok(what, typeof r === 'string' ? r : ''); return r; }
  catch (e) { if (expectFail) ok(what, 'refused as expected'); else bad(what, e.message); return null; }
}

async function seed() {
  if (Object.keys(await existing()).length) {
    console.error('Test data already exists. Keep the existing fixtures.');
    process.exit(1);
  }
  let password = env.SEED_DEV_PASSWORD;
  if (!password) {
    password = 'Test-' + crypto.randomBytes(6).toString('base64url');
    fs.appendFileSync(ENV, `\n# Password of every seed-dev test account (scripts/seed-dev.cjs)\nSEED_DEV_PASSWORD=${password}\n`);
  }

  // 1. Accounts (as the app's /api/account does), then a real password sign-in for each.
  const tok = {};
  for (const [k, u] of Object.entries(USERS)) {
    const created = await http('POST', `${URL_}/auth/v1/admin/users`, svc,
      { email: u.email, password, email_confirm: true, user_metadata: { name: u.name, phone: u.phone, test: true }, app_metadata: { made_by: 'ehlaqly-server' } });
    u.id = created.id;
    const s = await check(`sign in: ${u.name}`, () => http('POST', `${URL_}/auth/v1/token?grant_type=password`,
      { apikey: ANON, 'Content-Type': 'application/json' }, { email: u.email, password }));
    if (!s) throw new Error(`Sign-in failed for ${u.name}; stopping. Review partial fixtures with the owner.`);
    tok[k] = s.access_token;
  }
  const rpc = (k, fn, args = {}) => http('POST', `${URL_}/rest/v1/rpc/${fn}`,
    { apikey: ANON, Authorization: `Bearer ${tok[k]}`, 'Content-Type': 'application/json' }, args);
  const anon = (fn, args = {}) => http('POST', `${URL_}/rest/v1/rpc/${fn}`, { apikey: ANON, 'Content-Type': 'application/json' }, args);

  for (const [k, u] of Object.entries(USERS)) await rpc(k, 'ensure_profile', { p_name: u.name, p_phone: u.phone });
  // Admin accounts are made by the platform owner in the database; there is no sign-up for them.
  await rest('PATCH', `profiles?id=eq.${USERS.admin.id}`, { role: 'admin' });
  // Barbers and workers need a linked e-mail before they open or join a shop (has_gmail). The app saves it
  // in recovery_emails after the e-mailed code (/api/email/confirm); here the server saves it directly.
  // .test never delivers, so no code or mail goes anywhere.
  for (const k of ['hamed', 'maher', 'worker']) {
    await rest('POST', 'recovery_emails', { user_id: USERS[k].id, email: `${k}.seed@ehlaqly.test` }, { Prefer: 'resolution=merge-duplicates' });
  }

  // 2. Shops, registered by their owners exactly like the barber sign-up does.
  const H = await rpc('hamed', 'register_owner', { p_name: USERS.hamed.name, p_phone: USERS.hamed.phone, p_shop_name: 'Hamed (test)',
    p_area: 'المعادي، القاهرة', p_lat: 29.9602, p_lng: 31.2569, p_hours: 'كل يوم من 10 الصبح لـ 12 بالليل',
    p_barbers: ['Hamed', 'Ahmed', 'Karim'], p_prices: { hair: 100, beard: 50, both: 140, kids: 70, wash: 30 } });
  const M = await rpc('maher', 'register_owner', { p_name: USERS.maher.name, p_phone: USERS.maher.phone, p_shop_name: 'Maher (test)',
    p_area: 'مدينة نصر، القاهرة', p_lat: 30.0566, p_lng: 31.3301, p_hours: 'كل يوم من 11 الصبح لـ 11 بالليل',
    p_barbers: ['Maher', 'Sayed'], p_prices: { hair: 80, beard: 40, both: 110 } });
  await rpc('hamed', 'shop_choose_tier', { p_shop: H, p_plan: 'pro' });     // «محل بسيستم»: chairs and a moving queue
  await rpc('maher', 'shop_choose_tier', { p_shop: M, p_plan: 'start' });   // «محل بسيط»: requests on the phone
  await check('admin activates Hamed (test)', () => rpc('admin', 'admin_set_verified', { p_shop: H, p_verified: true }));
  await check('admin activates Maher (test)', () => rpc('admin', 'admin_set_verified', { p_shop: M, p_verified: true }));

  // 3. A worker uses the invite code and Hamed approves the request.
  const code = await rpc('hamed', 'shop_invite_code', { p_shop: H });
  const join = await check('worker requests to join Hamed', () => rpc('worker', 'request_shop_join', { p_name: USERS.worker.name, p_phone: USERS.worker.phone, p_code: code }));
  if (join?.id) await check('Hamed approves the worker', () => rpc('hamed', 'shop_join_decide', { p_shop: H, p_request: join.id, p_accept: true }));

  // 4. Bookings in different states.
  const accept = async (owner, r) => { if (r.status === 'requested') await rpc(owner, 'shop_respond', { p_request: r.request_id, p_accept: true }); };
  // c1: booked at Hamed now → accepted → finished and paid → 5-star review.
  const r1 = await check('customer 1 books Hamed now', () => rpc('c1', 'book', { p_shop: H, p_members: [['hair', 'beard']] }));
  if (r1) {
    await check('Hamed accepts customer 1', () => accept('hamed', r1));
    const t1 = r1.ticket_ids[0];
    await check('Hamed closes customer 1 as done', () => rpc('hamed', 'shop_close_ticket', { p_ticket: t1, p_outcome: 'done' }));
    await check('customer 1 leaves a review', () => rpc('c1', 'rate_visit', { p_ticket: t1, p_stars: 5, p_comment: 'Great cut (test review)' }));
  }
  // c2: asks Maher now → left waiting for Maher to accept.
  await check('customer 2 asks Maher (left waiting)', () => rpc('c2', 'book', { p_shop: M, p_members: [['hair']] }));
  // c3: appointment at Hamed tomorrow 3 pm (Cairo) for two people → accepted.
  const cairoTomorrow3pm = (() => {
    const d = new Date(Date.now() + 24 * 3600e3);
    const ymd = d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    // Egypt switches between UTC+2 and UTC+3 (summer time): read the offset for that day.
    const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', timeZoneName: 'longOffset' })
      .format(d).match(/GMT([+-]\d\d:\d\d)/)?.[1] ?? '+02:00';
    return new Date(`${ymd}T15:00:00${off}`).toISOString();
  })();
  const r3 = await check('customer 3 books Hamed tomorrow 3 pm (2 people)', () => rpc('c3', 'book', { p_shop: H, p_members: [['hair'], ['kids']], p_at: cairoTomorrow3pm }));
  if (r3) await check('Hamed accepts customer 3', () => accept('hamed', r3));

  // 5. Maher orders a plan and reports the transfer → waits in the admin's payments list.
  const inv = await check('Maher orders a monthly plan (Vodafone Cash)', () => rpc('maher', 'plan_order', { p_shop: M, p_plan: 'start', p_cycle: 'month', p_method: 'vodafone_cash' }));
  // The app sends the transfer with a photo of it (submit_subscription_transfer); a 1×1 PNG stands in for it.
  const receiptPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  if (inv) await check('Maher reports the transfer', () => rpc('maher', 'submit_subscription_transfer',
    { p_invoice: inv.id, p_payer: USERS.maher.phone, p_ref: 'TEST-0001', p_mime: 'image/png', p_image: receiptPng }));

  // 6. Who is who, and who may do what (the database rules, not the screens).
  const expected = { admin: 'admin', hamed: 'barber', maher: 'barber', c1: 'customer', c2: 'customer', c3: 'customer' };
  for (const k of Object.keys(USERS)) {
    const w = await rpc(k, 'whoami');
    const got = w.is_admin ? 'admin' : w.role;
    (!expected[k] || expected[k] === got) ? ok(`role of ${USERS[k].name}`, got) : bad(`role of ${USERS[k].name}`, `${got}, expected ${expected[k]}`);
  }
  await check('admin sees the stats', () => rpc('admin', 'admin_stats'));
  await check('admin sees Maher\'s pending payment', async () => {
    const list = await rpc('admin', 'admin_pending_payments');
    if (!list.some((p) => p.shop === 'Maher (test)')) throw new Error('not in the list');
    return 'listed';
  });
  await check('customer cannot open the admin stats', () => rpc('c1', 'admin_stats'), true);
  await check('barber cannot open the admin stats', () => rpc('hamed', 'admin_stats'), true);
  await check('Hamed cannot see Maher\'s requests', () => rpc('hamed', 'shop_requests', { p_shop: M }), true);
  await check('Maher sees his own waiting request', async () => {
    const list = await rpc('maher', 'shop_requests', { p_shop: M });
    if (!JSON.stringify(list).includes('Customer Two')) throw new Error('request not shown');
    return 'shown';
  });
  await check('worker sees Hamed\'s desk info', () => rpc('worker', 'staff_me', { p_shop: H }));
  await check('a visitor (not signed in) finds Hamed near Maadi', async () => {
    const list = await anon('nearby_shops', { p_lat: 29.9602, p_lng: 31.2569, p_radius_km: 5 });
    if (!list.some((s) => s.id === H)) throw new Error('not in nearby results');
    return 'found';
  });

  const slugs = await rest('GET', `shops?id=in.(${H},${M})&select=name,slug`);
  console.log('\nTest data ready. Shop pages:');
  for (const s of slugs) console.log(`  ${s.name}: /s/${s.slug}`);
  console.log('\nAccounts (password: SEED_DEV_PASSWORD in .env.local):');
  for (const u of Object.values(USERS)) console.log(`  ${u.name.padEnd(20)} ${u === USERS.admin ? u.email + '  (admin sign-in: /admin/login)' : u.phone}`);
  console.log('\nChecks:');
  for (const [s, what, d] of report) console.log(`  ${s} ${what}${d ? ' · ' + d : ''}`);
  const fails = report.filter((r) => r[0] === '✘').length;
  console.log(fails ? `\n${fails} check(s) failed.` : '\nAll checks passed.');
  if (fails) process.exitCode = 1;
}

(removing ? remove() : seed()).catch((e) => { console.error(e.message); process.exitCode = 1; });
