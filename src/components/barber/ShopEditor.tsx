'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { call, callOr, sb } from '@/lib/sb';
import { SERVICE_ICON } from '@/lib/catalog';
import type { DeskInfo } from './ReceiptDesk';
import { onlyDigits } from '@/lib/format';
import HoursEditor, { hoursError, loadWeek, type DayHours } from './HoursEditor';

import { shrink } from '@/lib/shrink-photo';
import { shopUnsaved } from './shop-unsaved';
/** Above this a price gets «متأكد؟» before saving; the database refuses over 5,000. */
const PRICE_SOFT = 1000;


/**
 * The owner edits the shop: photos, name, address, hours, offer and prices. One «احفظ» bar saves
 * the hours and everything else together; leaving with unsaved changes asks first.
 */
export default function ShopEditor({ shopId, info, owner, onSaved, onAddService }: { shopId: string; info: DeskInfo | null; owner: boolean; onSaved: () => void; onAddService?: () => void }) {
  const t = useT();
  const [f, setF] = useState({ name: '', area: '', hours: '', offer: '' });
  const [week, setWeek] = useState<DayHours[] | null>(null);
  const [base, setBase] = useState('');   // what was loaded, to tell unsaved changes
  const [askHigh, setAskHigh] = useState(false);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [mins, setMins] = useState<Record<string, string>>({});   // each service's minutes at this shop (U-2.2)
  const [photos, setPhotos] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [onLanding, setOnLanding] = useState<boolean | null>(null);   // LP3-05: the owner's consent to appear on the احلقلي home page
  useEffect(() => { if (owner) void call<boolean>('shop_landing_show', { p_shop: shopId }).then(setOnLanding).catch(() => setOnLanding(null)); }, [owner, shopId]);

  useEffect(() => {
    if (!info) return;
    const nf = { name: info.name, area: info.area, hours: info.hours, offer: info.offer ?? '' };
    const np = Object.fromEntries(info.services.map((s) => [s.key, s.offered ? String(s.price) : '']));
    const nm = Object.fromEntries(info.services.map((s) => [s.key, String(s.duration_min)]));
    setF(nf); setPrices(np); setMins(nm); setPhotos(info.photos ?? []);
    void loadWeek(shopId).then((w) => { setWeek(w); setBase(JSON.stringify([nf, np, w, nm])); });
  }, [info, shopId]);
  const dirty = !!base && JSON.stringify([f, prices, week, mins]) !== base;
  useEffect(() => {
    shopUnsaved.current = dirty;
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); shopUnsaved.current = false; };
  }, [dirty]);

  if (!info) return <Loading label={t('بنحمّل بيانات المحل...')} />;
  if (!owner) return <div className="empty">{t('صاحب المحل بس اللي يعدّل البيانات.')}</div>;

  const save = async (sure = false) => {
    setMsg(null);
    const bad = week ? hoursError(week) : null;
    if (bad) return setMsg({ ok: false, t: bad });
    if (!sure && info.services.some((s) => Number(prices[s.key]) > PRICE_SOFT)) { setAskHigh(true); return; }
    setAskHigh(false); setBusy(true);
    try {
      const p: Record<string, number> = {};
      let pricesChanged = false;
      for (const s of info.services) {
        const price = Number(prices[s.key]) || 0;
        if (price !== (s.offered ? s.price : 0)) pricesChanged = true;
        p[s.key] = price;
      }
      if (week) await call('shop_hours_set', { p_shop: shopId, p_hours: week });   // also writes the hours text customers see
      await call('shop_edit', { p_shop: shopId, p_name: f.name, p_area: f.area, p_hours: f.hours, p_offer: f.offer, p_prices: pricesChanged ? p : null });
      // minutes: only offered services whose time changed
      const minutes = info.services.filter((s) => Number(prices[s.key]) > 0 && Number(mins[s.key]) && Number(mins[s.key]) !== s.duration_min)
        .map((s) => ({ key: s.key, minutes: Number(mins[s.key]) }));
      if (minutes.length) await callOr('shop_service_minutes_batch', { p_shop: shopId, p_items: minutes }, async () => {
        for (const it of minutes) await call('shop_service_minutes', { p_shop: shopId, p_key: it.key, p_minutes: it.minutes });
      });
      setBase(JSON.stringify([f, prices, week, mins]));
      setMsg({ ok: true, t: t('اتحفظ ✓') }); onSaved();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const savePhotos = async (list: string[]) => {
    await call('shop_set_photos', { p_shop: shopId, p_photos: list });
    setPhotos(list); onSaved();
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true); setMsg(null);
    try {
      const { data } = await sb().auth.getSession();
      const token = data.session?.access_token;
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, 6 - photos.length)) {
        const body = new FormData();
        body.append('shop', shopId);
        body.append('file', await shrink(file), 'photo.jpg');
        const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
        added.push(j.url);
      }
      await savePhotos([...photos, ...added]);
      setMsg({ ok: true, t: t('الصور اترفعت.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setUploading(false); }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  // the first photo is the cover customers see first (R8.2)
  const move = (from: number, to: number) => {
    const list = [...photos];
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x);
    savePhotos(list).catch((e) => setMsg({ ok: false, t: (e as Error).message }));
  };
  return (
    <div className="grid gap-3">
      <section id="setup-photos" className="card grid gap-3">
        <h2 className="desk-h"><Icon name="image" size={22} />{t('صور المحل (')}{photos.length.toLocaleString(uiLocale())} {t('من ٦)')}</h2>
        <div className="photo-grid">
          {photos.map((u, i) => (
            <div key={u} className="photo-cell">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt={t('صورة المحل')} loading="lazy" />
              {i === 0 && <span className="photo-cover">{t('الغلاف')}</span>}
              <button className="icon-btn" aria-label={t('امسح الصورة')} onClick={() => savePhotos(photos.filter((x) => x !== u)).catch((e) => setMsg({ ok: false, t: (e as Error).message }))}><Icon name="trash" size={16} /></button>
              {photos.length > 1 && (
                <span className="photo-order">
                  {i > 0 && <button className="icon-btn" aria-label={t('خليها الغلاف')} title={t('خليها الغلاف')} onClick={() => move(i, 0)}><Icon name="star" size={14} /></button>}
                  {i > 0 && <button className="icon-btn" aria-label={t('قدّمها')} onClick={() => move(i, i - 1)}><Icon name="chevron" size={14} className="flip" /></button>}
                  {i < photos.length - 1 && <button className="icon-btn" aria-label={t('أخّرها')} onClick={() => move(i, i + 1)}><Icon name="chevron" size={14} /></button>}
                </span>
              )}
            </div>
          ))}
          {photos.length < 6 && (
            <label className="photo-cell add">
              <input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} disabled={uploading} />
              <Icon name={uploading ? 'clock' : 'camera'} size={28} /><span className="small">{uploading ? t('بنرفع...') : t('ضيف صورة')}</span>
            </label>
          )}
        </div>
        <span className="muted small">{t('صور واضحة للمحل من جوه وبره وشغلك. الزباين بيشوفوها قبل ما يحجزوا.')} {t('أول صورة هي الغلاف، ورتّب الباقي بالأسهم.')}</span>
        {onLanding !== null && <label className="opt-row"><input type="checkbox" checked={onLanding} onChange={(e) => { const on = e.target.checked; setOnLanding(on); call<boolean>('shop_landing_show', { p_shop: shopId, p_on: on }).then(setOnLanding).catch((err) => { setOnLanding(!on); setMsg({ ok: false, t: (err as Error).message }); }); }} />
          <span>{t('اعرض محلي في صفحة احلقلي الرئيسية')} <span className="muted small">{t('(اسم المحل والعنوان وصورة الغلاف بس)')}</span></span></label>}
      </section>

      <section className="card grid gap-2.5">
        <h2 className="desk-h"><Icon name="store" size={22} />{t('بيانات المحل')}</h2>
        <label className="field"><span className="small muted">{t('اسم المحل')}</span><input className="input" value={f.name} maxLength={80} onChange={set('name')} /></label>
        <label className="field"><span className="small muted">{t('العنوان')}</span><input className="input" value={f.area} maxLength={120} onChange={set('area')} list="ehlaqly-areas" /></label>
        <AreaOptions />
        <label className="field"><span className="small muted between">{t('عرض (يظهر للزباين)')}<span className="num" aria-live="polite">{f.offer.length.toLocaleString(uiLocale())}{t('/١٢٠')}</span></span><input className="input" value={f.offer} maxLength={120} onChange={set('offer')} placeholder={t('مثلاً: الحلاقة العاشرة ببلاش')} /></label>
      </section>

      <div id="setup-hours"><HoursEditor shopId={shopId} owner={owner} value={week} onChange={setWeek} /></div>

      <section className="card grid gap-2">
        <h2 className="desk-h"><Icon name="cash" size={22} />{t('الأسعار (بالجنيه)')}</h2>
        {info.services.map((s) => (
          <label key={s.key} className="price-row three">
            <span className="row"><Icon name={SERVICE_ICON[s.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={20} />{t(s.name)}</span>
            <input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={prices[s.key] ?? ''} onFocus={(e) => e.target.select()}
              aria-label={t('سعر {name}', { name: s.name })} onChange={(e) => setPrices((x) => ({ ...x, [s.key]: onlyDigits(e.target.value, 5) }))} />
            <span className="row small" style={{ gap: 4 }}>
              <input className="input num" dir="ltr" inputMode="numeric" style={{ width: 64 }} value={mins[s.key] ?? ''} disabled={!prices[s.key]}
                onFocus={(e) => e.target.select()} aria-label={t('مدة {name} بالدقايق', { name: s.name })} onChange={(e) => setMins((x) => ({ ...x, [s.key]: onlyDigits(e.target.value, 3) }))} />{t('د')}</span>
          </label>
        ))}
        <span className="muted small">{t('سيب السعر فاضي لو مش بتعمل الخدمة دي. «د» = كام دقيقة بتاخد؛ مواعيد الحجز بتمشي عليها (+٥ دقايق بين كل زبون والتاني).')}</span>
        {onAddService && <button type="button" className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={onAddService}><Icon name="plus" size={16} />{t('خدمة جديدة مش في القايمة')}</button>}
      </section>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.ok && <Icon name="check" size={18} />}<span>{msg.t}</span></p>}
      <div className="save-bar">
        {askHigh ? (
          <>
            <span className="flex-1 small">{t('في سعر أكتر من')} {PRICE_SOFT.toLocaleString(uiLocale())} {t('جنيه. متأكد إن المبلغ ده صح؟')}</span>
            <button className="btn sm" disabled={busy} onClick={() => save(true)}>{t('أيوه، احفظ')}</button>
            <button className="btn sm ghost" onClick={() => setAskHigh(false)}>{t('هراجع')}</button>
          </>
        ) : (
          <>
            <span className="flex-1 small muted">{dirty ? t('عندك تعديلات لسه متحفظتش.') : t('كل حاجة محفوظة.')}</span>
            <button className="btn" disabled={busy || !dirty} onClick={() => save()}><Icon name="check" size={20} />{busy ? t('بنحفظ...') : t('احفظ')}</button>
          </>
        )}
      </div>
    </div>
  );
}

/** R25.6 the areas احلقلي works in, as suggestions for the address (the shop may still write its own). */
function AreaOptions() {
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { void call<{ id: string; name: string }[]>('areas_public').then(setAreas).catch(() => {}); }, []);
  return <datalist id="ehlaqly-areas">{areas.map((a) => <option key={a.id} value={a.name} />)}</datalist>;
}
