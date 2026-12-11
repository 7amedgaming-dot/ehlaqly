/**
 * Imports barber shops all over Egypt from the Geofabrik extract of OpenStreetMap
 * (© OpenStreetMap contributors, ODbL 1.0) into `listings`, separate from the shops registered on احلقلي.
 *
 * No Overpass, no Nominatim: one downloaded file, read here. Repeatable: an upsert by OSM id
 * (`node/123`, `way/456`), the extract's date in `synced_at`, places gone from the extract get `removed_at`
 * (kept, not shown). Claimed or hidden places are never touched. After the import, places that may be a
 * registered shop go to the admin as suspicious duplicates (listings_find_matches); nothing is merged here.
 *
 * Usage:
 *   curl -L -o D:/ehlaqly-osm/egypt-latest.osm.pbf https://download.geofabrik.de/africa/egypt/egypt-latest.osm.pbf
 *   node scripts/import-osm.cjs --file D:/ehlaqly-osm/egypt-latest.osm.pbf --dry        # counts only, writes nothing
 *   node scripts/import-osm.cjs --file D:/ehlaqly-osm/egypt-latest.osm.pbf [--staging]  # writes (needs migration 356)
 * See docs/OSM_IMPORT_GUIDE.md.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Client } = require('pg');

// ---- a small reader for the OSM PBF format (protobuf) --------------------------------------------------------
class Pb {
  constructor(buf) { this.b = buf; this.p = 0; this.end = buf.length; }
  varint() {   // up to 2^53, no bit operators (ids pass 2^32)
    let r = 0, m = 1, x;
    do { x = this.b[this.p++]; r += (x & 0x7f) * m; m *= 128; } while (x & 0x80);
    return r;
  }
  svarint() { const v = this.varint(); return v % 2 === 1 ? -(v + 1) / 2 : v / 2; }
  bytes() { const n = this.varint(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  skip(wire) {
    if (wire === 0) this.varint(); else if (wire === 1) this.p += 8; else if (wire === 2) { const n = this.varint(); this.p += n; }   // not this.p += this.varint(): p is read before the length else if (wire === 5) this.p += 4;
    else throw new Error('bad wire type ' + wire);
  }
  *fields() { while (this.p < this.end) { const k = this.varint(); yield [Math.floor(k / 8), k % 8]; } }
}
const packed = (buf, signed) => { const r = new Pb(buf); const out = []; while (r.p < r.end) out.push(signed ? r.svarint() : r.varint()); return out; };

/** Every block of the file: { type, data (inflated) }. */
function* blocks(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(4);
  let pos = 0;
  try {
    while (fs.readSync(fd, head, 0, 4, pos) === 4) {
      const hlen = head.readUInt32BE(0); pos += 4;
      const hb = Buffer.alloc(hlen); fs.readSync(fd, hb, 0, hlen, pos); pos += hlen;
      let type = '', size = 0;
      const h = new Pb(hb);
      for (const [f, w] of h.fields()) { if (f === 1) type = h.bytes().toString(); else if (f === 3) size = h.varint(); else h.skip(w); }
      const bb = Buffer.alloc(size); fs.readSync(fd, bb, 0, size, pos); pos += size;
      const b = new Pb(bb);
      let data = null;
      for (const [f, w] of b.fields()) { if (f === 1) data = Buffer.from(b.bytes()); else if (f === 3) data = zlib.inflateSync(b.bytes()); else b.skip(w); }
      if (!data) throw new Error('unsupported blob compression (only raw and zlib)');
      yield { type, data };
    }
  } finally { fs.closeSync(fd); }
}

/** The extract's date (osmosis replication timestamp) from the header block. */
function headerDate(data) {
  const r = new Pb(data);
  for (const [f, w] of r.fields()) { if (f === 32) return new Date(r.varint() * 1000); r.skip(w); }
  return null;
}

