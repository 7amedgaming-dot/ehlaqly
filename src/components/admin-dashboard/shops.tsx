'use client';
import { useT } from '@/lib/prefs-context';
import { fmtCode } from '@/lib/i18n';
import Link from 'next/link';
import { Loading } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm, askText } from '@/components/Dialogs';
import AdminReviewShop from '@/components/AdminReviewShop';
import AdminShopSupport from '@/components/AdminShopSupport';
import { call, sb, type RpcName } from '@/lib/sb';
import { latinDigits } from '@/lib/format';
import { bookingWhatsApp } from '@/lib/phone';
import { downloadCsv, toCsv } from '@/components/barber/acc-lib';
import { useAdmin, n, day } from './shared';
import OutsidePayment from './outside-payment';

/* ============================================================ all shops */
type Shop = { id: string; shop_code?: number; name: string; slug: string; area: string; is_verified: boolean; admin_hidden?: boolean; admin_suspended?: boolean; everywhere: boolean; badge: boolean; is_open: boolean;
  state: string; plan: string | null; owner: string | null; phone: string | null; email?: string | null; created_at: string; deleted_at: string | null; rating_avg: number; rating_count: number; bookings_30d: number;
  used?: number; limit?: number | null; usage_pct?: number | null; featured_until?: string | null;
  deal_pct?: number | null; deal_months_left?: number;
  plan_key?: string | null; main_shop_id?: string | null; plan_limits?: Limits | null; overrides?: (Limits & { reason: string }) | null;
  featured_start_day?: string | null; featured_end_day?: string | null; featured_order?: number };

export const STATE: Record<string, string> = { trial: 'فترة مجانية', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };

