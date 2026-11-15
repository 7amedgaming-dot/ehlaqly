/**
 * Imports barber shops in Cairo and Giza from OpenStreetMap (© OpenStreetMap contributors, ODbL)
 * into the `listings` table. Safe to run again: it updates existing rows and never touches claimed
 * or hidden listings. Usage: node scripts/import-osm.cjs [--dry]
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

// Greater Cairo: Cairo, Giza, 6th of October, New Cairo, Shorouk/Obour (south, west, north, east).
const BBOX = '29.70,30.85,30.30,31.80';
const QUERY = `
[out:json][timeout:180];
(
  nwr["shop"="barber"](${BBOX});
  nwr["shop"="hairdresser"](${BBOX});
  nwr["amenity"="barber"](${BBOX});
);
out center tags;`;

// Women-only salons are not barber shops.
const WOMEN = /^(women|female|ladies|beauty)$/i;

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return env;
}

/** Egyptian numbers: mobiles 01xxxxxxxxx, Cairo/Giza landlines 02xxxxxxxx. */
function normPhone(raw) {
  for (const part of String(raw || '').split(/[;,/]|\s{2,}/)) {
    let d = part.replace(/[^\d+]/g, '');
    if (d.startsWith('+20')) d = '0' + d.slice(3);
    else if (d.startsWith('0020')) d = '0' + d.slice(4);
    else if (d.startsWith('20') && d.length >= 11) d = '0' + d.slice(2);
    if (/^01[0125]\d{8}$/.test(d) || /^0[2-9]\d{7,8}$/.test(d)) return d;
  }
  return null;
}

function address(t) {
  const parts = [t['addr:street'] && `${t['addr:housenumber'] ? t['addr:housenumber'] + ' ' : ''}${t['addr:street']}`, t['addr:suburb'] || t['addr:district'], t['addr:city']];
  return parts.filter(Boolean).join('، ').slice(0, 160);
}

(async () => {
  // The public Overpass servers limit how often one machine may ask; wait and try again (30s, 60s, 120s, 240s).
  // Same data on public mirrors; try them in turn.
  const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  let res;
  for (let attempt = 0; attempt < 5; attempt++) {
    res = await fetch(SERVERS[attempt % SERVERS.length], {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ehlaqly-import/1.0' },
      body: 'data=' + encodeURIComponent(QUERY),
    });
    if (res.ok) break;
    if (![429, 502, 503, 504].includes(res.status) || attempt === 4) throw new Error(`Overpass ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const wait = 30000 * 2 ** attempt;
    console.log(`map service busy (${res.status}), trying again in ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
  }
  const data = await res.json();
  const rows = [];
  for (const el of data.elements || []) {
    const t = el.tags || {};
    if (t.shop === 'hairdresser' && WOMEN.test(t.hairdresser || '')) continue;
    if (t['female'] === 'only') continue;
    const name = (t['name:ar'] || t.name || t['name:en'] || '').trim();
    if (name.length < 2) continue;
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (lat == null || lng == null) continue;
    const phone = normPhone(t['contact:mobile'] || t.mobile || t.phone || t['contact:phone']);
    const wa = normPhone(t['contact:whatsapp'] || (phone && phone.startsWith('01') ? phone : ''));
    rows.push({
      source_id: `${el.type}/${el.id}`, name: name.slice(0, 120), lat, lng,
      phone, whatsapp: wa && wa.startsWith('01') ? wa : null, address: address(t), hours: (t.opening_hours || '').slice(0, 120),
    });
  }
  const withPhone = rows.filter((r) => r.phone).length;
  console.log(`found ${data.elements?.length ?? 0} map entries → ${rows.length} barber shops (${withPhone} with a phone number)`);
  if (process.argv.includes('--dry')) { console.log(rows.slice(0, 5)); return; }

  const env = loadEnv();
  const client = new Client({ connectionString: env.POSTGRES_URL_NON_POOLING.replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
  await client.connect();
  let n = 0;
  for (const r of rows) {
    const q = await client.query(
      `insert into listings (source, source_id, name, lat, lng, phone, whatsapp, address, hours)
       values ('osm', $1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (source, source_id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng,
         phone = excluded.phone, whatsapp = excluded.whatsapp, address = excluded.address, hours = excluded.hours, updated_at = now()
       where not listings.hidden and listings.claimed_shop_id is null`,
      [r.source_id, r.name, r.lat, r.lng, r.phone, r.whatsapp, r.address, r.hours],
    );
    n += q.rowCount;
  }
  const total = await client.query(`select count(*)::int as n, count(phone)::int as p from listings where not hidden`);
  console.log(`saved ${n}; listings now: ${total.rows[0].n} (${total.rows[0].p} with a phone)`);
  await client.end();
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
