'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loading, softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { call, callOr, sb } from '@/lib/sb';
import { shrink } from '@/lib/shrink-photo';
import { price as money, n, type Extras, type Item, type Service } from './pos-lib';
import { usePrefs, useT } from '@/lib/prefs-context';
import { onlyDigits } from '@/lib/format';
import { askConfirm } from '@/components/Dialogs';
import { StockCount, StockValue } from './StockCount';
import { ExpiryCard, LabelPrint } from './InventoryExtras';

/** Upload one photo through /api/shop-photo (the server checks the owner). */
async function uploadPhoto(shopId: string, file: File): Promise<string> {
  const { data } = await sb().auth.getSession();
  const body = new FormData();
  body.append('shop', shopId);
  body.append('file', await shrink(file, 900), 'photo.jpg');
  const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` }, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
  return j.url as string;
}

function PhotoPick({ shopId, url, onChange }: { shopId: string; url: string | null; onChange: (u: string | null) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="mg-photo">
      {url ? <img src={url} alt="" /> : <span className="mg-photo-empty"><Icon name="image" size={28} /></span>}
      <div className="grid gap-1">
        <label className="btn sm ghost">
          <Icon name="camera" size={16} />{busy ? t('بنرفع...') : url ? t('غيّر الصورة') : t('صورة (اختياري)')}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            setBusy(true); setErr(null);
            try { onChange(await uploadPhoto(shopId, f)); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
          }} />
        </label>
        {url && <button type="button" className="link-btn small" onClick={() => onChange(null)}>{t('شيل الصورة')}</button>}
        {err && <span className="err">{err}</span>}
      </div>
    </div>
  );
}

const digits = (v: string, len = 6) => onlyDigits(v, len);

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  const t = useT();
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`mg-switch${on ? ' on' : ''}`} onClick={onClick}>
      <span className="knob" /><span>{on ? t('شغّال') : t('واقف')}</span>
    </button>
  );
}

// ============================================================ services
/** الخدمات: price, minutes (own services), short description, photo, on/off. Booking with several services keeps working. */
export function ServicesManager({ shopId, owner, onChange }: { shopId: string; owner: boolean; onChange?: () => void }) {
  const t = useT();
  const [list, setList] = useState<Service[] | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [costs, setCosts] = useState<Record<string, number>>({});
  const load = useCallback(() => Promise.all([
    call<Service[]>('shop_service_list', { p_shop: shopId }),
    owner ? call<Record<string, number>>('shop_service_costs_get', { p_shop: shopId }) : Promise.resolve({}),
  ]).then(([l, c]) => { setList(l); setCosts(c); }).catch((e) => setErr((e as Error).message)), [shopId, owner]);
  useEffect(() => { void load(); }, [load]);
  const saved = () => { setEdit(null); setAdding(false); void load(); onChange?.(); };

  if (!list) return <Loading label={t('بنحمّل الخدمات...')} />;
  const on = list.filter((s) => s.offered), off = list.filter((s) => !s.offered);
  const categories = [...new Set(list.map((s) => s.category).filter((c): c is string => !!c))];
  // R13.5: offered services grouped by category (in the order the categories first appear), then the stopped ones
  const ordered = [...categories.flatMap((c) => on.filter((s) => s.category === c)), ...on.filter((s) => !s.category), ...off];
  const heading = (s: Service, i: number) => {
    const prev = ordered[i - 1];
    const cat = s.offered ? s.category ?? null : null;
    if (!categories.length || (i > 0 && (prev.offered ? prev.category ?? null : null) === cat && prev.offered === s.offered)) return null;
    return <h3 key={`h-${s.key}`} className="small muted">{s.offered ? (cat ?? t('من غير تصنيف')) : t('واقفة')}</h3>;
  };
  return (
    <div className="grid gap-3">
      <div className="between"><h2 className="desk-h"><Icon name="scissors" size={22} />{t('الخدمات (')}{n(on.length)} {t('شغالة)')}</h2>
        {owner && <button className="btn sm" onClick={() => { setAdding(true); setEdit(null); }}><Icon name="plus" size={16} />{t('خدمة جديدة')}</button>}</div>
      {!owner && <p className="note"><Icon name="alert" size={18} /><span>{t('صاحب المحل بس اللي يغيّر الخدمات والأسعار.')}</span></p>}
      {err && <p className="err">{err}</p>}
      {owner && <ServicesPick shopId={shopId} list={list} onSaved={saved} />}
      {adding && <NewService shopId={shopId} onDone={saved} onCancel={() => setAdding(false)} />}
      {ordered.map((s, i) => [heading(s, i), edit === s.key
        ? <ServiceForm key={s.key} shopId={shopId} s={s} cost={costs[s.key] ?? null} categories={categories} onDone={saved} onCancel={() => setEdit(null)} />
        : (
          <button key={s.key} className={`mg-row${s.offered ? '' : ' off'}`} onClick={() => owner && setEdit(s.key)} disabled={!owner}>
            {s.photo_url ? <img src={s.photo_url} alt="" className="mg-thumb" /> : <span className="mg-thumb"><Icon name="scissors" size={20} /></span>}
            <span className="mg-main"><b>{t(s.name)}</b>
              <span className="small muted">{n(s.duration_min)} {t('دقيقة')}{s.description ? ` · ${s.description}` : ''}{s.custom ? t(' · خدمة خاصة') : ''}{owner && costs[s.key] != null ? ` · ${t('التكلفة')} ${money(costs[s.key])}` : ''}</span></span>
            <span className="mg-end"><b className="num">{money(s.price)}</b>{!s.offered && <span className="pill off">{t('واقفة')}</span>}</span>
          </button>
        )])}
      {owner && <ServiceExtras shopId={shopId} services={on} />}
    </div>
  );
}

/**
 * «اختيار الخدمات» (Ehlaqly 2.0): the ready list with a tick for each service the shop offers and its price
 * next to it. Saving sends only the services that changed, through the same `shop_service_configure` as the
 * full form (minutes, photo and description stay as they are; the database checks the price).
 */
function ServicesPick({ shopId, list, onSaved }: { shopId: string; list: Service[]; onSaved: () => void }) {
  const t = useT();
  const start = useMemo(() => Object.fromEntries(list.map((s) => [s.key, { on: s.offered, price: String(s.price) }])), [list]);
  const [pick, setPick] = useState(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => { setPick(start); }, [start]);
  const changed = list.filter((s) => pick[s.key] && (pick[s.key].on !== s.offered || (pick[s.key].on && Number(pick[s.key].price) !== s.price)));
  const count = list.filter((s) => pick[s.key]?.on).length;
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      // one request, all or nothing (refactor part 9); one call per service where the batch isn't there yet
      const items = changed.map((s) => ({ key: s.key, name: s.name, price: Number(pick[s.key].price), active: pick[s.key].on,
        description: s.description, photo: s.photo_url, duration: s.duration_min }));
      await callOr('shop_services_configure_batch', { p_shop: shopId, p_items: items }, async () => {
        for (const it of items) {
          await call('shop_service_configure', { p_shop: shopId, p_key: it.key, p_name: it.name, p_price: it.price, p_active: it.active,
            p_description: it.description, p_photo: it.photo, p_duration: it.duration });
        }
      });
      setMsg({ ok: true, t: t('الخدمات اتحفظت.') });
      onSaved();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <details className="card svc-pick" open>
      <summary className="between"><b>{t('اختار خدماتك وأسعارها')}</b><span className="small muted">{t('{v0} متعلّمة', { v0: n(count) })}</span></summary>
      <ul className="svc-pick-list" aria-label={t('اختار خدماتك وأسعارها')}>
        {list.map((s) => {
          const p = pick[s.key] ?? { on: false, price: '' };
          return (
            <li key={s.key} className={p.on ? 'on' : undefined}>
              <label className="row svc-pick-name">
                <input type="checkbox" checked={p.on} onChange={(e) => setPick({ ...pick, [s.key]: { ...p, on: e.target.checked } })} />
                <span>{t(s.name)}</span>
              </label>
              {p.on && (
                <label className="svc-pick-price">
                  <input className="input num" dir="ltr" inputMode="numeric" aria-label={t('سعر {v0}', { v0: t(s.name) })} value={p.price}
                    onChange={(e) => setPick({ ...pick, [s.key]: { ...p, price: digits(e.target.value, 5) } })} />
                  <span className="small muted">{t('جنيه')}</span>
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
      <button type="button" className="btn" disabled={busy || !changed.length} onClick={() => void save()}>
        {busy ? t('بنحفظ...') : changed.length ? t('احفظ ({v0})', { v0: n(changed.length) }) : t('احفظ')}</button>
    </details>
  );
}

/** R13.5 the shop's bundles (several services at one price) and add-ons (e.g. «شعر طويل» +20), owner only. */
function ServiceExtras({ shopId, services }: { shopId: string; services: Service[] }) {
  const t = useT();
  const [ex, setEx] = useState<Extras | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [bundle, setBundle] = useState<{ id: string | null; name: string; services: string[]; price: string; active: boolean } | null>(null);
  const [option, setOption] = useState<{ id: string | null; key: string; name: string; price: string; active: boolean } | null>(null);
  const load = useCallback(() => call<Extras>('shop_extras', { p_shop: shopId }).then((x) => setEx({ bundles: Array.isArray(x?.bundles) ? x.bundles : [], options: Array.isArray(x?.options) ? x.options : [] })).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); await load(); return true; } catch (e) { setErr((e as Error).message); return false; } };
  const nameOf = (k: string) => t(services.find((x) => x.key === k)?.name ?? k);
  const regular = (keys: string[]) => keys.reduce((a, k) => a + (services.find((x) => x.key === k)?.price ?? 0), 0);
  if (!ex) return null;
  return (
    <section className="card grid gap-3">
      <div className="between"><h3 className="desk-h"><Icon name="ticket" size={20} />{t('باقات الخدمات')}</h3>
        {!bundle && <button className="btn sm ghost" style={{ flex: 'none' }} onClick={() => setBundle({ id: null, name: '', services: [], price: '', active: true })}><Icon name="plus" size={16} />{t('باقة جديدة')}</button>}</div>
      <span className="muted small">{t('كذا خدمة بسعر واحد. لما الزبون يختار نفس الخدمات بالظبط بياخد سعر الباقة، وفي الكاشير بتضيفها بضغطة.')}</span>
      {ex.bundles.map((b) => (
        <button key={b.id} type="button" className={`mg-row${b.active ? '' : ' off'}`} onClick={() => setBundle({ id: b.id, name: b.name, services: b.services, price: String(b.price), active: b.active })}>
          <span className="mg-main"><b>{b.name}</b><span className="small muted">{b.services.map(nameOf).join(' + ')}</span></span>
          <span className="mg-end"><b className="num">{money(b.price)}</b><span className="small muted num" style={{ textDecoration: 'line-through' }}>{money(b.regular)}</span>{!b.active && <span className="pill off">{t('واقفة')}</span>}</span>
        </button>
      ))}
      {bundle && (
        <div className="grid gap-2">
          <input className="input" maxLength={40} placeholder={t('اسم الباقة (مثلاً: قص ودقن)')} aria-label={t('اسم الباقة')} value={bundle.name} onChange={(e) => setBundle({ ...bundle, name: e.target.value })} />
          <div className="chips">{services.map((x) => {
            const sel = bundle.services.includes(x.key);
            return <button key={x.key} type="button" aria-pressed={sel} className={`chip${sel ? ' on' : ''}`}
              onClick={() => setBundle({ ...bundle, services: sel ? bundle.services.filter((k) => k !== x.key) : [...bundle.services, x.key].slice(0, 6) })}>{t(x.name)}</button>;
          })}</div>
          <label className="row small">{t('سعر الباقة')}
            <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={bundle.price} onChange={(e) => setBundle({ ...bundle, price: onlyDigits(e.target.value, 6) })} />
            {bundle.services.length > 1 && <span className="muted">{t('بدل {v0}', { v0: money(regular(bundle.services)) })}</span>}</label>
          <label className="opt-row"><input type="checkbox" checked={bundle.active} onChange={(e) => setBundle({ ...bundle, active: e.target.checked })} /><span>{t('شغالة')}</span></label>
          <div className="actions two">
            <button className="btn sm" disabled={bundle.name.trim().length < 2 || bundle.services.length < 2 || !Number(bundle.price)}
              onClick={() => void run(() => call('shop_bundle_save', { p_shop: shopId, p_id: bundle.id, p_name: bundle.name, p_services: bundle.services, p_price: Number(bundle.price), p_active: bundle.active })).then((ok) => ok && setBundle(null))}>{t('احفظ الباقة')}</button>
            {bundle.id ? <button className="btn sm ghost danger" onClick={async () => { if (await askConfirm(t('تمسح العرض ده؟'), { danger: true, ok: t('امسح') })) void run(() => call('shop_bundle_delete', { p_id: bundle.id })).then((ok) => ok && setBundle(null)); }}>{t('امسح')}</button>
              : <button className="btn sm ghost" onClick={() => setBundle(null)}>{t('إلغاء')}</button>}
          </div>
        </div>
      )}

      <div className="between"><h3 className="desk-h"><Icon name="plus" size={20} />{t('إضافات على الخدمات')}</h3>
        {!option && services.length > 0 && <button className="btn sm ghost" style={{ flex: 'none' }} onClick={() => setOption({ id: null, key: services[0].key, name: '', price: '', active: true })}><Icon name="plus" size={16} />{t('إضافة جديدة')}</button>}</div>
      <span className="muted small">{t('حاجة زيادة على خدمة بسعرها، زي «شعر طويل» أو «ماسك». الزبون بيشوفها في صفحة المحل وبتتحسب في الكاشير.')}</span>
      {ex.options.map((o) => (
        <button key={o.id} type="button" className={`mg-row${o.active ? '' : ' off'}`} onClick={() => setOption({ id: o.id, key: o.key, name: o.name, price: String(o.price), active: o.active })}>
          <span className="mg-main"><b>{o.name}</b><span className="small muted">{nameOf(o.key)}</span></span>
          <span className="mg-end"><b className="num">+{money(o.price)}</b>{!o.active && <span className="pill off">{t('واقفة')}</span>}</span>
        </button>
      ))}
      {option && (
        <div className="grid gap-2">
          <select className="input" aria-label={t('الخدمة')} value={option.key} onChange={(e) => setOption({ ...option, key: e.target.value })}>
            {services.map((x) => <option key={x.key} value={x.key}>{t(x.name)}</option>)}
          </select>
          <input className="input" maxLength={40} placeholder={t('اسم الإضافة (مثلاً: شعر طويل)')} aria-label={t('اسم الإضافة')} value={option.name} onChange={(e) => setOption({ ...option, name: e.target.value })} />
          <label className="row small">{t('سعرها')}
            <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={option.price} onChange={(e) => setOption({ ...option, price: onlyDigits(e.target.value, 6) })} /></label>
          <label className="opt-row"><input type="checkbox" checked={option.active} onChange={(e) => setOption({ ...option, active: e.target.checked })} /><span>{t('شغالة')}</span></label>
          <div className="actions two">
            <button className="btn sm" disabled={option.name.trim().length < 2 || option.price === ''}
              onClick={() => void run(() => call('shop_option_save', { p_shop: shopId, p_id: option.id, p_key: option.key, p_name: option.name, p_price: Number(option.price), p_active: option.active })).then((ok) => ok && setOption(null))}>{t('احفظ الإضافة')}</button>
            {option.id ? <button className="btn sm ghost danger" onClick={async () => { if (await askConfirm(t('تمسح الإضافة دي؟'), { danger: true, ok: t('امسح') })) void run(() => call('shop_option_delete', { p_id: option.id })).then((ok) => ok && setOption(null)); }}>{t('امسح')}</button>
              : <button className="btn sm ghost" onClick={() => setOption(null)}>{t('إلغاء')}</button>}
          </div>
        </div>
      )}
      {err && <p className="err">{err}</p>}
    </section>
  );
}

function ServiceForm({ shopId, s, cost, categories, onDone, onCancel }: { shopId: string; s: Service; cost: number | null; categories: string[]; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(s.name);
  const [price, setPrice] = useState(String(s.price));
  const [mins, setMins] = useState(String(s.duration_min));
  const [costIn, setCostIn] = useState(cost == null ? '' : String(cost));
  const [cat, setCat] = useState(s.category ?? '');
  const [desc, setDesc] = useState(s.description);
  const [photo, setPhoto] = useState<string | null>(s.photo_url);
  const [active, setActive] = useState(s.offered);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null); setBusy(true);
    try {
      await call('shop_service_configure', { p_shop: shopId, p_key: s.key, p_name: name, p_price: Number(price), p_active: active, p_description: desc, p_photo: photo, p_duration: Number(mins) });
      const next = costIn === '' ? null : Number(costIn);
      if (next !== cost) await call('shop_service_cost_set', { p_shop: shopId, p_key: s.key, p_cost: next });
      if (cat.trim() !== (s.category ?? '')) await call('shop_service_category_set', { p_shop: shopId, p_key: s.key, p_category: cat });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await askConfirm(t('تشيل «{name}» من الخدمات؟ الحجوزات اللي اتعملت هتفضل زي ما هي.', { name: s.name })))) return;
    setBusy(true);
    try { await call('shop_service_remove', { p_shop: shopId, p_key: s.key }); onDone(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3 mg-form">
      <div className="between"><b>{t(s.name)}</b><Toggle on={active} onClick={() => setActive(!active)} label={t('الخدمة شغالة')} /></div>
      <label className="field">{t('اسم الخدمة')}<input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('السعر (جنيه)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={price} onChange={(e) => setPrice(digits(e.target.value, 5))} /></label>
        <label className="field"><span className="small muted">{t('المدة (دقيقة)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={mins} onChange={(e) => setMins(digits(e.target.value, 3))} /></label>
      </div>
      <label className="field"><span className="small muted">{t('التصنيف (اختياري)')}</span>
        <input className="input" maxLength={30} list={`cats-${s.key}`} value={cat} onChange={(e) => setCat(e.target.value)} placeholder={t('مثلاً: قص، دقن، عناية')} />
        <datalist id={`cats-${s.key}`}>{categories.map((c) => <option key={c} value={c} />)}</datalist></label>
      <label className="field"><span className="small muted">{t('التكلفة عليك (اختياري)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={costIn} onChange={(e) => setCostIn(digits(e.target.value, 6))} placeholder={t('مثلاً: 10')} />
        <span className="small muted">{t('تكلفة الخامات في الخدمة الواحدة. بتتخصم من الربح في التقارير، ومحدش يشوفها غيرك.')}</span></label>
      <label className="field"><span className="small muted">{t('وصف قصير (اختياري)')}</span><input className="input" maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t('مثلاً: قص بالمكنة والمقص')} /></label>
      <PhotoPick shopId={shopId} url={photo} onChange={setPhoto} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two"><button className="btn" disabled={busy} onClick={save}>{busy ? t('بنحفظ...') : t('احفظ')}</button><button className="btn ghost" onClick={onCancel}>{t('رجوع')}</button></div>
      {s.offered && <button className="btn ghost danger sm" disabled={busy} onClick={remove}><Icon name="trash" size={16} />{t('شيل الخدمة')}</button>}
    </section>
  );
}

function NewService({ shopId, onDone, onCancel }: { shopId: string; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [mins, setMins] = useState('30');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setErr(null); setBusy(true);
    try {
      await call('shop_service_add', { p_shop: shopId, p_name: name, p_price: Number(price), p_duration: Number(mins) });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3 mg-form">
      <b>{t('خدمة جديدة للمحل كله')}</b>
      <input className="input" placeholder={t('اسم الخدمة (مثلاً: حمام كريم)')} aria-label={t('اسم الخدمة (مثلاً: حمام كريم)')} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('السعر (جنيه)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={price} onChange={(e) => setPrice(digits(e.target.value, 5))} /></label>
        <label className="field"><span className="small muted">{t('المدة (دقيقة)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={mins} onChange={(e) => setMins(digits(e.target.value, 3))} /></label>
      </div>
      <span className="muted small">{t('بعد ما تضيفها تقدر تحط لها وصف وصورة.')}</span>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two"><button className="btn" disabled={busy} onClick={add}>{busy ? t('بنضيف...') : t('ضيف')}</button><button className="btn ghost" onClick={onCancel}>{t('رجوع')}</button></div>
    </section>
  );
}

// ============================================================ products and drinks
export function useItems(shopId: string) {
  const [items, setItems] = useState<Item[] | null>(null);
  const load = useCallback(() => call<Item[]>('shop_item_list', { p_shop: shopId }).then(setItems).catch(softFail(setItems, [])), [shopId]);
  useEffect(() => { void load(); }, [load]);
  return { items, reload: load };
}

/** المنتجات / المشروبات: add, edit, stock in and out, low-stock alert. */
export function ItemsManager({ shopId, owner, kind }: { shopId: string; owner: boolean; kind: 'product' | 'drink' }) {
  const t = useT();
  const { items, reload } = useItems(shopId);
  const [edit, setEdit] = useState<string | 'new' | null>(null);
  const [q, setQ] = useState('');
  const mine = useMemo(() => (items ?? []).filter((i) => i.kind === kind && (!q || i.name.includes(q) || i.category.includes(q))), [items, kind, q]);
  const low = mine.filter((i) => i.active && i.low);
  const word = kind === 'product' ? 'منتج' : 'مشروب';
  if (!items) return <Loading />;
  return (
    <div className="grid gap-3">
      <div className="between"><h2 className="desk-h"><Icon name={kind === 'product' ? 'store' : 'drop'} size={22} />{kind === 'product' ? t('المنتجات') : t('المشروبات')} ({n(mine.length)})</h2>
        {owner && <span className="row gap-1">
          <button className="btn sm ghost" onClick={() => setEdit(edit === 'presets' ? null : 'presets')}><Icon name="check" size={16} />{t('من قايمة جاهزة')}</button>
          <button className="btn sm" onClick={() => setEdit('new')}><Icon name="plus" size={16} />{word} {t('جديد')}</button></span>}</div>
      {edit === 'presets' && owner && <PresetPicker shopId={shopId} kind={kind} onDone={() => { setEdit(null); void reload(); }} />}
      {!owner && <p className="note"><Icon name="alert" size={18} /><span>{t('صاحب المحل بس اللي يضيف ويغيّر الأسعار والمخزون.')}</span></p>}
      {low.length > 0 && <p className="note warn"><Icon name="alert" size={18} /><span>{t('قرب يخلص:')} {low.map((i) => `${i.name} (${n(i.stock)})`).join('، ')}</span></p>}
      {kind === 'product' && owner && <StockValue key={`v${items.length}`} shopId={shopId} />}
      {kind === 'product' && <StockCount shopId={shopId} owner={owner} />}
      {kind === 'product' && <ExpiryCard shopId={shopId} owner={owner} items={items} />}
      {kind === 'product' && <LabelPrint items={items} />}
      {edit === 'new' && <ItemForm shopId={shopId} kind={kind} onDone={() => { setEdit(null); void reload(); }} onCancel={() => setEdit(null)} />}
      {(items.filter((i) => i.kind === kind).length > 6) && <input className="input" placeholder={t('دوّر بالاسم أو التصنيف')} aria-label={t('دوّر بالاسم أو التصنيف')} value={q} onChange={(e) => setQ(e.target.value)} />}
      {!mine.length && edit !== 'new' && <div className="empty-ico"><Icon name={kind === 'product' ? 'store' : 'drop'} size={40} /><span>{kind === 'product' ? t('ضيف المنتجات اللي بتبيعها (جل، شمع، زيت...) وتابع مخزونها.') : t('ضيف المشروبات (شاي، قهوة، مياه...) عشان تتحسب في الفاتورة.')}</span>
        {owner && <button type="button" className="btn sm" onClick={() => setEdit('new')}><Icon name="plus" size={16} />{word} {t('جديد')}</button>}</div>}
      {mine.map((i) => edit === i.id
        ? <ItemForm key={i.id} shopId={shopId} kind={kind} item={i} onDone={() => { setEdit(null); void reload(); }} onCancel={() => setEdit(null)} />
        : (
          <button key={i.id} className={`mg-row${i.active ? '' : ' off'}`} onClick={() => owner && setEdit(i.id)} disabled={!owner}>
            {i.photo_url ? <img src={i.photo_url} alt="" className="mg-thumb" /> : <span className="mg-thumb"><Icon name={kind === 'product' ? 'store' : 'drop'} size={20} /></span>}
            <span className="mg-main"><b>{t(i.name)}</b>
              <span className="small muted">{[i.category, i.track_stock ? `المخزون ${n(i.stock)}` : 'من غير مخزون', owner && i.cost != null ? `التكلفة ${money(i.cost)}` : ''].filter(Boolean).join(' · ')}</span></span>
            <span className="mg-end"><b className="num">{money(i.price)}</b>{!i.active ? <span className="pill off">{t('واقف')}</span> : i.low ? <span className="pill warn">{i.stock ? t('قرب يخلص') : t('خلص')}</span> : null}</span>
          </button>
        ))}
    </div>
  );
}

type Preset = { id: number; name: string; name_en: string; category: string; have: boolean };

/** «من قايمة جاهزة» (R9.15): tick what the shop sells, write each price, add them in one go. */
function PresetPicker({ shopId, kind, onDone }: { shopId: string; kind: 'product' | 'drink'; onDone: () => void }) {
  const { t, prefs } = usePrefs();
  const [list, setList] = useState<Preset[] | null>(null);
  const [price, setPrice] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { call<Preset[]>('item_presets_list', { p_shop: shopId, p_kind: kind }).then(setList).catch((e) => setErr((e as Error).message)); }, [shopId, kind]);
  const picked = Object.entries(price).filter(([, v]) => v !== '');
  const add = async () => {
    setBusy(true); setErr(null);
    try {
      await call('item_presets_add', { p_shop: shopId, p_items: picked.map(([id, v]) => ({ id: Number(id), price: Number(v) })) });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!list) return err ? <p className="err">{err}</p> : <Loading />;
  return (
    <section className="card grid gap-2">
      <span className="small muted">{t('اكتب سعر كل حاجة بتبيعها، والباقي سيبه فاضي.')}</span>
      {list.map((p) => (
        <label key={p.id} className="between">
          <span>{prefs.lang === 'en' ? p.name_en : p.name}{p.have ? <span className="small muted"> · {t('موجود')}</span> : null}</span>
          <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} disabled={p.have} placeholder={t('السعر')}
            aria-label={t('سعر {name}', { name: p.name })} value={price[p.id] ?? ''}
            onChange={(e) => setPrice((x) => ({ ...x, [p.id]: e.target.value.replace(/[^0-9]/g, '').slice(0, 6) }))} />
        </label>
      ))}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn" disabled={busy || !picked.length} onClick={() => void add()}>{busy ? t('لحظة...') : t('ضيف {n} صنف', { n: String(picked.length) })}</button>
    </section>
  );
}

function ItemForm({ shopId, kind, item, onDone, onCancel }: { shopId: string; kind: 'product' | 'drink'; item?: Item; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [request] = useState(() => crypto.randomUUID());
  const [f, setF] = useState({
    name: item?.variant_group ?? item?.name ?? '', variant: item?.variant ?? '', price: item ? String(item.price) : '', cost: item?.cost != null ? String(item.cost) : '',
    description: item?.description ?? '', category: item?.category ?? '', low: String(item?.low_stock ?? 3), opening: '',
    barcode: item?.barcode ?? '', unit: item?.unit_name ?? 'قطعة', pack: String(item?.pack_size ?? 1),
  });
  const [photo, setPhoto] = useState<string | null>(item?.photo_url ?? null);
  const [track, setTrack] = useState(item?.track_stock ?? kind === 'product');
  const [active, setActive] = useState(item?.active ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, num = false) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: num ? digits(e.target.value) : e.target.value }));
  const save = async () => {
    setErr(null);
    if (f.price === '') return setErr(t('اكتب السعر.'));
    setBusy(true);
    try {
      await call('shop_catalog_save_variant', {
        p_shop: shopId, p_id: item?.id ?? null, p_kind: kind, p_name: f.name, p_price: Number(f.price), p_cost: f.cost === '' ? null : Number(f.cost),
        p_description: f.description, p_category: f.category, p_photo: photo, p_track_stock: track, p_low_stock: Number(f.low) || 0,
        p_active: active, p_opening_stock: Number(f.opening) || 0,
        p_barcode: f.barcode.trim() || null, p_unit: f.unit, p_pack: Number(f.pack), p_request: request, p_variant: f.variant,
      });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3 mg-form">
      <div className="between"><b>{item ? item.name : kind === 'product' ? t('منتج جديد') : t('مشروب جديد')}</b><Toggle on={active} onClick={() => setActive(!active)} label={t('متاح للبيع')} /></div>
      <input className="input" placeholder={kind === 'product' ? t('الاسم (مثلاً: جل شعر)') : t('الاسم (مثلاً: شاي)')} aria-label={kind === 'product' ? t('الاسم (مثلاً: جل شعر)') : t('الاسم (مثلاً: شاي)')} maxLength={40} value={f.name} onChange={set('name')} />
      <label className="field">{t('نوع الصنف (اختياري، مثلاً الحجم أو اللون)')}<input className="input" maxLength={24} value={f.variant} onChange={set('variant')} /></label>
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('سعر البيع (جنيه)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.price} onChange={set('price', true)} /></label>
        <label className="field"><span className="small muted">{t('التكلفة (اختياري)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.cost} onChange={set('cost', true)} /></label>
      </div>
      {kind === 'product' && <input className="input" placeholder={t('التصنيف (اختياري، مثلاً: شعر، دقن)')} aria-label={t('التصنيف (اختياري، مثلاً: شعر، دقن)')} maxLength={30} value={f.category} onChange={set('category')} />}
      <input className="input" placeholder={t('وصف قصير (اختياري)')} aria-label={t('وصف قصير (اختياري)')} maxLength={200} value={f.description} onChange={set('description')} />
      <input className="input" dir="ltr" placeholder={t('الباركود (اختياري)')} maxLength={32} value={f.barcode} onChange={(e) => setF((x) => ({ ...x, barcode: e.target.value.replace(/[^0-9A-Za-z-]/g, '') }))} aria-label={t('الباركود')} />
      <div className="two-inputs">
        <label className="field">{t('وحدة البيع')}<input className="input" maxLength={24} value={f.unit} onChange={set('unit')} /></label>
        <label className="field">{t('عدد الوحدات في العبوة')}<input className="input num" inputMode="numeric" dir="ltr" value={f.pack} onChange={set('pack', true)} /></label>
      </div>
      <label className="opt-row"><input type="checkbox" checked={track} onChange={() => setTrack(!track)} />
        <span><b>{t('تابع المخزون')}</b><span className="muted small">{t('كل بيعة بتنقص من الكمية، وبننبهك لما يقرب يخلص.')}</span></span></label>
      {track && (
        <div className="two-inputs">
          {!item && <label className="field"><span className="small muted">{t('الكمية دلوقتي')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.opening} onChange={set('opening', true)} placeholder="0" /></label>}
          <label className="field"><span className="small muted">{t('نبهني لما يوصل')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.low} onChange={set('low', true)} /></label>
        </div>
      )}
      <PhotoPick shopId={shopId} url={photo} onChange={setPhoto} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two"><button className="btn" disabled={busy} onClick={save}>{busy ? t('بنحفظ...') : t('احفظ')}</button><button className="btn ghost" onClick={onCancel}>{t('رجوع')}</button></div>
      {item && item.track_stock && <StockBox item={item} onDone={onDone} />}
    </section>
  );
}

type Move = { id: string; delta: number; reason: string; note: string; stock_after: number; created_at: string; receipt_no: number | null };
const REASON: Record<string, string> = { restock: 'وارد', adjust: 'جرد', sale: 'بيع', void: 'فاتورة اتلغت', return: 'مرتجع', damage: 'تالف', loss: 'مفقود', purchase: 'مشتريات', purchase_void: 'إلغاء مشتريات', count: 'جرد معتمد' };

/** Stock in (a delivery) or a count correction, and the last moves. */
function StockBox({ item, onDone }: { item: Item; onDone: () => void }) {
  const t = useT();
  const [request] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [packs, setPacks] = useState(false);
  const [qty, setQty] = useState('');
  const [mode, setMode] = useState<'restock' | 'out' | 'adjust' | 'damage' | 'loss'>('restock');
  const [moves, setMoves] = useState<Move[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<Move[]>('shop_item_moves', { p_item: item.id }).then(setMoves).catch(softFail(setMoves, [])); }, [item.id]);
  const apply = async () => {
    setErr(null);
    if (!qty.trim() || (!Number(qty) && mode !== 'adjust')) return setErr(t('اكتب الكمية.'));
    setBusy(true);
    try {
      await call('shop_stock_entry', {
        p_item: item.id, p_action: mode, p_qty: Number(qty), p_packs: packs,
        p_expected_stock: item.stock, p_expected_pack: item.pack_size ?? 1, p_request: request,
      });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-2 mg-stock">
      <b className="row"><Icon name="chart" size={18} />{t('المخزون:')} <span className="num">{n(item.stock)}</span></b>
      <div className="chips">
        {([['restock', 'وارد +'], ['out', 'خرج −'], ['adjust', 'الكمية الصح'], ['damage', t('تالف')], ['loss', t('مفقود')]] as const).map(([k, l]) => (
          <button key={k} type="button" className={`chip${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}>{l}</button>))}
      </div>
      {(item.pack_size ?? 1) > 1 && <label className="field">{t('وحدة الحركة')}
        <select className="input" value={packs ? 'pack' : 'unit'} onChange={(e) => setPacks(e.target.value === 'pack')}>
          <option value="unit">{item.unit_name}</option>
          <option value="pack">{t('عبوة')} ({n(item.pack_size ?? 1)} × {item.unit_name})</option>
        </select>
      </label>}
      <div className="row"><input className="input num" dir="ltr" inputMode="numeric" value={qty} onChange={(e) => setQty(digits(e.target.value, 5))} placeholder={mode === 'adjust' ? t('العدد على الرف') : t('الكمية')} aria-label={mode === 'adjust' ? t('العدد على الرف') : t('الكمية')} />
        <button type="button" className="btn sm" disabled={busy} onClick={apply}>{t('سجّل')}</button></div>
      {err && <p className="err">{err}</p>}
      {moves && moves.length > 0 && (
        <div className="grid gap-1">
          {moves.slice(0, 8).map((m) => (
            <div key={m.id} className="between small"><span>{t(REASON[m.reason] ?? m.reason)}{m.receipt_no ? ` #${m.receipt_no}` : ''}{m.note ? ` · ${m.note}` : ''}</span>
              <span className="num"><b className={m.delta > 0 ? 'pos-in' : 'pos-out'}>{m.delta > 0 ? '+' : ''}{n(m.delta)}</b> → {n(m.stock_after)}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}