export function AdminShops({ canFeature, canEdit, canSupport, canPlans = false, canMoney = false, canPurge = false, initialFilter = '', from = '', to = '' }: { canFeature: boolean; canEdit: boolean; canSupport: boolean; canPlans?: boolean; canMoney?: boolean; canPurge?: boolean; initialFilter?: string; from?: string; to?: string }) {
  const tr = useT();
  const ok = useAdmin();
  const [q, setQ] = useState('');
  const [hot, setHot] = useState(false);
  // filter, order and page the list on this screen (admin_shops already returns every match)
  const [show, setShow] = useState<'all' | 'live' | 'off' | 'suspended' | 'hidden' | 'deleted'>('all');
  const [kpiFilter, setKpiFilter] = useState(['live', 'trial', 'paying', 'new'].includes(initialFilter) ? initialFilter : '');
  const dateInCairo = (value: string) => new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });
  const [order, setOrder] = useState<'new' | 'bookings' | 'rating' | 'name'>('new');
  const [pageSize, setPageSize] = useState(30);
  const [list, setList] = useState<Shop[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [featuredShop, setFeaturedShop] = useState<string | null>(null);
  const [identityShop, setIdentityShop] = useState<string | null>(null);
  const [supportShop, setSupportShop] = useState<string | null>(null);
  const [planShop, setPlanShop] = useState<string | null>(null);
  const [moneyShop, setMoneyShop] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [purging, setPurging] = useState<string | null>(null);
  // A3.8: table view, bulk actions on the ticked shops, CSV export of what the filter shows.
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const shown = (list ?? []).filter((s) => (!kpiFilter || (!s.deleted_at && (
      kpiFilter === 'live' ? s.is_verified && ['trial', 'active', 'grace'].includes(s.state) :
      kpiFilter === 'trial' ? s.state === 'trial' :
      kpiFilter === 'paying' ? s.state === 'active' :
      (!from || dateInCairo(s.created_at) >= from) && (!to || dateInCairo(s.created_at) <= to))))
    && (!hot || ((s.usage_pct ?? 0) >= 70 && !s.deleted_at))
    && (show === 'all' ? true : show === 'deleted' ? !!s.deleted_at : !s.deleted_at && (
      show === 'live' ? s.is_verified : show === 'off' ? !s.is_verified : show === 'suspended' ? !!s.admin_suspended : !!s.admin_hidden)))
    .sort((a, b) => order === 'bookings' ? b.bookings_30d - a.bookings_30d : order === 'rating' ? Number(b.rating_avg) - Number(a.rating_avg)
      : order === 'name' ? a.name.localeCompare(b.name, 'ar') : b.created_at.localeCompare(a.created_at));
  const load = useCallback(() => call<Shop[]>('admin_shops', { p_q: q }).then(setList).catch((e) => setMsg((e as Error).message)), [q]);
  useEffect(() => { if (!ok) return; const t = setTimeout(load, 300); return () => clearTimeout(t); }, [ok, load]);
  if (!ok) return ok === null ? <Loading /> : null;
  const run = async (fn: RpcName, args: Record<string, unknown>) => { try { await call(fn, args); await load(); } catch (e) { setMsg((e as Error).message); } };
  const setControl = async (shop: Shop, action: 'suspend' | 'restore' | 'hide' | 'show') => {
    const needsReason = action === 'suspend' || action === 'restore';
    const reason = needsReason ? await askText(tr(action === 'suspend' ? 'سبب تعليق المحل' : 'سبب إعادة تفعيل المحل'), { required: true }) : null;
    if (needsReason && reason === null) return;
    if (action === 'hide' && !await askConfirm(tr('تخفي المحل من البحث وصفحته العامة؟'))) return;
    await run('admin_shop_set_control', { p_shop: shop.id, p_action: action, p_reason: reason });
  };
  const deactivate = async (shop: Shop) => {
    if (!await askConfirm(tr('المحل «{name}» هيختفي من البحث لحد ما تفعّله تاني.', { name: shop.name }), {
      title: tr('الغي تفعيل المحل'), ok: tr('الغي التفعيل'), cancel: tr('إلغاء'), danger: true })) return;
    await run('admin_set_verified', { p_shop: shop.id, p_verified: false });
  };
  // Deletes the shop for good with everything on it (owner's decision). One confirm sheet, nothing to type (Admin 2.0 §9).
  const purge = async (shop: Shop) => {
    if (purging) return;
    if (!await askConfirm(tr('هل أنت متأكد من حذف محل «{name}» نهائيًا؟', { name: shop.name }), {
      title: tr('حذف المحل نهائيًا'), note: tr('لا يمكن التراجع عن هذا الإجراء بعد التأكيد.'),
      ok: tr('تأكيد الحذف'), cancel: tr('إلغاء'), danger: true })) return;
    setMsg(null); setDone(null); setPurging(shop.id);
    try {
      const { data } = await sb().auth.getSession();
      if (!data.session) throw new Error(tr('سجّل دخول تاني الأول.'));
      const r = await fetch('/api/admin/purge-shop', {
        method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop: shop.id }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; bookings_cancelled?: number; photosLeft?: boolean };
      if (!r.ok) throw new Error(j.error || tr('مقدرناش نمسح المحل. جرّب تاني.'));
      setDone([tr('اتمسح «{name}» نهائي.', { name: shop.name }),
        j.bookings_cancelled ? tr('اتلغى {n} حجز واتبلغ أصحابها.', { n: n(j.bookings_cancelled) }) : '',
        j.photosLeft ? tr('صور المحل ما اتمسحتش من التخزين. بلّغ المطوّر يمسحها.') : ''].filter(Boolean).join(' '));
      await load();
    } catch (e) { setMsg((e as Error).message); }
    finally { setPurging(null); }
  };
  const pickable = shown.slice(0, pageSize).filter((s) => !s.deleted_at);
  const chosen = (list ?? []).filter((s) => picked.has(s.id) && !s.deleted_at);
  const toggle = (id: string) => setPicked((x) => { const y = new Set(x); if (y.has(id)) y.delete(id); else y.add(id); return y; });
  const allPicked = pickable.length > 0 && pickable.every((s) => picked.has(s.id));
  type Bulk = 'verify' | 'hide' | 'show' | 'badge_on' | 'badge_off' | 'suspend' | 'restore';
  const BULK: Record<Bulk, { label: string; danger: boolean; skip: (s: Shop) => boolean }> = {
    verify: { label: 'فعّل المحلات', danger: false, skip: (s) => s.is_verified },
    badge_on: { label: 'وثّق المحلات', danger: false, skip: (s) => s.badge },
    badge_off: { label: 'شيل التوثيق', danger: true, skip: (s) => !s.badge },
    show: { label: 'اظهر المحلات للزبائن', danger: false, skip: (s) => !s.admin_hidden },
    hide: { label: 'اخفي المحلات عن الزبائن', danger: true, skip: (s) => !!s.admin_hidden },
    restore: { label: 'رجّع المحلات', danger: false, skip: (s) => !s.admin_suspended },
    suspend: { label: 'علّق المحلات', danger: true, skip: (s) => !!s.admin_suspended },
  };
  const bulk = async (action: Bulk) => {
    if (bulkBusy) return;
    const meta = BULK[action];
    const targets = chosen.filter((s) => !meta.skip(s));
    if (!targets.length) { setMsg(tr('كل المحلات المختارة كده بالفعل.')); return; }
    const reason = action === 'suspend' || action === 'restore'
      ? await askText(tr(action === 'suspend' ? 'سبب تعليق المحل' : 'سبب إعادة تفعيل المحل'), { required: true }) : null;
    if ((action === 'suspend' || action === 'restore') && reason === null) return;
    // One confirm sheet for every bulk action (Admin 2.0 §9), with the count and the first names.
    const names = targets.slice(0, 3).map((s) => `«${s.name}»`).join('، ') + (targets.length > 3 ? ' …' : '');
    if (!await askConfirm(tr('{action} لـ {n} محل: {names}', { action: tr(meta.label), n: n(targets.length), names }), {
      title: tr('إجراء على أكتر من محل'), ok: tr(meta.label), cancel: tr('إلغاء'), danger: meta.danger })) return;
    setBulkBusy(true); setMsg(null); setDone(null);
    let okCount = 0; const failed: string[] = [];
    for (const s of targets) {
      try {
        if (action === 'verify') await call('admin_set_verified', { p_shop: s.id, p_verified: true });
        else if (action === 'badge_on' || action === 'badge_off') await call('admin_set_badge', { p_shop: s.id, p_on: action === 'badge_on' });
        else await call('admin_shop_set_control', { p_shop: s.id, p_action: action, p_reason: reason });
        okCount++;
      } catch (e) { failed.push(`${s.name}: ${(e as Error).message}`); }
    }
    setBulkBusy(false);
    setDone(tr('اتعمل على {n} محل.', { n: n(okCount) }));
    if (failed.length) setMsg(tr('ما اتعملش على {n}:', { n: n(failed.length) }) + ' ' + failed.join(' · '));
    setPicked(new Set());
    await load();
  };
  const exportCsv = () => {
    const cols = [
      { key: 'code', label: tr('الكود') }, { key: 'name', label: tr('اسم المحل') }, { key: 'area', label: tr('المنطقة') },
      { key: 'owner', label: tr('صاحب المحل') }, { key: 'phone', label: tr('الموبايل') }, { key: 'state', label: tr('الاشتراك') },
      { key: 'plan', label: tr('الباقة') }, { key: 'verified', label: tr('مفعّل') }, { key: 'bookings', label: tr('حجز آخر 30 يوم') },
      { key: 'rating', label: tr('التقييم') }, { key: 'usage', label: tr('الاستهلاك %') }, { key: 'created', label: tr('اتسجّل') },
    ];
    const rows = shown.map((s) => ({
      code: s.shop_code ?? '', name: s.name, area: s.area, owner: s.owner ?? '', phone: s.phone ?? '',
      state: s.deleted_at ? tr('اتمسح') : tr(STATE[s.state] ?? s.state), plan: s.plan ?? '', verified: tr(s.is_verified ? 'أيوه' : 'لأ'),
      bookings: s.bookings_30d, rating: Number(s.rating_avg).toFixed(1), usage: s.usage_pct ?? '', created: s.created_at.slice(0, 10),
    }));
    downloadCsv(`ehlaqly-shops-${new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' })}.csv`, toCsv(rows, cols, { literalText: true }));
  };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="store" size={22} />{tr('كل المحلات')}</h2>
      {kpiFilter && <div className="row wrap"><span className="pill">{tr(kpiFilter === 'live' ? 'محلات ظاهرة للزباين' : kpiFilter === 'trial' ? 'في الفترة المجانية' : kpiFilter === 'paying' ? 'محل دافع' : 'محل جديد')}{kpiFilter === 'new' && from && to ? ` · ${from} – ${to}` : ''}</span><button type="button" className="btn sm ghost" onClick={() => { setKpiFilter(''); setPageSize(30); }}>{tr('كل المحلات')}</button></div>}
      <input className="input" placeholder={tr('دوّر بالاسم أو المنطقة أو رقم صاحب المحل أو كوده')} aria-label={tr('دوّر بالاسم أو المنطقة أو رقم صاحب المحل أو كوده')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips"><button className={`chip${hot ? ' on' : ''}`} onClick={() => setHot(!hot)}><Icon name="alert" size={14} />{tr('استهلكوا 70% أو أكتر (')}{n((list ?? []).filter((s) => (s.usage_pct ?? 0) >= 70 && !s.deleted_at).length)})</button></div>
      {msg && <p className="err">{msg}</p>}
      {done && <p className="note ok" role="status"><span>{done}</span></p>}
      <div className="row wrap gap-2">
        <label className="row small">{tr('اعرض')}
          <select className="input sm" value={show} onChange={(e) => { setShow(e.target.value as typeof show); setPageSize(30); }}>
            <option value="all">{tr('كل المحلات')}</option><option value="live">{tr('المفعّلة')}</option><option value="off">{tr('مش مفعّلة')}</option>
            <option value="suspended">{tr('المعلّقة')}</option><option value="hidden">{tr('المخفية')}</option><option value="deleted">{tr('الممسوحة')}</option>
          </select></label>
        <label className="row small">{tr('رتّب')}
          <select className="input sm" value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
            <option value="new">{tr('الأحدث')}</option><option value="bookings">{tr('الأكتر حجوزات')}</option>
            <option value="rating">{tr('الأعلى تقييم')}</option><option value="name">{tr('بالاسم')}</option>
          </select></label>
        <div className="chips" role="group" aria-label={tr('شكل العرض')}>
          <button type="button" className={`chip${view === 'cards' ? ' on' : ''}`} aria-pressed={view === 'cards'} onClick={() => setView('cards')}>{tr('كروت')}</button>
          <button type="button" className={`chip${view === 'table' ? ' on' : ''}`} aria-pressed={view === 'table'} onClick={() => setView('table')}>{tr('جدول')}</button>
          <button type="button" className="chip" disabled={!shown.length} onClick={exportCsv}><Icon name="download" size={14} />{tr('صدّر CSV')}</button>
        </div>
      </div>
      {canEdit && chosen.length > 0 && (
        <div className="card grid gap-2 bulk-bar" role="region" aria-label={tr('إجراء على المحلات المختارة')}>
          <div className="between wrap"><b>{tr('{n} محل مختار', { n: n(chosen.length) })}</b>
            <button type="button" className="chip" onClick={() => setPicked(new Set())}>{tr('الغي الاختيار')}</button></div>
          <div className="chips">
            {(Object.keys(BULK) as Bulk[]).map((k) => <button key={k} type="button" disabled={bulkBusy} aria-busy={bulkBusy}
              className={`chip${BULK[k].danger ? ' danger' : ''}`} data-bulk={k} onClick={() => void bulk(k)}>{tr(BULK[k].label)}</button>)}
          </div>
        </div>
      )}
      {!list ? <Loading /> : !shown.length ? <span className="muted small">{tr('مفيش نتايج.')}</span> : <>
      <span className="small muted">{tr('{n} محل', { n: n(shown.length) })}</span>
      {view === 'table' ? (
        <div className="table-wrap admin-shops-table">
          <table>
            <thead><tr>
              {canEdit && <th><input type="checkbox" aria-label={tr('اختار كل المحلات اللي ظاهرة')} checked={allPicked}
                onChange={() => setPicked(allPicked ? new Set() : new Set(pickable.map((s) => s.id)))} /></th>}
              <th>{tr('الكود')}</th><th>{tr('اسم المحل')}</th><th>{tr('المنطقة')}</th><th>{tr('الاشتراك')}</th>
              <th>{tr('حجز آخر 30 يوم')}</th><th>{tr('التقييم')}</th><th>{tr('الاستهلاك %')}</th><th></th>
            </tr></thead>
            <tbody>
              {shown.slice(0, pageSize).map((s) => (
                <tr key={s.id} data-shop={s.id}>
                  {canEdit && <td>{!s.deleted_at && <input type="checkbox" aria-label={tr('اختار {name}', { name: s.name })} checked={picked.has(s.id)} onChange={() => toggle(s.id)} />}</td>}
                  <td className="num">{s.shop_code != null ? `#${fmtCode(s.shop_code)}` : '—'}</td>
                  <td><b>{tr(s.name)}</b>{!s.deleted_at && !s.is_verified && <span className="pill warn">{tr('مش مفعّل')}</span>}
                    {s.admin_suspended && <span className="pill busy">{tr('معلّق')}</span>}{s.admin_hidden && <span className="pill warn">{tr('مخفي')}</span>}</td>
                  <td>{s.area || '—'}</td>
                  <td>{s.deleted_at ? tr('اتمسح') : `${tr(STATE[s.state] ?? s.state)}${s.plan ? ` · ${s.plan}` : ''}`}</td>
                  <td className="num">{n(s.bookings_30d)}</td>
                  <td className="num">{Number(s.rating_avg).toFixed(1)} ({n(s.rating_count)})</td>
                  <td className="num">{s.usage_pct != null ? `${n(s.usage_pct)}%` : '—'}</td>
                  <td><button className="chip" type="button" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: s.id }))}>{tr('التفاصيل')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : shown.slice(0, pageSize).map((s) => (
        <div key={s.id} className="admin-shop">
          <div className="between wrap">
            <b className="row wrap">{canEdit && !s.deleted_at && <input type="checkbox" aria-label={tr('اختار {name}', { name: s.name })} checked={picked.has(s.id)} onChange={() => toggle(s.id)} />}<span>{tr(s.name)}</span>{s.shop_code != null && <span className="muted small">#{fmtCode(s.shop_code)}</span>}{s.badge && <span className="pill app" title={tr('فريق احلقلي اتأكد من المحل')}><Icon name="shield" size={13} />{tr('موثّق')}</span>}
              {!s.deleted_at && <span className={`pill ${s.is_verified ? 'ok' : 'warn'}`}>{tr(s.is_verified ? 'مفعّل' : 'مش مفعّل')}</span>}</b>
            {s.deleted_at ? <span className="pill busy">{tr('اتمسح')} {day(s.deleted_at)}</span>
              : <span className={`pill ${s.state === 'active' ? 'ok' : s.state === 'trial' ? 'app' : 'warn'}`}>{STATE[s.state] ?? s.state}{s.plan ? ` · ${s.plan}` : ''}</span>}
          </div>
          <span className="small muted">{s.area || '—'} · {s.owner ?? '—'} {s.phone && <a className="num underline" dir="ltr" href={`tel:${s.phone}`}>{s.phone}</a>}</span>
          <div className="chips" aria-label={tr('كلّم صاحب المحل')}>
            {!s.deleted_at && s.phone && <a className="chip" href={`tel:${s.phone}`}><Icon name="phone" size={14} />{tr('اتصل')}</a>}
            {!s.deleted_at && bookingWhatsApp(s.phone) && <a className="chip" href={bookingWhatsApp(s.phone)!} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={14} />{tr('واتساب')}</a>}
            {!s.deleted_at && s.email && <a className="chip" href={`mailto:${s.email}`} title={s.email}><Icon name="mail" size={14} />{tr('إيميل')}</a>}
            <button className="chip" type="button" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: s.id }))}>
              <Icon name="info" size={14} />{tr('التفاصيل')}</button>
          </div>
          <span className="small">★ {Number(s.rating_avg).toFixed(1)} ({n(s.rating_count)}) · {n(s.bookings_30d)} {tr('حجز آخر 30 يوم · من')} {day(s.created_at)}</span>
          {!s.deleted_at && s.used != null && (
            <span className="row small">{tr('الشهر ده:')} <b className="num">{n(s.used)}</b>{s.limit ? <> {tr('من')} <span className="num">{n(s.limit)}</span></> : tr(' · من غير حد')}
              {s.usage_pct != null && <span className={`pill ${s.usage_pct >= 100 ? 'busy' : s.usage_pct >= 70 ? 'warn' : 'ok'}`}>{n(s.usage_pct)}%</span>}</span>
          )}
          {/* Everyday actions stay on the card (contact, above); the rest sit in one «⋯» menu, the risky ones in red (Admin 2.0 §7). */}
          {(!s.deleted_at || canPurge) && <details className="more-menu">
            <summary className="chip"><Icon name="more" size={14} />{tr('إجراءات')}</summary>
            <div className="more-panel">
              {!s.deleted_at && <div className="chips">
                {canEdit && !s.is_verified && <button className="chip on" type="button" onClick={() => run('admin_set_verified', { p_shop: s.id, p_verified: true })}>
                  <Icon name="check" size={14} />{tr('فعّل المحل')}</button>}
                {canEdit && <button className={`chip${s.badge ? ' on' : ''}`} type="button" onClick={() => run('admin_set_badge', { p_shop: s.id, p_on: !s.badge })}>
                  <Icon name="shield" size={14} />{tr(s.badge ? 'شيل التوثيق' : 'وثّق المحل')}</button>}
                {canEdit && <button className="chip" type="button" aria-expanded={identityShop === s.id}
                  onClick={() => setIdentityShop(identityShop === s.id ? null : s.id)}>{tr('عدّل بيانات المحل')}</button>}
                {canFeature && <button className={`chip${s.featured_until ? ' on' : ''}`} type="button" aria-expanded={featuredShop === s.id}
                  onClick={() => setFeaturedShop(featuredShop === s.id ? null : s.id)}>
                  <Icon name="star" size={14} />{tr(s.featured_until ? 'عدّل تمييز المحل' : 'جدول تمييز المحل')}</button>}
                {canEdit && <button className={`chip${s.everywhere ? ' on' : ''}`} type="button" onClick={() => run('admin_set_everywhere', { p_shop: s.id, p_on: !s.everywhere })}>{s.everywhere ? tr('ظاهر في كل مصر (تجربة)') : tr('اظهره في كل مصر (تجربة)')}</button>}
                {canPlans && <button className={`chip${s.overrides ? ' on' : ''}`} type="button" aria-expanded={planShop === s.id}
                  onClick={() => setPlanShop(planShop === s.id ? null : s.id)}><Icon name="wallet" size={14} />{tr('الباقة والحدود')}</button>}
                {canMoney && !s.main_shop_id && <button className={`chip${s.deal_pct ? ' on' : ''}`} type="button" aria-expanded={moneyShop === s.id}
                  onClick={() => setMoneyShop(moneyShop === s.id ? null : s.id)}><Icon name="gift" size={14} />{tr('دفعة وأيام مجانية وخصم')}</button>}
                {canSupport && <button className="chip" type="button" aria-expanded={supportShop === s.id}
                  onClick={() => setSupportShop(supportShop === s.id ? null : s.id)}>{tr('جلسة دعم للمحل')}</button>}
                {s.is_verified && !s.admin_hidden && !s.admin_suspended && <Link className="chip" href={`/s/${s.slug}`} target="_blank"><Icon name="external" size={14} />{tr('صفحته')}</Link>}
              </div>}
              <div className="chips danger-group" aria-label={tr('إجراءات خطيرة')}>
                {!s.deleted_at && canEdit && s.is_verified && <button className="chip danger" type="button" onClick={() => void deactivate(s)}>
                  <Icon name="x" size={14} />{tr('الغي تفعيل المحل')}</button>}
                {!s.deleted_at && canEdit && <button className={`chip${s.admin_hidden ? '' : ' danger'}`} type="button" onClick={() => void setControl(s, s.admin_hidden ? 'show' : 'hide')}>
                  {tr(s.admin_hidden ? 'اظهر المحل للزبائن' : 'اخفي المحل عن الزبائن')}</button>}
                {!s.deleted_at && canEdit && <button className={`chip${s.admin_suspended ? '' : ' danger'}`} type="button" onClick={() => void setControl(s, s.admin_suspended ? 'restore' : 'suspend')}>
                  {tr(s.admin_suspended ? 'رجّع المحل' : 'علّق المحل')}</button>}
                {!s.deleted_at && canEdit && s.is_verified && <AdminReviewShop shop={s.id} onDone={() => void load()} onError={setMsg} />}
                {canPurge && <button className="chip danger" type="button" disabled={!!purging} aria-busy={purging === s.id} onClick={() => void purge(s)}>
                  <Icon name="trash" size={14} />{tr('امسح المحل نهائي')}</button>}
              </div>
            </div>
          </details>}
          {s.admin_suspended && <span className="pill busy">{tr('المحل معلّق')}</span>}
          {s.admin_hidden && <span className="pill warn">{tr('المحل مخفي عن الزبائن')}</span>}
          {canEdit && !s.deleted_at && identityShop === s.id && <ShopIdentityForm shop={s} onDone={() => { setIdentityShop(null); void load(); }} />}
          {canFeature && !s.deleted_at && featuredShop === s.id && <FeaturedSchedule shop={s} onSave={() => { setFeaturedShop(null); void load(); }} />}
          {canSupport && !s.deleted_at && supportShop === s.id && <AdminShopSupport shopId={s.id} />}
          {canPlans && !s.deleted_at && planShop === s.id && <ShopPlanForm shop={s} onDone={() => void load()} />}
          {canMoney && !s.deleted_at && !s.main_shop_id && moneyShop === s.id && <ShopMoneyForm key={`${s.deal_pct}-${s.deal_months_left}`} shop={s} onDone={(m) => { setDone(m); void load(); }} />}
        </div>
      ))}
      {shown.length > pageSize && <button type="button" className="btn ghost" onClick={() => setPageSize(pageSize + 30)}>{tr('اعرض {n} كمان', { n: n(Math.min(30, shown.length - pageSize)) })}</button>}
      </>}
      <span className="muted small">{tr('المحل المميّز بيظهر بعلامة في التواريخ المحددة. الزبون يقدر يختار ترتيب المحلّات المميّزة من البحث.')}</span>
    </section>
  );
}

