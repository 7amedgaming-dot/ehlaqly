'use client';
// Location System 2.0: «إدارة المواقع الجغرافية». Counts, the check's dry run then «طبّق», a map and a list with filters,
// confirm / reject with a reason / edit the pin / recheck one shop, notify owners in bulk (once a day per shop),
// suspicious duplicates from OpenStreetMap, and the place history. Customers' places are never stored, so never shown.
import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { directionsUrl } from '@/lib/maps';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import ShopPlace, { EMPTY_PLACE, type Place } from '@/components/barber/ShopPlace';
import type { MapPoint } from './MapView';
import Icon from './Icon';
import { scrollMotion } from '@/lib/prefs';

const MapView = dynamic(() => import('./MapView'), { ssr: false });

type Status = 'ok' | 'verified' | 'review' | 'legacy' | 'invalid' | 'mismatch' | 'missing';
type Row = { id: string; name: string; area: string | null; lat: number | null; lng: number | null; status: Status;
  source: 'gps' | 'map' | 'admin' | null; accuracy: number | null; updated_at: string | null; asked_at: string | null;
  governorate: string | null; governorate_code: string | null; city: string | null; branch: boolean; note: string | null;
  checked_at: string | null; issue: string | null; hidden: boolean };
type Overview = { shops: number; branches: number; by_status: Partial<Record<Status, number>>; hidden: number; asked_today: number;
  listings: number; listings_removed: number; listings_synced_at: string | null; duplicates: number };
type Audit = { applied: boolean; checked: number; issues: Record<string, number>; changes: { id: string; name: string; from: Status; to: Status; issue: string; branch: boolean }[];
  changed: number; owners_told: number };
type Match = { id: number; distance_m: number; same_name: boolean; listing: { id: string; name: string; address: string; source_id: string };
  shop: { id: string; name: string; area: string } };
type Log = { id: number; name: string; at: string; action: string; actor: string | null; from: Status | null; to: Status | null; note: string | null };

const STATUS: Record<Status, [string, string, string]> = {
  review: ['مستني مراجعة', 'warn', '#d97706'], mismatch: ['العنوان مش زي الـ pin', 'busy', '#c0392b'],
  invalid: ['مكان غلط', 'busy', '#b42318'], missing: ['من غير مكان', 'busy', '#7c3aed'],
  legacy: ['مش متأكد منه', 'off', '#8a8a8a'], ok: ['المالك أكّده', 'ok', '#1f9d55'], verified: ['احلقلي أكّده', 'ok', '#0f766e'],
};
const ISSUE: Record<string, string> = {
  missing: 'مفيش مكان', invalid_coords: 'إحداثيات صفر أو بايظة', outside_egypt: 'برّه مصر', swapped: 'خط الطول والعرض مقلوبين',
  default: 'نقطة افتراضية (وسط البلد / نص مدينة)', branch_copy: 'فرع على مكان المحل الرئيسي', gov_mismatch: 'برّه المحافظة المختارة',
  text_mismatch: 'العنوان المكتوب في محافظة تانية',
};
const day = (x: string | null) => (x ? new Date(x).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' }) : '—');
const detail = (id: string) => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: id }));

