'use client';
import { useT } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import { usePrefs } from '@/components/PrefsProvider';
import { onlyDigits } from '@/lib/format';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import HoursEditor, { DAY_NAME, type DayHours } from './HoursEditor';
import { call, sb } from '@/lib/sb';
import { SERVICE_ICON } from '@/lib/catalog';
import type { DeskInfo } from './ReceiptDesk';

/** Shrinks a photo on the phone (longest side 1280px, JPEG) before uploading. */
export async function shrink(file: File, side = 1280): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, side / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('img'))), 'image/jpeg', 0.82));
}

type DeskService = { key: string; name: string; duration_min: number; price: number; custom: boolean; chair_id: string | null; offered: boolean };
type ServiceDraft = { key?: string; name: string; duration: string; price: string };

const weekDefaults = () => Array.from({ length: 7 }, (_, dow) => ({ dow, opens: '12:00', closes: '00:00', closed: false }));

/** The owner edits the shop: photos, name, address, hours, offer and prices. */
export default function ShopEditor({ shopId, info, owner, onSaved, onDirty }: { shopId: string; info: DeskInfo | null; owner: boolean; onSaved: () => void; onDirty: (dirty: boolean) => void }) {
  const translate = useT();
  const { prefs: { lang }, t } = usePrefs();
  const [f, setF] = useState({ name: '', area: '' });
  const [services, setServices] = useState<DeskService[] | null>(null);
  const [week, setWeek] = useState<DayHours[] | null>(null);
  const [weekDirty, setWeekDirty] = useState(false);
  const [custom, setCustom] = useState<ServiceDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [confirmPrice, setConfirmPrice] = useState(false);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!info) return;
    setF((prev) => dirty ? prev : { name: info.name, area: info.area });
    setPhotos(info.photos ?? []);
  }, [info, dirty]);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    void Promise.all([
      call<DayHours[]>('shop_hours_get', { p_shop: shopId }),
      call<DeskService[]>('shop_service_list', { p_shop: shopId }),
    ]).then(([hours, list]) => {
      if (!active) return;
      setWeek(hours.length === 7 ? hours : weekDefaults());
      setServices(list.filter((service) => !service.chair_id));
    }).catch((e) => { if (active) setMsg({ ok: false, t: (e as Error).message }); });
    return () => { active = false; };
  }, [shopId, owner]);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  if (!owner) return <div className="empty">{t('صاحب المحل بس اللي يعدّل البيانات.')}</div>;
  if (!info || !week || !services) return <div className="empty">{msg?.t ?? t('بنحمّل بيانات المحل...')}</div>;

  const save = async (confirmed = false) => {
    const changed = Object.fromEntries(Object.entries(prices).map(([key, price]) => [key, Number(price)]));
    const changes = custom.map((s) => ({ ...s, duration: Number(s.duration), price: Number(prices[s.key ?? ''] ?? s.price) }));
    const invalid = weekDirty && week.find((d) => !d.opens || !d.closes || (!d.closed && d.opens === d.closes));
    if (invalid) { setMsg({ ok: false, t: t('راجع ساعة الفتح والقفل يوم {day}.', { day: t(DAY_NAME[invalid.dow]) }) }); return; }
    if (!confirmed && [...Object.values(changed), ...changes.map((s) => s.price)].some((price) => price > 2000)) {
      setConfirmPrice(true);
      return;
    }
    setBusy(true); setMsg(null); setConfirmPrice(false);
    try {
      await call('shop_editor_save', { p_shop: shopId, p_name: f.name, p_area: f.area, p_offer: null,
        p_prices: Object.keys(changed).length ? changed : null, p_week: weekDirty ? week : null, p_custom: changes });
      setWeekDirty(false);
      setDirty(false);
      onSaved();
      const list = await call<DeskService[]>('shop_service_list', { p_shop: shopId });
      setServices(list.filter((service) => !service.chair_id));
      setPrices({});
      setCustom([]);
      setMsg({ ok: true, t: t('اتحفظ.') });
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
      setMsg({ ok: true, t: 'الصور اترفعت.' });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setUploading(false); }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setDirty(true);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };
  const editService = (index: number, patch: Partial<ServiceDraft>) => {
    setDirty(true);
    setCustom((draft) => draft.map((entry, i) => i === index ? { ...entry, ...patch } : entry));
  };

  return (
    <div className="grid gap-3">
      <section className="card grid gap-3">
        <h2 className="desk-h"><Icon name="image" size={22} />{t('صور المحل')} ({fmtNum(photos.length, lang)}/{fmtNum(6, lang)})</h2>
        <div className="photo-grid">
          {photos.map((u) => (
            <div key={u} className="photo-cell">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt={translate('صورة المحل')} loading="lazy" />
              <button className="icon-btn" aria-label={translate('امسح الصورة')} onClick={() => savePhotos(photos.filter((x) => x !== u)).catch((e) => setMsg({ ok: false, t: (e as Error).message }))}><Icon name="trash" size={16} /></button>
            </div>
          ))}
          {photos.length < 6 && (
            <label className="photo-cell add">
              <input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} disabled={uploading} />
              <Icon name={uploading ? 'clock' : 'camera'} size={28} /><span className="small">{uploading ? translate('بنرفع...') : translate('ضيف صورة')}</span>
            </label>
          )}
        </div>
        <span className="muted small">{translate('صور واضحة للمحل من جوه وبره وشغلك. الزباين بيشوفوها قبل ما يحجزوا.')}</span>
      </section>

      <section className="card grid gap-2.5">
        <h2 className="desk-h"><Icon name="store" size={22} />{translate('بيانات المحل')}</h2>
        <label className="field"><span className="small muted">{translate('اسم المحل')}</span><input className="input" value={f.name} disabled={busy} maxLength={80} onChange={set('name')} /></label>
        <label className="field"><span className="small muted">{translate('العنوان')}</span><input className="input" value={f.area} disabled={busy} maxLength={120} onChange={set('area')} /></label>
      </section>

      <HoursEditor week={week} disabled={busy} onChange={(days) => { setDirty(true); setWeekDirty(true); setWeek(days); }} />

      <section className="card grid gap-2">
        <h2 className="desk-h"><Icon name="cash" size={22} />{translate('الأسعار (بالجنيه)')}</h2>
        {services.map((s) => (
          <div key={s.key} className="grid gap-1">
          <label className="price-row">
            <span className="row"><Icon name={SERVICE_ICON[s.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={20} />{s.name}</span>
            <input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={prices[s.key] ?? (s.offered ? String(s.price) : '')} disabled={busy}
              onFocus={(e) => e.target.select()} onChange={(e) => { setDirty(true); setPrices((x) => ({ ...x, [s.key]: onlyDigits(e.target.value).slice(0, 5) })); }} />
          </label>
            {s.custom && !custom.some((entry) => entry.key === s.key) && (
              <button className="btn sm ghost" type="button" disabled={busy} onClick={() => setCustom((list) => [...list, { key: s.key, name: s.name, duration: String(s.duration_min), price: String(s.price) }])}>{t('عدّل الاسم والمدة')}</button>
            )}
          </div>
        ))}
        {custom.map((entry, index) => (
          <fieldset className="grid gap-2" key={entry.key ?? index} disabled={busy}>
            <label className="field">{t('اسم الخدمة')}<input className="input" value={entry.name} maxLength={40} onChange={(e) => editService(index, { name: e.target.value })} /></label>
            <label className="field">{t('المدة (دقيقة)')}<input className="input num" dir="ltr" inputMode="numeric" value={entry.duration} onChange={(e) => editService(index, { duration: onlyDigits(e.target.value).slice(0, 3) })} /></label>
            {!entry.key && <label className="field">{t('السعر (ج)')}<input className="input num" dir="ltr" inputMode="numeric" value={entry.price} onChange={(e) => editService(index, { price: onlyDigits(e.target.value).slice(0, 5) })} /></label>}
            <button className="link-btn small" type="button" onClick={() => setCustom((list) => list.filter((_, i) => i !== index))}>{t('إلغاء')}</button>
          </fieldset>
        ))}
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setDirty(true); setCustom((list) => [...list, { name: '', price: '', duration: '20' }]); }}><Icon name="plus" size={18} />{t('خدمة جديدة')}</button>
        <span className="muted small">{translate('سيب الخانة فاضية لو مش بتعمل الخدمة دي.')}</span>
      </section>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.ok && <Icon name="check" size={18} />}<span>{msg.t}</span></p>}
      <div className="save-bar flex-wrap">
        {confirmPrice && <span role="alert">{t('متأكد إن المبلغ ده صح؟')}</span>}
        <button className="btn lg" disabled={busy || !dirty} onClick={() => void save(confirmPrice)}><Icon name="check" size={22} />{t(busy ? 'بنحفظ...' : 'احفظ')}</button>
        {confirmPrice && <button className="btn ghost" onClick={() => setConfirmPrice(false)}>{t('رجوع')}</button>}
      </div>
    </div>
  );
}
