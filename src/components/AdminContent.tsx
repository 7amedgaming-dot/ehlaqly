'use client';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { askConfirm } from '@/components/Dialogs';

type Area = { id: string; name: string; name_en: string; sort: number; active: boolean; shops: number };
type Banner = { id: string; text_ar: string; text_en: string; link: string | null; audience: 'customers' | 'barbers' | 'everyone';
  starts_at: string; ends_at: string; active: boolean };
const AUD: Record<Banner['audience'], string> = { customers: 'الزباين', barbers: 'الحلاقين', everyone: 'الكل' };
const local = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fmt = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** R25.6 المناطق: the areas احلقلي works in; shop forms suggest them. Read: «shops.read», change: «shops.edit». */
export function AdminAreas({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const [list, setList] = useState<Area[] | null>(null);
  const [f, setF] = useState<{ id: string | null; name: string; name_en: string; sort: string; active: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<Area[]>('admin_areas').then(setList).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); setF(null); await load(); } catch (e) { setErr((e as Error).message); } };
  return (
    <section className="card grid gap-2">
      <div className="between"><h2 className="h3 row"><Icon name="map" size={20} />{t('المناطق')}</h2>
        {canEdit && !f && <button className="btn sm ghost" style={{ flex: 'none' }} onClick={() => setF({ id: null, name: '', name_en: '', sort: '0', active: true })}><Icon name="plus" size={16} />{t('منطقة جديدة')}</button>}</div>
      <span className="muted small">{t('المناطق اللي احلقلي شغال فيها. بتظهر اقتراحات في عنوان المحل.')}</span>
      {list?.map((a) => (
        <button key={a.id} type="button" className={`mg-row${a.active ? '' : ' off'}`} aria-disabled={!canEdit || undefined}
          onClick={() => canEdit && setF({ id: a.id, name: a.name, name_en: a.name_en, sort: String(a.sort), active: a.active })}>
          <span className="mg-main"><b>{a.name}</b><span className="small muted">{a.name_en}{a.shops ? ` · ${t('{v0} محل', { v0: a.shops })}` : ''}</span></span>
          {!a.active && <span className="pill off">{t('واقفة')}</span>}
        </button>
      ))}
      {list && !list.length && <span className="muted small">{t('لسه مفيش مناطق.')}</span>}
      {f && (
        <div className="grid gap-2">
          <label className="field-label">{t('اسم المنطقة')}<input className="input" maxLength={40} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="field-label">{t('الاسم بالإنجليزي')}<input className="input" dir="ltr" maxLength={40} value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} /></label>
          <label className="field-label">{t('الترتيب')}<input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 90 }} value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></label>
          <label className="opt-row"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>{t('شغالة')}</span></label>
          <div className="actions two">
            <button className="btn sm" disabled={f.name.trim().length < 2}
              onClick={() => void run(() => call('admin_area_save', { p_id: f.id, p_name: f.name, p_name_en: f.name_en, p_sort: Number(f.sort) || 0, p_active: f.active }))}>{t('احفظ')}</button>
            {f.id ? <button className="btn sm ghost danger" onClick={() => void (async () => {
              if (await askConfirm(t('تمسح منطقة «{name}» من القايمة؟', { name: f.name }), { title: t('امسح المنطقة'), ok: t('امسح'), cancel: t('إلغاء') })) await run(() => call('admin_area_delete', { p_id: f.id }));
            })()}>{t('امسح')}</button>
              : <button className="btn sm ghost" onClick={() => setF(null)}>{t('إلغاء')}</button>}
          </div>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}