type Limits = { max_staff: number | null; max_chairs: number | null; monthly_tickets: number | null };

type PlanChange = { kind: 'plan' | 'limits' | 'free_days' | 'deal' | 'refund_stop'; days?: number | null; pct?: number | null; months?: number | null; from_plan: string | null; to_plan: string | null; reason: string; by: string; at: string } & Limits;

/** One shop's plan and its own limits (R25.3). Each change needs a reason and is logged; an empty limit follows the plan. */
function ShopPlanForm({ shop, onDone }: { shop: Shop; onDone: () => void }) {
  const t = useT();
  const o = shop.overrides;
  const [plans, setPlans] = useState<{ key: string; name: string }[]>([]);
  const [log, setLog] = useState<PlanChange[] | null>(null);
  const [plan, setPlan] = useState(shop.plan_key ?? '');
  const [staff, setStaff] = useState(o?.max_staff?.toString() ?? '');
  const [chairs, setChairs] = useState(o?.max_chairs?.toString() ?? '');
  const [tickets, setTickets] = useState(o?.monthly_tickets?.toString() ?? '');
  const [planWhy, setPlanWhy] = useState('');
  const [limitsWhy, setLimitsWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loadLog = useCallback(() => call<PlanChange[]>('admin_shop_plan_changes', { p_shop: shop.id }).then(setLog).catch(() => setLog([])), [shop.id]);
  useEffect(() => {
    // Every shop is on V2: offer its plans (Plus, Startup included), not the old plans rows.
    void call<{ offers?: { key: string; name: string; sort?: number }[] }>('admin_v2_offers')
      .then((v) => v?.offers?.length ? setPlans([...v.offers].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) : Promise.reject())
      .catch(() => call<{ key: string; name: string }[]>('admin_plans').then(setPlans).catch(() => setPlans([])));
    void loadLog();
  }, [loadLog]);
  const num = (v: string) => (v.trim() === '' ? null : Number(latinDigits(v)));
  const save = (fn: RpcName, args: Record<string, unknown>) => {
    setError('');
    setBusy(true);
    void call(fn, args).then(() => { onDone(); void loadLog(); }).catch((e: Error) => setError(e.message)).finally(() => setBusy(false));
  };
  const hint = (v: number | null | undefined) => (v == null ? t('من غير حد') : n(v));
  const own = (v: number | null) => (v == null ? t('حسب الباقة') : n(v));
  const pl = shop.plan_limits;
  return <div className="grid gap-3">
    {shop.main_shop_id ? <p className="small muted">{t('الفرع بيمشي على باقة المحل الرئيسي. غيّر باقة المحل الرئيسي.')}</p>
      : <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); save('admin_shop_set_plan', { p_shop: shop.id, p_plan: plan, p_reason: planWhy }); }}>
        <label className="field">{t('باقة المحل')}
          <select className="input" value={plan} onChange={(e) => setPlan(e.target.value)}>
            {!shop.plan_key && <option value="">—</option>}
            {plans.map((p) => <option key={p.key} value={p.key}>{t(p.name)}</option>)}
          </select>
        </label>
        <label className="field">{t('السبب')}<input className="input" value={planWhy} required minLength={3} maxLength={180} onChange={(e) => setPlanWhy(e.target.value)} /></label>
        <span className="small muted">{t('بيتغير للفترة الحالية من غير فاتورة. التجديد الجاي بيتحسب على الباقة الجديدة.')}</span>
        <button className="btn sm" disabled={busy || !plan || plan === shop.plan_key}>{t('غيّر الباقة')}</button>
      </form>}
    <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      save('admin_shop_set_limits', { p_shop: shop.id, p_max_staff: num(staff), p_max_chairs: num(chairs), p_monthly_tickets: num(tickets), p_reason: limitsWhy });
    }}>
      <b className="small">{t('حدود خاصة بالمحل ده (فاضي = حسب الباقة)')}</b>
      <div className="two-inputs">
        <label className="field">{t('العمال')}<input className="input" inputMode="numeric" value={staff} placeholder={hint(pl?.max_staff)} onChange={(e) => setStaff(e.target.value)} /></label>
        <label className="field">{t('الكراسي')}<input className="input" inputMode="numeric" value={chairs} placeholder={hint(pl?.max_chairs)} onChange={(e) => setChairs(e.target.value)} /></label>
      </div>
      <label className="field">{t('العملاء من احلقلي في الشهر')}<input className="input" inputMode="numeric" value={tickets} placeholder={hint(pl?.monthly_tickets)} onChange={(e) => setTickets(e.target.value)} /></label>
      <label className="field">{t('السبب')}<input className="input" value={limitsWhy} required minLength={3} maxLength={180} onChange={(e) => setLimitsWhy(e.target.value)} /></label>
      <button className="btn sm" disabled={busy}>{t('احفظ الحدود')}</button>
    </form>
    {error && <p className="err" role="alert">{t(error)}</p>}
    {log && log.length > 0 && <div className="grid gap-1">
      <b className="small">{t('آخر التغييرات')}</b>
      {log.map((c, i) => <span key={i} className="small muted">
        {day(c.at)} · {c.by} · {c.kind === 'plan' ? `${c.from_plan ?? '—'} ← ${c.to_plan ?? '—'}`
          : c.kind === 'free_days' ? t('{n} يوم مجاني', { n: n(c.days ?? 0) })
          : c.kind === 'deal' ? (c.pct ? t('خصم {pct}٪ على {n} دفعة شهرية', { pct: n(c.pct), n: n(c.months ?? 0) }) : t('الخصم اتلغى'))
          : c.kind === 'refund_stop' ? t('الاشتراك وقف مع الاسترداد')
          : `${t('العمال')} ${own(c.max_staff)} · ${t('الكراسي')} ${own(c.max_chairs)} · ${t('العملاء من احلقلي في الشهر')} ${own(c.monthly_tickets)}`} · {c.reason}
      </span>)}
    </div>}
  </div>;
}

