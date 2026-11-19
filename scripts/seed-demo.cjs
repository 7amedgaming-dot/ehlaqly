/**
 * The owner's demo account «تيست» (sign in with 0000 / 0000 — see src/app/api/demo/route.ts).
 * A barber with a small shop shown with the test badge (like the test barber), so it can open the barber
 * screen and also browse and book as a customer. Its real password is long and random and never
 * used: the server signs it in only for the exact demo login. Safe to run again.
 * Remove it with: node scripts/seed-demo.cjs --remove
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');

const ENV = path.join(__dirname, '..', '.env.local');
const env = {};
for (const l of fs.readFileSync(ENV, 'utf8').split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1'); }
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const EMAIL = '0000@demo.ehlaqly.app';   // same as DEMO_EMAIL in src/lib/demo-login.ts
const NAME = 'تيست';

(async () => {
  const pg = new Client({ connectionString: (env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL).replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    const found = await pg.query('select id from auth.users where lower(email) = $1', [EMAIL]);
    if (process.argv.includes('--remove')) {
      if (found.rows[0]) {
        await pg.query('delete from shops where owner_id = $1', [found.rows[0].id]);
        await pg.query('delete from auth.users where id = $1', [found.rows[0].id]);
      }
      console.log('removed demo account');
      return;
    }

    const hdr = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
    const password = crypto.randomBytes(24).toString('base64url');   // never shown or stored
    let uid = found.rows[0]?.id;
    if (!uid) {
      const r = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: hdr,
        body: JSON.stringify({ email: EMAIL, password, email_confirm: true, user_metadata: { name: NAME, demo: true } }) });
      if (!r.ok) throw new Error('create user failed: ' + r.status);
      uid = (await r.json()).id;
    } else {
      const r = await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'PUT', headers: hdr, body: JSON.stringify({ password, email_confirm: true }) });
      if (!r.ok) throw new Error('update user failed: ' + r.status);
    }
    await pg.query(`insert into profiles (id, role, full_name) values ($1, 'barber', $2)
                    on conflict (id) do update set role = 'barber', full_name = excluded.full_name`, [uid, NAME]);

    // The demo shop: verified so the barber screen works fully, «everywhere» = shown with the test badge.
    let sid = (await pg.query('select id from shops where owner_id = $1 limit 1', [uid])).rows[0]?.id;
    if (!sid) {
      sid = (await pg.query(`insert into shops (owner_id, name, slug, area, lat, lng, hours, invite_code)
        values ($1, 'محل تيست', 'demo-test-' || substr(md5(random()::text), 1, 6), 'تجربة', 30.0444, 31.2357, 'كل يوم من 10 الصبح لـ 12 بالليل', upper(substr(md5(random()::text), 1, 6)))
        returning id`, [uid])).rows[0].id;
      let pos = 0;
      for (const b of ['تيست', 'كرسي 2']) await pg.query('insert into chairs (shop_id, position, barber_name) values ($1, $2, $3)', [sid, pos++, b]);
    }
    for (const [k, v] of Object.entries({ hair: 100, beard: 50, both: 140, kids: 70 })) {
      await pg.query('insert into shop_services (shop_id, key, price) values ($1, $2, $3) on conflict (shop_id, key) do update set price = excluded.price', [sid, k, v]);
    }
    await pg.query(`update shops set is_verified = true, everywhere = true, is_open = true where id = $1`, [sid]);
    await pg.query(`insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew)
                    values ($1, 'pro', 'year', 'active', now() + interval '1 year', false)
                    on conflict (shop_id) do update set plan = 'pro', cycle = 'year', status = 'active', period_end = now() + interval '1 year', trial_ends_at = null`, [sid]);
    await pg.query('select refresh_shop_counts($1)', [sid]);
    console.log('demo account ready (sign in with 0000 / 0000)');
  } finally { await pg.end(); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