/** Calls onNode(id, lat, lng, tags|null) and onWay(id, tags, refs) for one data block. needTags: skip untagged nodes fast. */
function readBlock(data, onNode, onWay) {
  const r = new Pb(data);
  let strings = [], groups = [], gran = 100, latOff = 0, lonOff = 0;
  for (const [f, w] of r.fields()) {
    if (f === 1) { const s = new Pb(r.bytes()); for (const [g, ww] of s.fields()) { if (g === 1) strings.push(s.bytes().toString('utf8')); else s.skip(ww); } }
    else if (f === 2) groups.push(r.bytes());
    else if (f === 17) gran = r.varint();
    else if (f === 19) latOff = r.varint();   // offsets are 0 in Geofabrik files
    else if (f === 20) lonOff = r.varint();
    else r.skip(w);
  }
  const deg = (v, off) => 1e-9 * (off + gran * v);
  for (const g of groups) {
    const pg = new Pb(g);
    for (const [f, w] of pg.fields()) {
      if (f === 2) {   // dense nodes
        const d = new Pb(pg.bytes());
        let ids = [], lats = [], lons = [], kv = [];
        for (const [k, ww] of d.fields()) {
          if (k === 1) ids = packed(d.bytes(), true); else if (k === 8) lats = packed(d.bytes(), true);
          else if (k === 9) lons = packed(d.bytes(), true); else if (k === 10) kv = packed(d.bytes(), false); else d.skip(ww);
        }
        let id = 0, la = 0, lo = 0, j = 0;
        for (let i = 0; i < ids.length; i++) {
          id += ids[i]; la += lats[i]; lo += lons[i];
          let tags = null;
          while (j < kv.length && kv[j] !== 0) { (tags ??= {})[strings[kv[j]]] = strings[kv[j + 1]]; j += 2; }
          j++;
          onNode(id, deg(la, latOff), deg(lo, lonOff), tags);
        }
      } else if (f === 1) {   // plain node
        const n = new Pb(pg.bytes());
        let id = 0, la = 0, lo = 0, keys = [], vals = [];
        for (const [k, ww] of n.fields()) {
          if (k === 1) id = n.svarint(); else if (k === 2) keys = packed(n.bytes()); else if (k === 3) vals = packed(n.bytes());
          else if (k === 8) la = n.svarint(); else if (k === 9) lo = n.svarint(); else n.skip(ww);
        }
        const tags = keys.length ? Object.fromEntries(keys.map((k, i) => [strings[k], strings[vals[i]]])) : null;
        onNode(id, deg(la, latOff), deg(lo, lonOff), tags);
      } else if (f === 3 && onWay) {
        const wy = new Pb(pg.bytes());
        let id = 0, keys = [], vals = [], refs = [];
        for (const [k, ww] of wy.fields()) {
          if (k === 1) id = wy.varint(); else if (k === 2) keys = packed(wy.bytes()); else if (k === 3) vals = packed(wy.bytes());
          else if (k === 8) refs = packed(wy.bytes(), true); else wy.skip(ww);
        }
        if (!keys.length) continue;
        let ref = 0;
        onWay(id, Object.fromEntries(keys.map((k, i) => [strings[k], strings[vals[i]]])), refs.map((x) => (ref += x)));
      } else pg.skip(w);
    }
  }
}

// ---- which places, and how they are saved -------------------------------------------------------------------
const WOMEN = /^(women|female|ladies|beauty)$/i;
/** A men's barber shop: shop=barber, amenity=barber, or shop=hairdresser that is not women-only. */
function kindOf(t) {
  if (!t) return null;
  if (t['female'] === 'only' || WOMEN.test(t.hairdresser || '')) return null;
  if (t.shop === 'barber' || t.amenity === 'barber') return 'barber';
  if (t.shop === 'hairdresser') return 'hairdresser';
  return null;
}
/** Egyptian numbers: mobiles 01xxxxxxxxx, landlines 0[2-9]xxxxxxx(x). */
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
const address = (t) => [t['addr:street'] && `${t['addr:housenumber'] ? t['addr:housenumber'] + ' ' : ''}${t['addr:street']}`,
  t['addr:suburb'] || t['addr:district'], t['addr:city']].filter(Boolean).join('، ').slice(0, 160);
function row(sourceId, t, lat, lng) {
  const name = (t['name:ar'] || t.name || t['name:en'] || '').trim();
  if (name.length < 2 || lat == null || lng == null || lat < 21 || lat > 32 || lng < 24 || lng > 37) return null;
  const phone = normPhone(t['contact:mobile'] || t.mobile || t.phone || t['contact:phone']);
  const wa = normPhone(t['contact:whatsapp'] || (phone && phone.startsWith('01') ? phone : ''));
  return { source_id: sourceId, name: name.slice(0, 120), lat, lng, phone, whatsapp: wa && wa.startsWith('01') ? wa : null,
    address: address(t), hours: (t.opening_hours || '').slice(0, 120), kind: kindOf(t) };
}

/** Reads the file twice: tagged places first, then the corners of the shop buildings (ways) for their centre. */
function readExtract(file) {
  let date = null; const rows = []; const ways = []; const need = new Set(); let entries = 0;
  for (const { type, data } of blocks(file)) {
    if (type === 'OSMHeader') { date = headerDate(data); continue; }
    readBlock(data, (id, lat, lng, tags) => {
      if (!tags || !kindOf(tags)) return;
      entries++;
      const r = row(`node/${id}`, tags, lat, lng); if (r) rows.push(r);
    }, (id, tags, refs) => {
      if (!kindOf(tags)) return;
      entries++;
      ways.push({ id, tags, refs }); refs.forEach((x) => need.add(x));
    });
  }
  if (ways.length) {
    const at = new Map();
    for (const { type, data } of blocks(file)) {
      if (type !== 'OSMData') continue;
      readBlock(data, (id, lat, lng) => { if (need.has(id)) at.set(id, [lat, lng]); }, null);
    }
    for (const w of ways) {
      const pts = [...new Set(w.refs)].map((x) => at.get(x)).filter(Boolean);
      if (!pts.length) continue;
      const r = row(`way/${w.id}`, w.tags, pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length);
      if (r) rows.push(r);
    }
  }
  return { date, entries, ways: ways.length, rows };
}

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return env;
}