/** Owner money rules (A3.7): free days (over 30 by a super admin only) and this shop's own % on its next monthly payments. */
function ShopMoneyForm({ shop, onDone }: { shop: Shop; onDone: (message: string) => void }) {
  const t = useT();
  const [days, setDays] = useState('');
  const [daysWhy, setDaysWhy] = useState('');
  const [pct, setPct] = useState('');
  const [months, setMonths] = useState('');
  const [dealWhy, setDealWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const num = (v: string) => Number(latinDigits(v)) || 0;
  const save = async (question: string, title: string, fn: RpcName, args: Record<string, unknown>, message: string) => {
    if (!await askConfirm(question, { title, ok: title, cancel: t('إلغاء'), danger: false })) return;
    setBusy(true); setError('');
    try { await call(fn, { p_shop: shop.id, ...args }); setDays(''); setDaysWhy(''); onDone(message); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return <div className="grid gap-3">
    <OutsidePayment shop={shop} onDone={onDone} />
    <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      void save(t('تدي «{shop}» {n} يوم ببلاش؟', { shop: shop.name, n: n(num(days)) }), t('ضيف الأيام'), 'admin_shop_free_days',
        { p_days: num(days), p_reason: daysWhy }, t('الأيام المجانية اتضافت.'));
    }}>
      <label className="field">{t('أيام مجانية')}<input className="input num" inputMode="numeric" value={days} required onChange={(e) => setDays(e.target.value)} /></label>
      <label className="field">{t('السبب')}<input className="input" value={daysWhy} required minLength={3} maxLength={180} onChange={(e) => setDaysWhy(e.target.value)} /></label>
      <span className="small muted">{t('بتتضاف بعد نهاية الاشتراك الحالي، من غير فاتورة ولا إيراد. أكتر من 30 يوم للسوبر أدمن بس.')}</span>
      <button className="btn sm" disabled={busy || !num(days)}>{t('ضيف الأيام')}</button>
    </form>
    <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      void save(t('تعمل لـ«{shop}» خصم {pct}٪ على {n} دفعة شهرية؟', { shop: shop.name, pct: n(num(pct)), n: n(num(months)) }), t('احفظ الخصم'), 'admin_shop_set_deal',
        { p_pct: num(pct), p_months: num(months), p_reason: dealWhy }, t('الخصم اتحفظ.'));
    }}>
      <b className="small">{shop.deal_pct ? t('خصم المحل دلوقتي: {pct}٪، فاضل {n} دفعة شهرية', { pct: n(shop.deal_pct), n: n(shop.deal_months_left ?? 0) }) : t('خصم خاص للمحل')}</b>
      <div className="two-inputs">
        <label className="field">{t('الخصم ٪')}<input className="input num" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} /></label>
        <label className="field">{t('كام دفعة شهرية')}<input className="input num" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} /></label>
      </div>
      <label className="field">{t('السبب')}<input className="input" value={dealWhy} required minLength={3} maxLength={180} onChange={(e) => setDealWhy(e.target.value)} /></label>
      <span className="small muted">{t('على الدفع الشهري بس، ومش بيتجمع مع كوبون أو عرض: الأكبر هو اللي بيتحسب.')}</span>
      <button className="btn sm" disabled={busy || !num(pct) || !num(months)}>{t('احفظ الخصم')}</button>
      {!!shop.deal_pct && <button type="button" className="btn sm ghost danger" disabled={busy || dealWhy.trim().length < 3} onClick={() => void save(
        t('تلغي خصم «{shop}»؟ الفواتير اللي اتعملت مش هتتغير.', { shop: shop.name }), t('الغي الخصم'), 'admin_shop_set_deal',
        { p_pct: null, p_months: null, p_reason: dealWhy }, t('الخصم اتلغى'))}>{t('الغي الخصم')}</button>}
    </form>
    {error && <p className="err" role="alert">{t(error)}</p>}
  </div>;
}