export default function AdminShopLocations({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ov, setOv] = useState<Overview | null>(null);
  const [only, setOnly] = useState<'' | Status | 'hidden'>('');
  const [gov, setGov] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [audit, setAudit] = useState<Audit | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [log, setLog] = useState<Log[] | null>(null);
  const [edit, setEdit] = useState<{ row: Row; place: Place; reason: string } | null>(null);
  const [reject, setReject] = useState<{ row: Row; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    void call<Row[]>('admin_shop_locations').then(setRows).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
    void call<Overview>('admin_location_overview').then(setOv).catch(() => {});
    void call<Match[]>('admin_listing_matches').then(setMatches).catch(() => setMatches([]));
    void call<Log[]>('admin_location_log', { p_shop: null, p_limit: 50 }).then(setLog).catch(() => setLog([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true); setMsg(null);
    try { const text = await fn(); if (text) setMsg({ ok: true, text }); load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const dryRun = () => run(async () => { setAudit(await call<Audit>('admin_location_audit', { p_apply: false, p_shop: null })); });
  const apply = () => run(async () => {
    const r = await call<Audit>('admin_location_audit', { p_apply: true, p_shop: null });
    setAudit(r);
    return t('اتطبّق: {n} محل اتغيرت حالته، واتبعت لـ {m} صاحب محل.', { n: r.changed, m: r.owners_told });
  });
  const recheck = (r: Row) => run(async () => {
    const a = await call<Audit>('admin_location_audit', { p_apply: true, p_shop: r.id });
    return a.changed ? t('«{name}» اتحوّل لـ {s}.', { name: r.name, s: t(STATUS[a.changes[0].to][0]) }) : t('«{name}» مفيهوش تغيير.', { name: r.name });
  });
  const confirm = (r: Row) => run(async () => { await call('admin_location_set', { p_shop: r.id, p_action: 'confirm' }); return t('اتأكد مكان «{name}».', { name: r.name }); });
  const sendReject = () => reject && run(async () => {
    await call('admin_location_set', { p_shop: reject.row.id, p_action: 'reject', p_reason: reject.reason });
    const name = reject.row.name; setReject(null);
    return t('اترفض مكان «{name}» واتبعت لصاحبه.', { name });
  });
  const saveEdit = () => edit && run(async () => {
    if (!edit.place.city || !edit.place.point) throw new Error(t('اختار المدينة وحط الـ pin.'));
    await call('admin_location_set', { p_shop: edit.row.id, p_action: 'edit', p_reason: edit.reason || null, p_city: edit.place.city,
      p_lat: edit.place.point.lat, p_lng: edit.place.point.lng });
    const name = edit.row.name; setEdit(null);
    return t('اتعدّل مكان «{name}» واتأكد.', { name });
  });
  const notify = (ids: string[]) => run(async () => {
    const n = await call<number>('admin_location_notify', { p_shops: ids });
    setPicked(new Set());
    return t('اتبعت لـ {n} صاحب محل (اللي اتبعتله النهارده أو مكانه سليم اتساب).', { n });
  });
  const decide = (m: Match, same: boolean) => run(async () => { await call('admin_listing_match_decide', { p_match: m.id, p_same: same }); });

  const govs = useMemo(() => [...new Map((rows ?? []).filter((r) => r.governorate_code).map((r) => [r.governorate_code!, r.governorate!])).entries()], [rows]);
  const shown = (rows ?? []).filter((r) => (!only || (only === 'hidden' ? r.hidden : r.status === only)) && (!gov || r.governorate_code === gov)
    && (!q.trim() || `${r.name} ${r.area ?? ''} ${r.city ?? ''}`.includes(q.trim())));
  const points: MapPoint[] = shown.filter((r) => r.lat != null && r.lng != null)
    .map((r) => ({ id: r.id, lat: r.lat!, lng: r.lng!, kind: 'shop', color: STATUS[r.status][2], size: 7 }));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section className="card grid gap-3" aria-labelledby="loc-admin-h">
      <h2 id="loc-admin-h" className="h3 row"><Icon name="pin" size={20} />{t('إدارة المواقع الجغرافية')}</h2>
      <p className="muted small">{t('الفحص مش بيغيّر مكان أي محل. المحل اللي مكانه غلط أو مش مطابق بيستخبى من بحث الزباين والحجز من التطبيق، والكاشير والحسابات شغالين عادي.')}</p>

      {ov && <div className="kpi-grid">
        <div className="kpi"><Icon name="store" size={20} /><b className="num">{ov.shops}</b><span>{t('محل')} · {t('{n} فرع', { n: ov.branches })}</span></div>
        <div className="kpi"><Icon name="check" size={20} /><b className="num">{(ov.by_status.ok ?? 0) + (ov.by_status.verified ?? 0)}</b><span>{t('مكانه متأكد')}</span></div>
        <div className="kpi"><Icon name="info" size={20} /><b className="num">{ov.by_status.legacy ?? 0}</b><span>{t('مش متأكد منه')}</span></div>
        <div className="kpi"><Icon name="alert" size={20} /><b className="num">{ov.hidden}</b><span>{t('مستخبي من البحث')}</span></div>
        <div className="kpi"><Icon name="bell" size={20} /><b className="num">{ov.asked_today}</b><span>{t('اتبعتلهم النهارده')}</span></div>
        <div className="kpi"><Icon name="map" size={20} /><b className="num">{ov.listings}</b><span>{t('محل من OpenStreetMap')}{ov.listings_synced_at ? ` · ${day(ov.listings_synced_at)}` : ''}</span></div>
        <div className="kpi"><Icon name="users" size={20} /><b className="num">{ov.duplicates}</b><span>{t('تكرار محتمل')}</span></div>
      </div>}

      <div className="row wrap gap-2">
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void dryRun()}><Icon name="search" size={16} />{t('فحص تجريبي (من غير تغيير)')}</button>
        {canEdit && audit && !audit.applied && audit.changes.length > 0 &&
          <button type="button" className="btn sm" disabled={busy} onClick={() => void apply()}><Icon name="check" size={16} />{t('طبّق النتيجة ({n} محل)', { n: audit.changes.length })}</button>}
      </div>
      {audit && <div className="note small" role="status"><span className="grid gap-1">
        <b>{audit.applied ? t('اتطبّق') : t('فحص تجريبي: مفيش حاجة اتغيرت')} · {t('اتفحص {n} محل', { n: audit.checked })}</b>
        {Object.entries(audit.issues).map(([k, v]) => <span key={k}>{t(ISSUE[k] ?? k)}: <b className="num">{v}</b></span>)}
        {audit.changes.map((c) => <span key={c.id}>«{c.name}»: {t(STATUS[c.from][0])} ← {t(STATUS[c.to][0])} ({t(ISSUE[c.issue] ?? c.issue)})</span>)}
        {!audit.changes.length && <span>{t('مفيش محل هيتغير.')}</span>}
      </span></div>}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.text}</p>}

      <div className="chips" role="group" aria-label={t('الحالة')}>
        <button type="button" className={`chip${only === '' ? ' on' : ''}`} onClick={() => setOnly('')}>{t('الكل')} <span className="num">{rows?.length ?? 0}</span></button>
        <button type="button" className={`chip${only === 'hidden' ? ' on' : ''}`} onClick={() => setOnly('hidden')}>{t('مستخبي من البحث')} <span className="num">{rows?.filter((r) => r.hidden).length ?? 0}</span></button>
        {(Object.keys(STATUS) as Status[]).map((k) => <button key={k} type="button" className={`chip${only === k ? ' on' : ''}`} onClick={() => setOnly(k)}>
          {t(STATUS[k][0])} <span className="num">{rows?.filter((r) => r.status === k).length ?? 0}</span></button>)}
      </div>
      <div className="row wrap gap-2">
        <select className="input sm" aria-label={t('المحافظة')} value={gov} onChange={(e) => setGov(e.target.value)}>
          <option value="">{t('كل المحافظات')}</option>{govs.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        <input className="input sm" type="search" aria-label={t('ابحث باسم المحل أو العنوان')} placeholder={t('ابحث باسم المحل أو العنوان')} value={q} onChange={(e) => setQ(e.target.value)} />
        {canEdit && picked.size > 0 && <button type="button" className="btn sm" disabled={busy} onClick={() => void notify([...picked])}>
          <Icon name="bell" size={16} />{t('ابعت لأصحاب المحلات المحددة ({n})', { n: picked.size })}</button>}
      </div>

      <MapView label={t('خريطة مواقع المحلات')} height={320} cluster points={points}
        onPick={(id) => document.getElementById(`loc-${id}`)?.scrollIntoView({ behavior: scrollMotion(), block: 'center' })} />

      {edit && <div className="card grid gap-2" role="dialog" aria-label={t('تعديل مكان {name}', { name: edit.row.name })}>
        <b>{t('تعديل مكان «{name}»', { name: edit.row.name })}</b>
        <ShopPlace value={edit.place} onChange={(p) => setEdit({ ...edit, place: p })} />
        <label className="field">{t('السبب (بيتسجل)')}<input className="input" maxLength={300} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></label>
        <div className="row gap-2"><button type="button" className="btn sm" disabled={busy} onClick={() => void saveEdit()}>{t('احفظ وأكّد')}</button>
          <button type="button" className="btn sm ghost" onClick={() => setEdit(null)}>{t('إلغاء')}</button></div>
      </div>}
      {reject && <div className="card grid gap-2" role="dialog" aria-label={t('رفض مكان {name}', { name: reject.row.name })}>
        <label className="field">{t('سبب الرفض (صاحب المحل هيشوفه)')}<input className="input" maxLength={300} value={reject.reason} onChange={(e) => setReject({ ...reject, reason: e.target.value })} /></label>
        <div className="row gap-2"><button type="button" className="btn sm" disabled={busy || reject.reason.trim().length < 3} onClick={() => void sendReject()}>{t('ارفض وابعت لصاحبه')}</button>
          <button type="button" className="btn sm ghost" onClick={() => setReject(null)}>{t('إلغاء')}</button></div>
      </div>}

      {!rows ? !msg && <Loading /> : shown.length === 0 ? <p className="muted">{t('مفيش محلات هنا.')}</p> : <div className="table-wrap" tabIndex={0}><table>
        <thead><tr>{canEdit && <th><span className="sr-only">{t('اختيار')}</span></th>}<th>{t('المحل')}</th><th>{t('الحالة')}</th><th>{t('المشكلة')}</th><th>{t('المحافظة / المدينة')}</th><th>{t('المصدر')}</th><th>{t('آخر تحديث')}</th><th>{t('آخر طلب')}</th><th><span className="sr-only">{t('إجراءات')}</span></th></tr></thead>
        <tbody>{shown.map((r) => <tr key={r.id} id={`loc-${r.id}`}>
          {canEdit && <td><input type="checkbox" aria-label={t('حدد {name}', { name: r.name })} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>}
          <td><button type="button" className="link-btn" onClick={() => detail(r.id)}>{r.name}</button>{r.branch && <span className="muted small"> · {t('فرع')}</span>}
            {r.area && <div className="muted small">{r.area}</div>}</td>
          <td><span className={`pill ${STATUS[r.status][1]}`}>{t(STATUS[r.status][0])}</span>{r.hidden && <div className="muted small">{t('مستخبي')}</div>}</td>
          <td className="small">{r.issue ? t(ISSUE[r.issue] ?? r.issue) : '—'}{r.note && !/^[a-z_]+$/.test(r.note) && <div className="muted">{r.note}</div>}</td>
          <td>{r.governorate ? `${r.governorate} / ${r.city ?? '—'}` : '—'}</td>
          <td className="small">{r.source === 'gps' ? `GPS${r.accuracy != null ? ` ± ${r.accuracy}m` : ''}` : r.source === 'map' ? t('على الخريطة') : r.source === 'admin' ? t('فريق احلقلي') : '—'}</td>
          <td className="num small">{day(r.updated_at)}</td>
          <td className="num small">{day(r.asked_at)}</td>
          <td className="row wrap gap-1">
            {r.lat != null && r.lng != null && <a className="btn sm ghost" target="_blank" rel="noopener noreferrer" href={directionsUrl(r.lat, r.lng) ?? '#'}>{t('الخريطة')}</a>}
            {canEdit && <>
              {r.status !== 'verified' && <button type="button" className="btn sm" disabled={busy} onClick={() => void confirm(r)}>{t('أكّد')}</button>}
              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setReject({ row: r, reason: '' })}>{t('ارفض')}</button>
              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setEdit({ row: r, reason: '', place: { ...EMPTY_PLACE, governorate: r.governorate_code,
                address: r.area ?? '', point: r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null, source: 'map' } })}>{t('عدّل')}</button>
              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void recheck(r)}>{t('افحص تاني')}</button>
              {!['ok', 'verified'].includes(r.status) && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void notify([r.id])}>{t('اطلب تحديث الموقع')}</button>}
            </>}
          </td>
        </tr>)}</tbody>
      </table></div>}

      <h3 className="h3 row"><Icon name="users" size={18} />{t('تكرار محتمل مع OpenStreetMap')}</h3>
      <p className="muted small">{t('محل من الخريطة قريب أوي (أقل من 150 متر) من محل مسجّل، أو بنفس الاسم في حدود كيلو. مش بيظهر للزباين لحد ما تقرر. مفيش دمج تلقائي.')}</p>
      {!matches ? <Loading /> : !matches.length ? <p className="muted small">{t('مفيش تكرار مستني.')}</p> : <div className="grid gap-1">{matches.map((m) => (
        <div key={m.id} className="between small">
          <span>«{m.listing.name}» <span className="muted">({m.listing.source_id})</span> ↔ <button type="button" className="link-btn" onClick={() => detail(m.shop.id)}>{m.shop.name}</button>
            <span className="muted num"> · {m.distance_m} {t('متر')}{m.same_name ? ` · ${t('نفس الاسم')}` : ''}</span></span>
          {canEdit && <span className="row gap-1">
            <button type="button" className="btn sm" disabled={busy} onClick={() => void decide(m, true)}>{t('نفس المحل')}</button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void decide(m, false)}>{t('محلين مختلفين')}</button></span>}
        </div>))}</div>}

      <h3 className="h3 row"><Icon name="clock" size={18} />{t('سجل تغييرات المواقع')}</h3>
      {!log ? <Loading /> : !log.length ? <p className="muted small">{t('لسه مفيش تغييرات.')}</p> : <div className="table-wrap" tabIndex={0}><table>
        <thead><tr><th>{t('الوقت')}</th><th>{t('المحل')}</th><th>{t('مين')}</th><th>{t('من')}</th><th>{t('لـ')}</th><th>{t('ملاحظة')}</th></tr></thead>
        <tbody>{log.map((l) => <tr key={l.id}><td className="num small">{new Date(l.at).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td>
          <td>{l.name}</td><td className="small">{l.actor ?? t({ create: 'التسجيل', owner: 'صاحب المحل', admin: 'فريق احلقلي', audit: 'الفحص', update: 'النظام' }[l.action] ?? l.action)}</td>
          <td className="small">{l.from ? t(STATUS[l.from]?.[0] ?? l.from) : '—'}</td><td className="small">{l.to ? t(STATUS[l.to]?.[0] ?? l.to) : '—'}</td>
          <td className="small">{l.note ? (ISSUE[l.note] ? t(ISSUE[l.note]) : l.note) : ''}</td></tr>)}</tbody>
      </table></div>}
    </section>
  );
}
