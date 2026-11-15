/**
 * One-off, safe to run again: phone accounts made before the country picker used the Egyptian
 * local number as their sign-in name (01xxxxxxxxx@phone.ehlaqly.app). Now it's the international
 * number (201xxxxxxxxx@phone.ehlaqly.app). Moves old ones over; passwords and data don't change.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const env = {};
for (const l of fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1'); }

(async () => {
  const pg = new Client({ connectionString: (env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL).replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    await pg.query('begin');
    const old = await pg.query(String.raw`select id, email from auth.users where email ~ '^01[0-9]{9}@phone\.ehlaqly\.app$'`);
    for (const u of old.rows) {
      const email = '20' + u.email.slice(1);
      await pg.query('update auth.users set email = $1 where id = $2', [email, u.id]);
      await pg.query(`update auth.identities set identity_data = jsonb_set(identity_data, '{email}', to_jsonb($1::text))
                      where user_id = $2 and provider = 'email'`, [email, u.id]);
    }
    await pg.query('commit');
    console.log(`moved ${old.rows.length} phone accounts to the international sign-in name`);
  } catch (e) { await pg.query('rollback'); throw e; }
  finally { await pg.end(); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
