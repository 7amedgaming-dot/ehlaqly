'use client';
// Booking Rules V4 6.1: the team finishes a waiting shop for its owner (admin_shop_draft_setup). Every part is optional, and all of
// it goes into the shop when the owner proves the phone and claims it.
import { useState } from 'react';
import Icon from '@/components/Icon';
import HoursEditor, { defaultWeek, hoursError, type DayHours } from '@/components/barber/HoursEditor';
import { shrinkLogo } from '@/components/barber/LogoEditor';
import { useT } from '@/lib/prefs-context';
import { call, sb } from '@/lib/sb';
import { SERVICES, SERVICE_KEYS } from '@/lib/catalog';
import { onlyDigits } from '@/lib/format';
import { shrink } from '@/lib/shrink-photo';

export type DraftSetup = { email?: string; logo?: string; services?: { key: string; price: number }[]; hours?: DayHours[]; workers?: string[]; photos?: string[] };
const PARTS: [Exclude<keyof DraftSetup, 'logo'>, string][] = [['email', 'الإيميل'], ['services', 'الخدمات'], ['hours', 'المواعيد'], ['workers', 'العمال'], ['photos', 'الصور']];
/** What the team has not filled in yet, in words. */
export const missingParts = (s: DraftSetup = {}) => PARTS.filter(([k]) => !s[k]?.length).map(([, label]) => label);
export const partName = (k: string) => PARTS.find(([x]) => x === k)?.[1] ?? k;

async function upload(draft: string, file: Blob, name: string): Promise<string> {
  const { data } = await sb().auth.getSession();
  const body = new FormData();
  body.append('draft', draft); body.append('file', file, name);
  const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` }, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
  return j.url;
}

export default function AdminDraftSetup({ draft, setup, onSaved }: { draft: string; setup: DraftSetup; onSaved: () => Promise<void> }) {
  const t = useT();
  const [email, setEmail] = useState(setup.email ?? '');
  const [prices, setPrices] = useState<Record<string, string>>(Object.fromEntries((setup.services ?? []).map((x) => [x.key, String(x.price)])));
  const [week, setWeek] = useState<DayHours[] | null>(setup.hours?.length ? setup.hours : null);
  const [workers, setWorkers] = useState((setup.workers ?? []).join('\n'));
  const [logo, setLogo] = useState(setup.logo ?? '');
  const [photos, setPhotos] = useState(setup.photos ?? []);
  const [busy, setBusy] = useState<'' | 'save' | 'photo'>('');
  const [err, setErr] = useState('');
  const run = async (what: 'save' | 'photo', f: () => Promise<void>) => {
    setBusy(what); setErr('');
    try { await f(); } catch (x) { setErr((x as Error).message); } finally { setBusy(''); }
  };
  const addPhotos = (files: FileList | null) => files?.length && run('photo', async () => {
    for (const file of Array.from(files).slice(0, 6 - photos.length)) {
      const url = await upload(draft, await shrink(file), 'photo.jpg');
      setPhotos((p) => [...p, url]);
    }
  });
  const save = () => run('save', async () => {
    const bad = week && hoursError(week);
    if (bad) throw new Error(bad);
    await call('admin_shop_draft_setup', { p_draft: draft, p_setup: { email, logo, photos, hours: week ?? [],
      services: SERVICE_KEYS.filter((k) => prices[k]).map((k) => ({ key: k, price: Number(prices[k]) })),
      workers: workers.split('\n').map((w) => w.trim()).filter(Boolean) } });
    await onSaved();
  });
  return (
    <form className="grid gap-3" style={{ maxWidth: 640 }} aria-label={t('بيانات المحل')} noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="small muted">{t('كل ده اختياري. بيتحط في المحل لوحده أول ما صاحبه يستلمه، ويقدر يغيّره.')}</p>
      <label className="field">{t('إيميل صاحب المحل')}
        <input className="input" type="email" dir="ltr" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        <span className="small muted">{t('هيظهرله جاهز، وهو اللي هيأكده بكود يوصله.')}</span></label>
      <fieldset className="grid gap-2">
        <legend className="small"><b>{t('الخدمات والأسعار')}</b> <span className="muted">{t('(سيب السعر فاضي لو الخدمة مش موجودة)')}</span></legend>
        {SERVICE_KEYS.map((k) => <label key={k} className="between small"><span>{t(SERVICES[k].name)}</span>
          <input className="input sm" style={{ width: 96, flexShrink: 0 }} dir="ltr" inputMode="numeric" value={prices[k] ?? ''} onChange={(e) => { const v = onlyDigits(e.target.value, 5); setPrices((p) => ({ ...p, [k]: v })); }} /></label>)}
      </fieldset>
      {week ? <><HoursEditor shopId="" owner value={week} onChange={setWeek} />
        <button type="button" className="link-btn small" onClick={() => setWeek(null)}>{t('شيل المواعيد')}</button></>
        : <button type="button" className="btn sm ghost" onClick={() => setWeek(defaultWeek())}><Icon name="clock" size={16} />{t('ضيف المواعيد')}</button>}
      <label className="field">{t('العمال غير صاحب المحل (كل اسم في سطر)')}
        <textarea className="input" rows={3} value={workers} onChange={(e) => setWorkers(e.target.value)} />
        <span className="small muted">{t('كل اسم بياخد كرسي مقفول، وصاحب المحل يفتحه ويدعي العامل بنفسه.')}</span></label>
      <div className="logo-edit">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} alt={t('لوجو المحل')} className="shop-logo" /> : <span className="shop-logo logo-empty"><Icon name="store" size={28} /></span>}
        <div className="row flex-wrap">
          <label className="btn sm ghost" style={{ width: 'auto' }}><input type="file" accept="image/*" hidden disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void run('photo', async () => setLogo(await upload(draft, await shrinkLogo(file), 'logo.png'))); }} />
            <Icon name="camera" size={16} />{t(logo ? 'غيّر اللوجو' : 'ارفع لوجو')}</label>
          {logo && <button type="button" className="btn sm ghost danger" style={{ width: 'auto' }} disabled={!!busy} onClick={() => setLogo('')}>{t('شيل اللوجو')}</button>}
        </div>
      </div>
      <div className="photo-grid" role="group" aria-label={t('صور المحل')}>
        {photos.map((u) => <div key={u} className="photo-cell">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={u} alt={t('صورة المحل')} loading="lazy" />
          <button type="button" className="icon-btn" aria-label={t('امسح الصورة')} disabled={!!busy} onClick={() => setPhotos((p) => p.filter((x) => x !== u))}><Icon name="trash" size={16} /></button></div>)}
        {photos.length < 6 && <label className="photo-cell add">
          <input type="file" accept="image/*" multiple hidden aria-label={t('ضيف صورة')} disabled={!!busy} onChange={(e) => void addPhotos(e.target.files)} />
          <Icon name={busy === 'photo' ? 'clock' : 'camera'} size={28} /><span className="small">{t(busy === 'photo' ? 'بنرفع...' : 'ضيف صورة')}</span></label>}
      </div>
      {err && <p className="err" role="alert">{t(err)}</p>}
      <button className="btn" disabled={!!busy}>{busy === 'save' ? t('لحظة...') : t('احفظ البيانات')}</button>
    </form>
  );
}