function ShopIdentityForm({ shop, onDone }: { shop: Shop; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState(shop.name);
  const [area, setArea] = useState(shop.area);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="grid gap-2" onSubmit={(e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    void call('admin_shop_edit_identity', { p_shop: shop.id, p_name: name, p_area: area })
      .then(onDone).catch((error: Error) => setError(error.message)).finally(() => setBusy(false));
  }}>
    <div className="two-inputs">
      <label className="field">{t('اسم المحل')}<input className="input" value={name} required minLength={2} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field">{t('المنطقة')}<input className="input" value={area} maxLength={160} onChange={(e) => setArea(e.target.value)} /></label>
    </div>
    {error && <p className="err" role="alert">{t(error)}</p>}
    <button className="btn sm" disabled={busy || (name === shop.name && area === shop.area)}>{t('احفظ')}</button>
  </form>;
}

function FeaturedSchedule({ shop, onSave }: { shop: Shop; onSave: () => void }) {
  const t = useT();
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });
  const [start, setStart] = useState(shop.featured_start_day ?? today);
  const [end, setEnd] = useState(shop.featured_end_day ?? '');
  const [order, setOrder] = useState(String(shop.featured_order ?? 100));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (clear = false) => {
    setBusy(true); setError(null);
    try {
      await call('admin_schedule_featured', {
        p_shop: shop.id, p_start: clear ? null : start, p_end: clear ? null : end, p_order: clear ? null : Number(order),
      });
      onSave();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void save(); }}>
    <div className="row flex-wrap">
      <label className="field">{t('بداية التمييز')}<input className="input" type="date" value={start} onChange={e => setStart(e.target.value)} required /></label>
      <label className="field">{t('نهاية التمييز')}<input className="input" type="date" min={start || today} value={end} onChange={e => setEnd(e.target.value)} required /></label>
      <label className="field">{t('الترتيب، الأصغر يظهر الأول')}<input className="input" type="number" min="1" max="999" step="1" value={order} onChange={e => setOrder(e.target.value)} required /></label>
    </div>
    {error && <p className="err" role="alert">{error}</p>}
    <div className="row flex-wrap">
      <button type="submit" className="btn sm" disabled={busy}>{t('احفظ')}</button>
      {shop.featured_until && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void save(true)}>{t('الغي التمييز')}</button>}
    </div>
  </form>;
}
