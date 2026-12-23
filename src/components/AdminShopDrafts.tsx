'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm } from '@/components/Dialogs';
import { useT } from '@/lib/prefs-context';
import { call, callOr, sb } from '@/lib/sb';
import type { AppError } from '@/lib/errors';
import { uiLocale } from '@/lib/i18n';
import { latinDigits } from '@/lib/format';
import AdminDraftSetup, { missingParts, partName, type DraftSetup } from './AdminDraftSetup';

const MapView = dynamic(() => import('./MapView'), { ssr: false });

/* A3.5: the admin adds a shop in the barber's name. It is only a draft (customers never see it) until the barber
   signs up with that phone, proves it with the WhatsApp code and taps «ده محلي». Owner decision 2026-12-15.
   Booking Rules V4 section 6: the barber's consent is recorded first, and an invite link tells him what waits for him.
   The link opens nothing by itself, so the team never holds a code, a password or a session of the barber. */
type Draft = { id: string; owner_name: string; owner_phone: string; shop_name: string; area: string; plan: string | null; note: string;
  created_at: string; by: string; state: 'open' | 'claimed' | 'cancelled' | 'declined'; claimed_shop_id: string | null;
  consent_via?: string | null; invited_at?: string | null; invite_expires_at?: string | null; invite_opened_at?: string | null; setup?: DraftSetup; setup_skipped?: string[] };
type Stats = { shops: { all: number; assisted: number }; staff: { name: string; saved: number; invited: number; claimed: number; live: number; paying: number }[] };
const CONSENT: Record<string, string> = { call: 'مكالمة', visit: 'زيارة المحل', whatsapp: 'واتساب' };
const STATE: Record<Draft['state'], [string, string]> = { open: ['warn', 'مستني الحلاق'], claimed: ['ok', 'اتربط بحسابه'], cancelled: ['busy', 'اتلغى'], declined: ['busy', 'صاحب الرقم قال مش محله'] };
const EMPTY = { owner: '', phone: '', shop: '', area: '', place: '', plan: '', note: '', gov: '', city: '', consent: '' };

const CAIRO = { lat: 30.0444, lng: 31.2357 };
type Gov = { code: string; name: string; name_en: string | null; lat: number; lng: number };
type City = { id: number; governorate: string; name: string; lat: number; lng: number };

