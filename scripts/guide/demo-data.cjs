/**
 * Demo data for local-app.cjs: made-up names and 0159999xxxx phones, created through the same functions the app calls.
 * A few rows are then moved to earlier times, so reports and lists are not empty. In memory only.
 */
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { admin: id(1), owner: id(2), basic: id(3), worker: id(4), third: id(5), c1: id(11), c2: id(12), c3: id(13), c4: id(14), c5: id(15), c6: id(16), c7: id(17) };
const NAMES = { admin: 'فريق احلقلي', owner: 'أحمد سمير', basic: 'محمود علي', worker: 'كريم حسن', third: 'ياسر فؤاد', c1: 'عمر خالد', c2: 'يوسف طارق', c3: 'مصطفى نبيل', c4: 'حسام فتحي', c5: 'شريف عادل', c6: 'طارق مجدي', c7: 'سيف الدين' };

module.exports = async function seed({ db, rpc }) {
  const problems = [];
  const as = (who, fn, args) => rpc(U[who], fn, args);
  const step = async (label, run) => { try { return await run(); } catch (e) { problems.push(`${label}: ${e.message}`); return null; } };
  const sql = (text, params) => db.query(text, params);

  let n = 0;
  for (const [k, uid] of Object.entries(U)) {
    await sql('insert into auth.users values ($1)', [uid]);
    const phone = `0159999${String(++n).padStart(4, '0')}`;
    await as(k, 'ensure_profile', { p_name: NAMES[k], p_phone: phone });
    await sql(`update profiles set phone_verified = true, phone = $2, role = case when $3 then 'admin' else role end where id = $1`, [uid, phone, k === 'admin']);
  }
  await step('terms', () => sql(`update profiles set terms_version = '2099-01', terms_accepted_at = now()`));

  const open = async (who, name, area, lat, lng, plan, barbers, prices) => {
    // The version with barbers and prices is closed to the browser; it saves filling the set-up form here.
    const shop = await rpc(U[who], 'register_owner', { p_name: NAMES[who], p_phone: `0159999${who === 'owner' ? '0002' : who === 'basic' ? '0003' : '0005'}`, p_shop_name: name,
      p_area: area, p_lat: lat, p_lng: lng, p_hours: 'كل يوم', p_barbers: barbers, p_prices: prices }, 'postgres');
    await step(`${name}: plan`, () => as(who, 'shop_choose_tier', { p_shop: shop, p_plan: plan }));
    await step(`${name}: verify`, () => as('admin', 'admin_set_verified', { p_shop: shop, p_verified: true }));
    await step(`${name}: hours`, () => as(who, 'shop_hours_set', { p_shop: shop, p_hours: [0, 1, 2, 3, 4, 5, 6].map((dow) => ({ dow, opens: '00:00', closes: '23:59', closed: false })) }));
    await step(`${name}: place`, () => sql(`update shops set location_status = 'verified' where id = $1`, [shop]));
    await step(`${name}: set-up list`, () => as(who, 'shop_setup_dismiss', { p_shop: shop }));
    return shop;
  };
  const A = await open('owner', 'صالون احلقلي', 'شارع 9، المعادي', 29.9602, 31.2569, 'pro', ['أحمد', 'كريم', 'مينا', 'سامح'], { hair: 100, beard: 50, both: 140, kids: 70, wash: 30, skin: 150 });
  const B = await open('basic', 'حلاق الميدان', 'ميدان الحرية، المعادي', 29.9655, 31.2505, 'start', ['محمود', 'علي'], { hair: 80, beard: 40, both: 110 });
  const C = await open('third', 'صالون الركن', 'شارع النصر، المعادي', 29.9705, 31.2702, 'plus', ['ياسر', 'هاني', 'وليد'], { hair: 90, beard: 45, both: 125, kids: 60 });

  for (const [name, price, stock, kind] of [['شامبو للشعر', 120, 24, 'product'], ['واكس تصفيف', 90, 15, 'product'], ['زيت دقن', 110, 3, 'product'], ['مياه', 10, 48, 'drink'], ['قهوة تركي', 25, 60, 'drink'], ['شاي', 15, 80, 'drink']]) {
    await step(`item ${name}`, () => as('owner', 'shop_item_save', { p_shop: A, p_id: null, p_kind: kind, p_name: name, p_price: price, p_cost: Math.round(price * 0.6), p_track_stock: true, p_opening_stock: stock, p_low_stock: 5 }));
  }
  const code = await step('invite', () => as('owner', 'shop_invite_code', { p_shop: A }));
  const join = code && await step('join', () => as('worker', 'request_shop_join', { p_name: NAMES.worker, p_phone: '01599990004', p_code: code }));
  if (join?.id) await step('join accept', () => as('owner', 'shop_join_decide', { p_shop: A, p_request: join.id, p_accept: true }));

  const respond = (owner, r) => step('respond', async () => { if (r?.status === 'requested') await as(owner, 'shop_respond', { p_request: r.request_id, p_accept: true }); });
  const visit = async (who, owner, shop, members, stars, comment) => {
    const r = await step(`visit ${who}`, () => as(who, 'book', { p_shop: shop, p_members: members }));
    if (!r) return;
    await respond(owner, r);
    for (const t of r.ticket_ids) await step(`close ${who}`, () => as(owner, 'shop_close_ticket', { p_ticket: t, p_outcome: 'done' }));
    if (stars) await step(`rate ${who}`, () => as(who, 'rate_visit', { p_ticket: r.ticket_ids[0], p_stars: stars, p_comment: comment }));
    return r;
  };
  await visit('c1', 'owner', A, [['hair', 'beard']], 5, 'حلاقة ممتازة وطلعت في ميعادي.');
  await visit('c2', 'owner', A, [['hair'], ['kids']], 5, 'المكان نضيف والمعاملة محترمة.');
  await visit('c3', 'owner', A, [['both']], 4, 'شغل حلو، والدور كان مظبوط.');
  await visit('c4', 'basic', B, [['hair']], 5, 'سريع ومتقن.');
  await visit('c5', 'third', C, [['both']], 4, 'كويس جدًا.');

  let key = 0;
  const sell = (lines, extra = {}) => step('sale', () => as('owner', 'pos_sell', { p_shop: A, p_key: `demo-sale-${String(++key).padStart(4, '0')}`, p_lines: lines, p_pay: 'cash', ...extra }));
  const service = (k) => ({ kind: 'service', key: k });
  await as('owner', 'staff_check', { p_shop: A, p_in: true }).catch(() => {});
  const mixes = [['hair'], ['hair', 'beard'], ['both'], ['kids'], ['hair', 'wash'], ['skin']];
  for (let day = 13; day >= 0; day--) {
    for (let i = 0; i < 3 + ((day * 7) % 5); i++) {
      const r = await sell(mixes[(day + i) % mixes.length].map(service), { p_pay: i % 3 === 1 ? 'instapay' : 'cash', p_name: ['عمر خالد', 'يوسف طارق', 'هشام سعد', 'رامي عماد'][i % 4], p_phone: `0159999002${i % 4}` });
      if (r?.id && day) await step('older sale', () => sql(`update receipts set created_at = created_at - make_interval(days => $2) where id = $1`, [r.id, day]));
    }
  }
  for (const [cat, amount, note] of [['bills', 350, 'كهربا'], ['supplies', 480, 'أمواس وفوط'], ['rent', 1500, 'جزء من الإيجار']]) await step(`expense ${cat}`, () => as('owner', 'shop_expense_add', { p_shop: A, p_category: cat, p_amount: amount, p_note: note }));
  await step('supplier', () => as('owner', 'acc_supplier_save', { p_shop: A, p_id: null, p_name: 'مورد أدوات الحلاقة', p_phone: '01599990031' }));
  await step('promo', () => as('owner', 'shop_promo_save', { p_shop: A, p_code: 'WELCOME', p_kind: 'pct', p_value: 10, p_expires: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), p_max_uses: 50 }));

  // What is live now: one on a chair, people waiting, new requests and a confirmed appointment.
  const cairo = (days, hour) => {
    const ymd = new Date(Date.now() + days * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    return `${ymd}T${String(hour).padStart(2, '0')}:00:00+02:00`;
  };
  for (const [name, s] of [['هشام سعد', ['hair']], ['رامي عماد', ['both']], ['زياد أشرف', ['beard']]]) await step(`walk-in ${name}`, () => as('owner', 'shop_add_walk_in', { p_shop: A, p_services: s, p_name: name }));
  const mine = await step('c1 later', () => as('c1', 'book', { p_shop: A, p_members: [['hair', 'beard'], ['kids']], p_at: cairo(1, 18) }));
  await respond('owner', mine);
  if (mine) {
    await step('chat', () => as('c1', 'booking_chat_send', { p_group: mine.request_id, p_body: 'مساء الخير، هكون موجود على الميعاد إن شاء الله.' }));
    await step('chat', () => as('owner', 'booking_chat_send', { p_group: mine.request_id, p_body: 'أهلًا بيك، مستنيينك.' }));
  }
  await respond('owner', await step('c4 later', () => as('c4', 'book', { p_shop: A, p_members: [['hair']], p_at: cairo(1, 16) })));
  const now = await step('c5 now', () => as('c5', 'book', { p_shop: A, p_members: [['hair']] }));
  await respond('owner', now);
  await step('c6 asks', () => as('c6', 'book', { p_shop: A, p_members: [['both']], p_at: cairo(1, 20) }));
  await step('c7 asks', () => as('c7', 'book', { p_shop: A, p_members: [['hair'], ['hair']], p_at: cairo(2, 17) }));
  await step('c2 asks B', () => as('c2', 'book', { p_shop: B, p_members: [['hair']], p_at: cairo(1, 15) }));
  await step('favourite', () => as('c1', 'favorite_set', { p_shop: A, p_chair: null, p_on: true }));

  const slugs = (await sql('select id, slug, name from shops')).rows;
  if (problems.length) console.error(`demo data, not created:\n  ${problems.join('\n  ')}`);
  return { users: U, names: NAMES, shops: { A, B, C }, slug: Object.fromEntries(slugs.map((s) => [{ [A]: 'A', [B]: 'B', [C]: 'C' }[s.id], s.slug])), booked: mine?.request_id, queued: now?.request_id };
};