(async () => {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const file = arg('--file');
  if (!file || !fs.existsSync(file)) throw new Error('give the extract: --file <egypt-latest.osm.pbf>');
  const dry = process.argv.includes('--dry');
  const staging = process.argv.includes('--staging');
  const t0 = Date.now();
  const x = readExtract(file);
  const synced = x.date ?? fs.statSync(file).mtime;
  console.log(`extract of ${synced.toISOString()}: ${x.entries} barber entries (${x.ways} buildings) → ${x.rows.length} with a name in Egypt`
    + ` (${x.rows.filter((r) => r.phone).length} with a phone) in ${Math.round((Date.now() - t0) / 1000)}s`);

  const env = loadEnv();
  const url = (staging ? env.STAGING_DATABASE_URL : env.POSTGRES_URL_NON_POOLING).replace(/[?&]sslmode=[^&]*/, '');
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const before = new Set((await client.query(`select source_id from listings where source = 'osm'`)).rows.map((r) => r.source_id));
    const seen = new Set(x.rows.map((r) => r.source_id));
    // coverage: the governorate whose generous bounds hold the point (the same table the shop checks use)
    const govs = (await client.query(`select code, name, min_lat, max_lat, min_lng, max_lng from eg_governorates order by sort`)).rows;
    const cover = {};
    for (const r of x.rows) {
      const g = govs.find((v) => r.lat >= v.min_lat && r.lat <= v.max_lat && r.lng >= v.min_lng && r.lng <= v.max_lng);
      cover[g ? g.name : 'خارج الحدود'] = (cover[g ? g.name : 'خارج الحدود'] || 0) + 1;
    }
    const report = {
      database: staging ? 'staging' : 'production', extract_date: synced.toISOString(), places: x.rows.length,
      new: x.rows.filter((r) => !before.has(r.source_id)).length, updated: x.rows.filter((r) => before.has(r.source_id)).length,
      gone_from_osm: [...before].filter((id) => !seen.has(id)).length,
      governorates_covered: Object.keys(cover).filter((k) => k !== 'خارج الحدود').length + ' / ' + govs.length, by_governorate: cover,
    };
    console.log(JSON.stringify(report, null, 2));
    if (dry) { console.log('dry run: nothing written'); return; }

    await client.query('begin');
    let saved = 0;
    for (let i = 0; i < x.rows.length; i += 500) {
      const q = await client.query(`
        with r as (select * from jsonb_to_recordset($1::jsonb) as x(source_id text, name text, lat float8, lng float8, phone text,
                                                                    whatsapp text, address text, hours text, kind text)),
             c as (select r.*, nearest_city(r.lat, r.lng) as cid from r)
        insert into listings (source, source_id, name, lat, lng, phone, whatsapp, address, hours, kind, governorate, city_id, synced_at, removed_at)
        select 'osm', c.source_id, c.name, c.lat, c.lng, c.phone, c.whatsapp, c.address, c.hours, c.kind,
               (select governorate from eg_cities where id = c.cid), c.cid, $2, null from c
        on conflict (source, source_id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng,
          phone = excluded.phone, whatsapp = excluded.whatsapp, address = excluded.address, hours = excluded.hours, kind = excluded.kind,
          governorate = excluded.governorate, city_id = excluded.city_id, synced_at = excluded.synced_at, removed_at = null, updated_at = now()
        where not listings.hidden and listings.claimed_shop_id is null`, [JSON.stringify(x.rows.slice(i, i + 500)), synced]);
      saved += q.rowCount;
    }
    const gone = await client.query(`update listings set removed_at = now()
      where source = 'osm' and removed_at is null and not hidden and claimed_shop_id is null and (synced_at is null or synced_at < $1)`, [synced]);
    const matches = (await client.query(`select listings_find_matches() as n`)).rows[0].n;
    await client.query('commit');
    const total = (await client.query(`select count(*) filter (where removed_at is null and not hidden and claimed_shop_id is null)::int as shown,
      count(*)::int as n from listings`)).rows[0];
    console.log(`saved ${saved}, marked gone ${gone.rowCount}, new duplicates for the admin ${matches}; listings ${total.n} (${total.shown} shown)`);
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; }
  finally { await client.end(); }
})().catch((e) => { console.error('ERROR', process.env.DEBUG ? e.stack : e.message); process.exit(1); });
