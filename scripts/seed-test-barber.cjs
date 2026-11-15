/**
 * Creates (or refreshes) the team's test barber «محمد حامد»: الفئة الأولى (unlimited), every feature on,
 * shown to customers everywhere in Egypt with a test badge. Safe to run again.
 * Login: phone + password saved in .env.local as TEST_BARBER_PHONE / TEST_BARBER_PASSWORD (never printed).
 * Remove it with: node scripts/seed-test-barber.cjs --remove
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');

const ENV = path.join(__dirname, '..', '.env.local');
const env = {};
for (const l of fs.readFileSync(ENV, 'utf8').split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1'); }
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const PHONE = env.TEST_BARBER_PHONE || '01000000001';
const EMAIL = `20${PHONE.slice(1)}@phone.ehlaqly.app`;   // international number, same as phoneLogin() in src/lib/phone.ts
const SHOP = 'محمد حامد';

(async () => {
  const pg = new Client({ connectionString: (env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL).replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    const found = await pg.query('select id from auth.users where email = $1', [EMAIL]);
    if (process.argv.includes('--remove')) {
      if (found.rows[0]) {
        await pg.query('delete from shops where owner_id = $1', [found.rows[0].id]);
        await pg.query('delete from auth.users where id = $1', [found.rows[0].id]);
      }
      console.log('removed test barber');
      return;
    }

    // 1. The barber's account (password kept in .env.local only).
    let password = env.TEST_BARBER_PASSWORD;
    if (!password) {
      password = crypto.randomBytes(6).toString('base64url');
      fs.appendFileSync(ENV, `\nTEST_BARBER_PHONE=${PHONE}\nTEST_BARBER_PASSWORD=${password}\n`);
    }
    let uid = found.rows[0]?.id;
    const hdr = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
    if (!uid) {
      const r = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: hdr,
        body: JSON.stringify({ email: EMAIL, password, email_confirm: true, user_metadata: { name: SHOP, phone: PHONE, test: true } }) });
      if (!r.ok) throw new Error('create user failed: ' + r.status);
      uid = (await r.json()).id;
    } else {
      await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'PUT', headers: hdr, body: JSON.stringify({ password }) });
    }
    await pg.query(`insert into profiles (id, role, full_name, phone) values ($1, 'barber', $2, $3)
                    on conflict (id) do update set role = 'barber', full_name = excluded.full_name, phone = excluded.phone`, [uid, SHOP, PHONE]);

    // 2. The shop: central Cairo, 3 chairs, every service, open, verified, shown everywhere.
    let sid = (await pg.query('select id from shops where owner_id = $1 limit 1', [uid])).rows[0]?.id;
    if (!sid) {
      sid = (await pg.query(`insert into shops (owner_id, name, slug, area, lat, lng, hours, invite_code)
        values ($1, $2, 'mohamed-hamed', 'وسط البلد، القاهرة', 30.0444, 31.2357, 'كل يوم من 10 الصبح لـ 2 بالليل', upper(substr(md5(random()::text), 1, 6)))
        returning id`, [uid, SHOP])).rows[0].id;
      let pos = 0;
      for (const b of ['محمد حامد', 'أحمد', 'كريم']) await pg.query('insert into chairs (shop_id, position, barber_name) values ($1, $2, $3)', [sid, pos++, b]);
    }
    const prices = { hair: 100, beard: 50, both: 140, kids: 70, wash: 30, style: 50, skin: 150, mask: 90, color: 200, thread: 40 };
    for (const [k, v] of Object.entries(prices)) {
      await pg.query('insert into shop_services (shop_id, key, price) values ($1, $2, $3) on conflict (shop_id, key) do update set price = excluded.price', [sid, k, v]);
    }
    await pg.query(`update shops set is_verified = true, is_open = true, everywhere = true, auto_advance = true, loyalty10 = true,
                      offer = 'خصم 10% على أول حلاقة', grace_minutes = 10, home_service = true, home_radius_km = 50 where id = $1`, [sid]);
    // الفئة الأولى, paid for a year (test shop: no invoice).
    await pg.query(`insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew)
                    values ($1, 'chain', 'year', 'active', now() + interval '1 year', false)
                    on conflict (shop_id) do update set plan = 'chain', cycle = 'year', status = 'active', period_end = now() + interval '1 year', trial_ends_at = null`, [sid]);
    await pg.query(`update shop_pay_settings set card_pos = true where shop_id = $1`, [sid]);
    await pg.query('select refresh_shop_counts($1)', [sid]);
    const st = (await pg.query('select sub_state($1) st, shop_mode($1) mode, shop_bookable($1) ok', [sid])).rows[0];
    console.log(`test barber ready: /s/mohamed-hamed · plan ${st.st} · mode ${st.mode} · bookable ${st.ok}`);
  } finally { await pg.end(); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