/** R25.6 الإعلانات: a short message for customers, barbers or everyone between two times. Permission «listings». */
export function AdminBanners() {
  const t = useT();
  const [list, setList] = useState<Banner[] | null>(null);
  const [f, setF] = useState<(Omit<Banner, 'id' | 'link'> & { id: string | null; link: string }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<Banner[]>('admin_banners').then(setList).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  const fresh = () => ({ id: null, text_ar: '', text_en: '', link: '', audience: 'everyone' as const, active: true,
    starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 7 * 86400_000).toISOString() });
  const save = async () => {
    if (!f) return;
    setErr(null);
    try {
      await call('admin_banner_save', { p_id: f.id, p_text_ar: f.text_ar, p_text_en: f.text_en, p_link: f.link || null, p_audience: f.audience,
        p_starts_at: f.starts_at, p_ends_at: f.ends_at, p_active: f.active });
      setF(null); await load();
    } catch (e) { setErr((e as Error).message); }
  };
  const now = Date.now();
  return (
    <section className="card grid gap-2">
      <div className="between"><h2 className="h3 row"><Icon name="image" size={20} />{t('الإعلانات')}</h2>
        {!f && <button className="btn sm ghost" style={{ flex: 'none' }} onClick={() => setF(fresh())}><Icon name="plus" size={16} />{t('إعلان جديد')}</button>}</div>
      <span className="muted small">{t('شريط فوق الصفحات للزباين أو الحلاقين أو الكل، في المدة اللي تحددها. أي حد يقدر يقفله عنده.')}</span>
      {list?.map((b) => {
        const live = b.active && new Date(b.starts_at).getTime() <= now && now < new Date(b.ends_at).getTime();
        return (
          <button key={b.id} type="button" className={`mg-row${live ? '' : ' off'}`} onClick={() => setF({ ...b, link: b.link ?? '' })}>
            <span className="mg-main"><b dir="auto">{b.text_ar}</b><span className="small muted">{t(AUD[b.audience])} · {fmt(b.starts_at)} ← {fmt(b.ends_at)}</span></span>
            <span className={`pill ${live ? 'ok' : 'off'}`}>{live ? t('ظاهر دلوقتي') : t('مش ظاهر')}</span>
          </button>
        );
      })}
      {f && (
        <div className="grid gap-2">
          <label className="field-label">{t('نص الإعلان')}<textarea className="input" rows={2} maxLength={200} required value={f.text_ar} onChange={(e) => setF({ ...f, text_ar: e.target.value })} /></label>
          <label className="field-label">{t('النص بالإنجليزي (اختياري)')}<textarea className="input" dir="ltr" rows={2} maxLength={200} value={f.text_en} onChange={(e) => setF({ ...f, text_en: e.target.value })} /></label>
          <label className="field-label">{t('الرابط (اختياري)')}<input className="input" dir="ltr" type="url" inputMode="url" maxLength={300} placeholder="https://… / /explore" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
          <div className="chips" role="group" aria-label={t('الجمهور')}>{(Object.keys(AUD) as Banner['audience'][]).map((a) => (
            <button key={a} type="button" aria-pressed={f.audience === a} className={`chip${f.audience === a ? ' on' : ''}`} onClick={() => setF({ ...f, audience: a })}>{t(AUD[a])}</button>
          ))}</div>
          <label className="field-label">{t('من')}<input className="input" type="datetime-local" value={local(f.starts_at)} onChange={(e) => e.target.value && setF({ ...f, starts_at: new Date(e.target.value).toISOString() })} /></label>
          <label className="field-label">{t('لحد')}<input className="input" type="datetime-local" value={local(f.ends_at)} onChange={(e) => e.target.value && setF({ ...f, ends_at: new Date(e.target.value).toISOString() })} /></label>
          <label className="opt-row"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>{t('شغال')}</span></label>
          <div className="actions two">
            <button className="btn sm" disabled={f.text_ar.trim().length < 2} onClick={() => void save()}>{t('احفظ')}</button>
            <button className="btn sm ghost" onClick={() => setF(null)}>{t('إلغاء')}</button>
          </div>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}

/** R25.6 نسخة الشروط: publishing a new version makes every account accept it again. Super admin, sensitive. */
export function AdminTermsVersion() {
  const t = useT();
  const [cur, setCur] = useState<{ version: string; summary: string } | null>(null);
  const [f, setF] = useState({ version: '', summary: '' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => { void call<{ version: string; summary: string }>('terms_required').then(setCur).catch(() => {}); }, []);
  const publish = async () => {
    setMsg(null);
    try {
      setCur(await call('admin_set_terms_version', { p_version: f.version, p_summary: f.summary }));
      setF({ version: '', summary: '' }); setMsg({ ok: true, t: t('اتنشرت. كل حساب هيوافق عليها أول ما يفتح.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <section className="card grid gap-2">
      <h2 className="h3 row"><Icon name="shield" size={20} />{t('نسخة الشروط')}</h2>
      <span className="muted small">{t('النسخة الحالية:')} <b className="num" dir="ltr">{cur?.version ?? '…'}</b>. {t('غيّر صفحة الشروط الأول، وبعدين انشر نسخة جديدة: كل حساب هيتطلب منه يوافق تاني.')}</span>
      <label className="field-label">{t('النسخة الجديدة (سنة-شهر)')}<input className="input num" dir="ltr" maxLength={7} placeholder="2027-01" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></label>
      <label className="field-label">{t('ملخص اللي اتغير (بيظهر للناس)')}<textarea className="input" rows={2} maxLength={400} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></label>
      <button className="btn sm" disabled={!/^\d{4}-\d{2}$/.test(f.version) || f.summary.trim().length < 5} onClick={() => void publish()}>{t('انشر النسخة الجديدة')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{msg.t}</span></p>}
    </section>
  );
}