/** «30.05, 31.23», or a Google Maps link with @lat,lng / q=lat,lng / !3dlat!4dlng. */
export function parsePlace(text: string): { lat: number; lng: number } | null {
  const s = latinDigits(text).replace(/،/g, ',').replace(/٫/g, '.');
  const m = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) ?? s.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
    ?? s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? s.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export default function AdminShopDrafts({ canEdit, canPlans }: { canEdit: boolean; canPlans: boolean }) {
  const t = useT();
  const [list, setList] = useState<Draft[] | null>(null);
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState<{ key: string; name: string }[]>([]);
  const [f, setF] = useState(EMPTY);
  const [govs, setGovs] = useState<Gov[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [view, setView] = useState<{ lat: number; lng: number; zoom: number }>({ ...CAIRO, zoom: 11 });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [setupOf, setSetupOf] = useState<string | null>(null);   // the draft whose details are open
  const [invite, setInvite] = useState<{ draft: string; url: string; copied?: boolean } | null>(null);
  const load = useCallback(async () => {
    const [rows, numbers] = await Promise.all([callOr<Draft[]>('admin_shop_drafts', {}, async () => []).catch(() => []),
      callOr<Stats | null>('admin_assisted_stats', {}, async () => null).catch(() => null)]);
    setList(rows); setStats(numbers);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!open || govs.length) return;
    void sb().from('eg_governorates').select('code, name, name_en, lat, lng').order('sort').then(({ data }) => setGovs((data ?? []) as Gov[]));
  }, [open, govs.length]);
  useEffect(() => {
    if (!f.gov) { setCities([]); return; }
    void sb().from('eg_cities').select('id, governorate, name, lat, lng').eq('governorate', f.gov).order('sort').then(({ data }) => setCities((data ?? []) as City[]));
  }, [f.gov]);
  useEffect(() => { if (open && canPlans) void call<{ key: string; name: string }[]>('admin_plans').then(setPlans).catch(() => setPlans([])); }, [open, canPlans]);
  // Build on the latest form: a second edit can arrive before the render of the first, and `f` would drop it.
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { const v = e.target.value; setF((p) => ({ ...p, [k]: v })); };
  const fromText = (v: string) => { setF((x) => ({ ...x, place: v })); const p = parsePlace(v); if (p) { setPin(p); setView({ ...p, zoom: 16 }); } };
  const pickGov = (code: string) => { setF((x) => ({ ...x, gov: code, city: '' })); const g = govs.find((x) => x.code === code); if (g) setView({ lat: g.lat, lng: g.lng, zoom: 10 }); };
  const pickCity = (id: string) => { setF((x) => ({ ...x, city: id })); const c = cities.find((x) => String(x.id) === id); if (c) setView({ lat: c.lat, lng: c.lng, zoom: 14 }); };
  const save = async (e?: React.FormEvent, confirmed = false) => {
    e?.preventDefault();
    if (!f.city) { setErr(t('اختار المحافظة والمدينة.')); return; }
    if (!pin) { setErr(t('حدد مكان المحل على الخريطة.')); return; }
    setBusy(true); setErr(''); setOk('');
    try {
      await call('admin_shop_draft_create', { p_owner_name: f.owner, p_owner_phone: latinDigits(f.phone), p_shop_name: f.shop, p_city: Number(f.city), p_area: f.area,
        p_lat: pin.lat, p_lng: pin.lng, p_plan: f.plan || null, p_note: f.note, p_consent: f.consent, p_confirm: confirmed });
      setOk(t('اتسجّل «{shop}». هيظهر لـ{owner} أول ما يسجّل بنفس الرقم ويأكده.', { shop: f.shop, owner: f.owner }));
      setF(EMPTY); setPin(null); setOpen(false);
      await load();
    } catch (x) {
      setBusy(false);
      if ((x as AppError).code === 'confirm_needed' && !confirmed) {
        if (await askConfirm(t((x as Error).message), { title: t('فيه محل شبهه'), ok: t('ده محل تاني، سجّله'), cancel: t('رجوع') })) await save(undefined, true);
      } else setErr((x as Error).message);
    } finally { setBusy(false); }
  };
  const makeInvite = async (d: Draft) => {
    setErr(''); setBusy(true);
    try {
      const { token } = await call<{ token: string }>('admin_shop_draft_invite', { p_draft: d.id });
      // after the #, so the link never reaches a server log or another site
      setInvite({ draft: d.id, url: `${location.origin}/barber#invite=${token}` });
      await load();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const copyInvite = async () => {
    if (!invite) return;
    try { await navigator.clipboard.writeText(invite.url); setInvite({ ...invite, copied: true }); } catch { setErr(t('النسخ مش شغال هنا. ابعت اللينك واتساب.')); }
  };
  const cancel = async (d: Draft) => {
    if (!await askConfirm(t('تلغي «{shop}» اللي مستني {owner}؟', { shop: d.shop_name, owner: d.owner_name }), {
      title: t('إلغاء محل مستني صاحبه'), ok: t('الغيه'), cancel: t('رجوع'), danger: true })) return;
    try { await call('admin_shop_draft_cancel', { p_draft: d.id }); await load(); } catch (x) { setErr((x as Error).message); }
  };
  if (list === null) return null;
  const waiting = list.filter((d) => d.state === 'open');
  const n = (x: number) => x.toLocaleString(uiLocale());
  /** Where the invite stands: the next thing the team should do about this shop. */
  const inviteStep = (d: Draft) => !d.invited_at ? 'لسه ما اتعملتلوش دعوة.' : d.invite_opened_at ? 'صاحب المحل فتح الدعوة ولسه ما ربطش المحل.'
    : d.invite_expires_at && Date.parse(d.invite_expires_at) < Date.now() ? 'الدعوة خلصت. اعمل واحدة جديدة.' : 'الدعوة اتعملت ولسه ما اتفتحتش.';
  return (
    <section className="card grid gap-3 quality" aria-label={t('محلات مستنية أصحابها')}>
      <div className="between wrap">
        <h2 className="h3 row"><Icon name="plus" size={22} />{t('محلات مستنية أصحابها')}</h2>
        {canEdit && <button type="button" className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>{t('ضيف محل لحلاق')}</button>}
      </div>
      <p className="small muted">{t('المحل بيتسجل باسم الحلاق ورقمه، ومش بيظهر للزباين. أول ما الحلاق يسجّل بنفس الرقم ويأكده بالكود، بيلاقيه ويربطه بحسابه.')}</p>
      {ok && <p className="note ok" role="status"><span>{ok}</span></p>}
      {stats?.shops && <details>
        <summary className="small">{t('آخر 30 يوم: {n} محل جديد، منهم {a} سجّلهم الفريق', { n: n(stats.shops.all), a: n(stats.shops.assisted) })}</summary>
        {stats.staff.length > 0 && <div className="table-wrap" tabIndex={0}><table className="table small">
          <thead><tr><th>{t('الموظف')}</th><th>{t('سجّل')}</th><th>{t('عمل دعوة')}</th><th>{t('صاحبه استلمه')}</th><th>{t('شغال')}</th><th>{t('دافع')}</th></tr></thead>
          <tbody>{stats.staff.map((s, i) => <tr key={i}><td>{s.name}</td><td className="num">{n(s.saved)}</td><td className="num">{n(s.invited)}</td><td className="num">{n(s.claimed)}</td><td className="num">{n(s.live)}</td><td className="num">{n(s.paying)}</td></tr>)}</tbody>
        </table></div>}
      </details>}
      {open && canEdit && (
        <form className="grid gap-2" onSubmit={(e) => void save(e)}>
          <div className="two-inputs">
            <label className="field">{t('اسم الحلاق')}<input className="input" required minLength={2} maxLength={80} value={f.owner} onChange={set('owner')} /></label>
            <label className="field">{t('موبايل الحلاق')}<input className="input" required dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={f.phone} onChange={set('phone')} /></label>
          </div>
          <div className="two-inputs">
            <label className="field">{t('اسم المحل')}<input className="input" required minLength={2} maxLength={80} value={f.shop} onChange={set('shop')} /></label>
            <label className="field">{t('عنوان المحل')}<input className="input" required minLength={3} maxLength={200} value={f.area} onChange={set('area')} /></label>
          </div>
          <div className="two-inputs">
            <label className="field">{t('المحافظة')}
              <select className="input" required value={f.gov} onChange={(e) => pickGov(e.target.value)}>
                <option value="">{t('اختار')}</option>
                {govs.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
              </select></label>
            <label className="field">{t('المدينة')}
              <select className="input" required disabled={!f.gov} value={f.city} onChange={(e) => pickCity(e.target.value)}>
                <option value="">{t('اختار')}</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
          </div>
          <label className="field">{t('المكان: لينك جوجل ماب أو الإحداثيات')}
            <input className="input" dir="ltr" value={f.place} placeholder="30.0444, 31.2357" onChange={(e) => fromText(e.target.value)} /></label>
          <div className="draft-map">
            <MapView label={t('حرّك الخريطة لحد ما العلامة تبقى على المحل')} height={220} fit={false} points={[]}
              center={view} onMove={(c) => setPin({ lat: c.lat, lng: c.lng })} />
            <span className="draft-pin" aria-hidden="true"><Icon name="pin" size={28} /></span>
          </div>
          <span className="small muted num" dir="ltr">{pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : t('لسه ما اتحددش مكان')}</span>
          {canPlans && plans.length > 0 && (
            <label className="field">{t('الباقة')}
              <select className="input" value={f.plan} onChange={set('plan')}>
                <option value="">{t('زي أي محل جديد')}</option>
                {plans.map((p) => <option key={p.key} value={p.key}>{t(p.name)}</option>)}
              </select></label>
          )}
          <label className="field">{t('ملاحظة للفريق')}<input className="input" maxLength={300} value={f.note} onChange={set('note')} /></label>
          <label className="field">{t('صاحب المحل وافق إزاي؟')}
            <select className="input" required value={f.consent} onChange={set('consent')}>
              <option value="">{t('اختار')}</option>
              {Object.entries(CONSENT).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
            </select>
            <span className="small muted">{t('لازم يوافق إننا نسجّل اسمه ورقمه ومحله. متطلبش منه كود ولا كلمة سر.')}</span></label>
          {err && <p className="err" role="alert">{t(err)}</p>}
          <button className="btn" disabled={busy}>{busy ? t('لحظة...') : t('سجّل المحل')}</button>
        </form>
      )}
      {!open && err && <p className="err" role="alert">{t(err)}</p>}
      {list.length === 0 ? <span className="small muted">{t('مفيش محلات مستنية.')}</span> : (
        <div className="grid gap-2">
          <span className="small muted">{t('{n} مستني', { n: waiting.length })}</span>
          {list.map((d) => (
            <div key={d.id} className="admin-shop" data-draft={d.state}>
              <div className="between wrap">
                <b>{d.shop_name}</b>
                <span className={`pill ${STATE[d.state][0]}`}>{t(STATE[d.state][1])}</span>
              </div>
              <span className="small muted">{d.owner_name} · <span className="num" dir="ltr">{d.owner_phone}</span>{d.area ? ` · ${d.area}` : ''}{d.plan ? ` · ${d.plan}` : ''}</span>
              {d.note && <span className="small">{d.note}</span>}
              <span className="small muted">{t('سجّله {name}', { name: d.by || '—' })}{d.consent_via ? ` · ${t('الموافقة: {how}', { how: t(CONSENT[d.consent_via] ?? d.consent_via) })}` : ''}</span>
              {d.state === 'open' && <span className="small">{t(inviteStep(d))}</span>}
              {d.state === 'open' && missingParts(d.setup).length > 0 && <span className="small muted">{t('ناقص: {parts}', { parts: missingParts(d.setup).map((x) => t(x)).join(t('، ')) })}</span>}
              {!!d.setup_skipped?.length && <span className="small">{t('ما اتحفظش مع الاستلام: {parts}', { parts: d.setup_skipped.map((x) => t(partName(x))).join(t('، ')) })}</span>}
              {canEdit && d.state === 'open' && <div className="chips">
                <button type="button" className="chip" aria-expanded={setupOf === d.id} onClick={() => setSetupOf(setupOf === d.id ? null : d.id)}>{t('كمّل بيانات المحل')}</button>
                <button type="button" className="chip" disabled={busy} onClick={() => void makeInvite(d)}>{t(d.invited_at ? 'دعوة جديدة' : 'اعمل دعوة')}</button>
                <button type="button" className="chip danger" onClick={() => void cancel(d)}>{t('الغيه')}</button></div>}
              {canEdit && d.state === 'open' && setupOf === d.id && <AdminDraftSetup draft={d.id} setup={d.setup ?? {}}
                onSaved={async () => { await load(); setSetupOf(null); setOk(t('اتحفظت بيانات «{shop}».', { shop: d.shop_name })); }} />}
              {invite?.draft === d.id && d.state === 'open' && <div className="note wrap" role="status">
                <span>{t('الدعوة جاهزة وشغالة 7 أيام. ابعتها لصاحب المحل بس. لو عملت دعوة تانية، دي هتقف.')}</span>
                <span className="row wrap gap-2">
                  <a className="btn sm" target="_blank" rel="noreferrer" href={`https://wa.me/${d.owner_phone.replace('+', '')}?text=${encodeURIComponent(
                    `أهلاً ${d.owner_name}، فريق احلقلي سجّل «${d.shop_name}» زي ما اتفقنا. افتح اللينك واعمل حساب بنفس رقمك عشان تستلم محلك:\n${invite.url}\nمحدش من احلقلي هيطلب منك كود أو كلمة سر.`)}`}>
                    <Icon name="chat" size={16} />{t('ابعتها واتساب')}</a>
                  <button type="button" className="btn sm ghost" onClick={() => void copyInvite()}>{t(invite.copied ? 'اتنسخ' : 'انسخ اللينك')}</button></span></div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
