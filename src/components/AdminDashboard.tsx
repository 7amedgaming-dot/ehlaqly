'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import Link from 'next/link';
import AdminAccountDetail from '@/components/AdminAccountDetail';
import { Loading, softFail } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm, askText } from '@/components/Dialogs';
import AdminTransferReceipt from '@/components/AdminTransferReceipt';
import AdminReviewShop from '@/components/AdminReviewShop';
import AdminShopSupport from '@/components/AdminShopSupport';
import { call, sb, sbAvailable, whoami } from '@/lib/sb';
import { flushPush } from '@/lib/push';
import { latinDigits } from '@/lib/format';
import { bookingWhatsApp } from '@/lib/phone';

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });

/** Renders children only for the real admin account. */
function useAdmin() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { if (!sbAvailable) { setOk(false); return; } void whoami().then((me) => setOk(!!me?.is_admin)).catch(() => setOk(false)); }, []);
  return ok;
}

/* ============================================================ all shops */
type Shop = { id: string; name: string; slug: string; area: string; is_verified: boolean; admin_hidden?: boolean; admin_suspended?: boolean; everywhere: boolean; badge: boolean; is_open: boolean;
  state: string; plan: string | null; owner: string | null; phone: string | null; email?: string | null; created_at: string; deleted_at: string | null; rating_avg: number; rating_count: number; bookings_30d: number;
  used?: number; limit?: number | null; usage_pct?: number | null; featured_until?: string | null;
  plan_key?: string | null; main_shop_id?: string | null; plan_limits?: Limits | null; overrides?: (Limits & { reason: string }) | null;
  featured_start_day?: string | null; featured_end_day?: string | null; featured_order?: number };
export const STATE: Record<string, string> = { trial: 'شهر مجاني', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };
export function AdminShops({ canFeature, canEdit, canSupport, canPlans = false, canPurge = false }: { canFeature: boolean; canEdit: boolean; canSupport: boolean; canPlans?: boolean; canPurge?: boolean }) {
  const tr = useT();
  const ok = useAdmin();
  const [q, setQ] = useState('');
  const [hot, setHot] = useState(false);
  // filter, order and page the list on this screen (admin_shops already returns every match)
  const [show, setShow] = useState<'all' | 'live' | 'off' | 'suspended' | 'hidden' | 'deleted'>('all');
  const [order, setOrder] = useState<'new' | 'bookings' | 'rating' | 'name'>('new');
  const [pageSize, setPageSize] = useState(30);
  const [list, setList] = useState<Shop[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [featuredShop, setFeaturedShop] = useState<string | null>(null);
  const [identityShop, setIdentityShop] = useState<string | null>(null);
  const [supportShop, setSupportShop] = useState<string | null>(null);
  const [planShop, setPlanShop] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [purging, setPurging] = useState<string | null>(null);
  const shown = (list ?? []).filter((s) => (!hot || ((s.usage_pct ?? 0) >= 70 && !s.deleted_at))
    && (show === 'all' ? true : show === 'deleted' ? !!s.deleted_at : !s.deleted_at && (
      show === 'live' ? s.is_verified : show === 'off' ? !s.is_verified : show === 'suspended' ? !!s.admin_suspended : !!s.admin_hidden)))
    .sort((a, b) => order === 'bookings' ? b.bookings_30d - a.bookings_30d : order === 'rating' ? Number(b.rating_avg) - Number(a.rating_avg)
      : order === 'name' ? a.name.localeCompare(b.name, 'ar') : b.created_at.localeCompare(a.created_at));
  const load = useCallback(() => call<Shop[]>('admin_shops', { p_q: q }).then(setList).catch((e) => setMsg((e as Error).message)), [q]);
  useEffect(() => { if (!ok) return; const t = setTimeout(load, 300); return () => clearTimeout(t); }, [ok, load]);
  if (!ok) return ok === null ? <Loading /> : null;
  const run = async (fn: string, args: Record<string, unknown>) => { try { await call(fn, args); await load(); } catch (e) { setMsg((e as Error).message); } };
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
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="store" size={22} />{tr('كل المحلات')}</h2>
      <input className="input" placeholder={tr('دوّر بالاسم أو المنطقة أو رقم صاحب المحل')} aria-label={tr('دوّر بالاسم أو المنطقة أو رقم صاحب المحل')} value={q} onChange={(e) => setQ(e.target.value)} />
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
      </div>
      {!list ? <Loading /> : !shown.length ? <span className="muted small">{tr('مفيش نتايج.')}</span> : <>
      <span className="small muted">{tr('{n} محل', { n: n(shown.length) })}</span>
      {shown.slice(0, pageSize).map((s) => (
        <div key={s.id} className="admin-shop">
          <div className="between">
            <b className="row"><span>{tr(s.name)}</span>{s.badge && <span className="pill app" title={tr('فريق احلقلي اتأكد من المحل')}><Icon name="shield" size={13} />{tr('موثّق')}</span>}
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
        </div>
      ))}
      {shown.length > pageSize && <button type="button" className="btn ghost" onClick={() => setPageSize(pageSize + 30)}>{tr('اعرض {n} كمان', { n: n(Math.min(30, shown.length - pageSize)) })}</button>}
      </>}
      <span className="muted small">{tr('المحل المميّز بيظهر بعلامة في التواريخ المحددة. الزبون يقدر يختار ترتيب المحلّات المميّزة من البحث.')}</span>
    </section>
  );
}

type Limits = { max_staff: number | null; max_chairs: number | null; monthly_tickets: number | null };
type PlanChange = { kind: 'plan' | 'limits'; from_plan: string | null; to_plan: string | null; reason: string; by: string; at: string } & Limits;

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
    void call<{ key: string; name: string }[]>('admin_plans').then(setPlans).catch(() => setPlans([]));
    void loadLog();
  }, [loadLog]);
  const num = (v: string) => (v.trim() === '' ? null : Number(latinDigits(v)));
  const save = (fn: string, args: Record<string, unknown>) => {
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
          : `${t('العمال')} ${own(c.max_staff)} · ${t('الكراسي')} ${own(c.max_chairs)} · ${t('العملاء من احلقلي في الشهر')} ${own(c.monthly_tickets)}`} · {c.reason}
      </span>)}
    </div>}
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

/* ============================================================ deleting a barber's or shop owner's account */
type OwnedShop = { id: string; name: string; is_verified: boolean; live_bookings: number; team: number; pending_invoices: number; paid_invoices: number; receipts: number };
type DeletionRequest = { id: string; name: string; phone: string | null; requested_at: string; delete_after?: string; reason?: string | null };
type Account = { id: string; name: string; phone: string | null; role: string; created_at: string; owns: OwnedShop[]; works_at: string[] };
type Deleted = { already: boolean; bookings_cancelled?: number; invoices_voided?: number; team_unlinked?: number; chairs_unlinked?: number; photosLeft?: boolean };

/**
 * Barbers and shop owners can't delete their own account; they ask, and the team deletes it here. The database
 * closes their shops (bookings cancelled and customers told, unpaid plan invoice voided, records kept) and the
 * server disables the login (/api/admin/delete-account).
 */
export function AdminAccounts({ canSuspend = false }: { canSuspend?: boolean }) {
  const tr = useT();
  const ok = useAdmin();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Account[] | null>(null);
  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const loadRequests = useCallback(() => call<DeletionRequest[]>('admin_deletion_requests').then(setRequests)
    .catch((e) => setMsg({ ok: false, text: (e as Error).message })), []);
  const [ask, setAsk] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    if (q.trim().length < 2) { setList(null); return Promise.resolve(); }
    return call<Account[]>('admin_accounts', { p_q: q }).then(setList).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [q]);
  useEffect(() => { if (!ok) return; const t = setTimeout(load, 300); return () => clearTimeout(t); }, [ok, load]);
  useEffect(() => { if (ok) void loadRequests(); }, [ok, loadRequests]);
  if (!ok) return ok === null ? <Loading /> : null;

  const erase = async (a: Account) => {
    setBusy(true); setMsg(null);
    try {
      const { data } = await sb().auth.getSession();
      if (!data.session) throw new Error('سجّل دخول تاني الأول.');
      const r = await fetch('/api/admin/delete-account', {
        method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: a.id }),
      });
      const j = (await r.json().catch(() => ({}))) as Deleted & { error?: string };
      if (!r.ok) throw new Error(j.error || 'مقدرناش نمسح الحساب. جرّب تاني.');
      const parts = j.already ? ['الحساب كان اتمسح قبل كده، والدخول اتقفل.'] : [
        `اتمسح حساب ${a.name}.`,
        j.bookings_cancelled ? `اتلغى ${n(j.bookings_cancelled)} حجز واتبلغ أصحابها.` : '',
        j.invoices_voided ? `اتلغت ${n(j.invoices_voided)} فاتورة اشتراك ما اتدفعتش.` : '',
        j.team_unlinked ? `اتفصل ${n(j.team_unlinked)} حلاق عن المحل واتبلغوا.` : '',
        j.chairs_unlinked ? `اتفصل عن ${n(j.chairs_unlinked)} كرسي في محلات تانية، وأصحابها اتبلغوا.` : '',
        j.photosLeft ? 'صور المحل ما اتمسحتش من التخزين (المحل مخفي، فمحدش هيشوفها). بلّغ المطوّر يمسحها.' : '',
      ];
      setMsg({ ok: true, text: parts.filter(Boolean).join(' ') });
      setAsk(null);
      await Promise.all([load(), loadRequests()]);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="users" size={22} />{tr('مسح حساب حلاق أو صاحب محل')}</h2>
      {requests.length > 0 && <section className="grid gap-2" aria-label={tr('طلبات مسح الحساب')}>
        <b>{tr('طلبات مسح الحساب')}</b>
        {requests.map((request) => <div className="between" key={request.id}>
          <span>{request.name || request.phone || tr('حلاق')} · {day(request.requested_at)}{request.delete_after ? ` · ${tr('بيتمسح لوحده يوم {date}', { date: day(request.delete_after) })}` : ''}{request.reason ? ` · ${request.reason}` : ''}</span>
          <button type="button" className="btn sm ghost" onClick={() => setQ(request.id)}>{tr('افتح الحساب')}</button>
        </div>)}
      </section>}
      <input className="input" placeholder={tr('اسم الحلاق أو رقمه')} aria-label={tr('اسم الحلاق أو رقمه')} value={q} onChange={(e) => setQ(e.target.value)} />
      {msg && <p className={`note ${msg.ok ? 'ok' : 'warn'}`} role="status"><span>{tr(msg.text)}</span></p>}
      {detail && <AdminAccountDetail id={detail} canSuspend={canSuspend} onClose={() => setDetail(null)} />}
      {list === null ? null : !list.length ? <span className="muted small">{tr('مفيش حلاق بالاسم أو الرقم ده.')}</span> : list.map((a) => (
        <div key={a.id} className="admin-shop">
          <div className="between">
            <b>{a.name || '—'}</b>
            <span className={`pill ${a.owns.length ? 'app' : 'off'}`}>{a.owns.length ? tr('صاحب محل') : tr('حلاق')}</span>
          </div>
          <span className="small muted">
            {a.phone ? <a className="num underline" dir="ltr" href={`tel:${a.phone}`}>{a.phone}</a> : tr('من غير رقم')} {tr('· من')} {day(a.created_at)}
          </span>
          {a.owns.map((s) => (
            <span key={s.id} className="small row"><Icon name="store" size={14} />
              {tr(s.name)}{s.is_verified ? '' : tr(' (مش مفعّل)')} · {n(s.live_bookings)} {tr('حجز شغال ·')} {n(s.team)} {tr('حلاق معاه ·')} {n(s.pending_invoices)} {tr('فاتورة اشتراك مستنية ·')} {n(s.receipts)} {tr('فاتورة كاشير')}
            </span>
          ))}
          {a.works_at.length > 0 && <span className="small row"><Icon name="chair" size={14} />{tr('بيشتغل في:')} {a.works_at.join('، ')}</span>}
          <button type="button" className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setDetail(a.id)}>{tr('التفاصيل')}</button>
          {ask === a.id ? (
            <div className="note busy" style={{ display: 'grid', gap: 10 }}>
              <span>{tr('متأكد إنك عايز تمسح حساب')} <b>{tr(a.name)}</b>{tr('؟ مينفعش يرجع.')}</span>
              <ul className="small" style={{ margin: 0, paddingInlineStart: 18, display: 'grid', gap: 4 }}>
                {a.owns.length > 0 && <>
                  <li>{a.owns.length > 1 ? tr('المحلات ({v0})', { v0: n(a.owns.length) }) : tr('المحل')} {tr('هيتقفل ويختفي من احلقلي للأبد.')}</li>
                  <li>{tr('الحجوزات الشغالة هتتلغي، وكل زبون هيوصله إشعار.')}</li>
                  <li>{tr('فاتورة الاشتراك اللي ما اتدفعتش هتتلغي. المدفوع وفواتير الكاشير بيفضلوا في السجل.')}</li>
                  <li>{tr('الحلاقين اللي معاه هيتفصلوا عن المحل (حساباتهم بتفضل) ويتبلغوا.')}</li>
                </>}
                {a.works_at.length > 0 && <li>{tr('هيتفصل عن كرسيه في المحلات التانية، وأصحابها هيتبلغوا.')}</li>}
                <li>{tr('اسمه ورقمه وبياناته بتتمسح، والدخول بيتقفل. الرقم يقدر يعمل حساب جديد بعد كده.')}</li>
              </ul>
              <div className="actions two">
                <button className="btn danger" disabled={busy} onClick={() => erase(a)}>{busy ? tr('بنمسح...') : tr('أيوه، امسح الحساب')}</button>
                <button className="btn ghost" disabled={busy} onClick={() => setAsk(null)}>{tr('لا، رجوع')}</button>
              </div>
            </div>
          ) : (
            <div className="chips">
              <button className="btn sm ghost danger" onClick={() => { setAsk(a.id); setMsg(null); }}><Icon name="trash" size={14} />{tr('امسح الحساب')}</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

/* ============================================================ reviews */
type Rev = { ticket_id: string; shop: string; shop_id: string; stars: number; comment: string; reply: string | null; hidden: boolean;
  hidden_reason?: string | null; at: string; edited_at?: string | null; name: string; reports: number; verified: boolean };
type RevPage = { summary: { n: number; avg: number | null; hidden: number; reported: number; by_stars: Record<string, number> }; items: Rev[] };
/** Admin 2.0 §17: every review, searched and filtered; hide or show again with a reason (kept in the audit log). No delete. */
export function AdminReviews() {
  const t = useT();
  const ok = useAdmin();
  const [f, setF] = useState({ q: '', stars: '', state: '' });
  const [page, setPage] = useState<RevPage | null>(null);
  const [more, setMore] = useState(false);
  const [hiding, setHiding] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [trail, setTrail] = useState<{ id: string; rows: { at: string; by: string; hidden: boolean; reason: string | null }[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const args = useCallback((before: string | null) => ({ p_q: f.q.trim() || null, p_stars: f.stars ? Number(f.stars) : null,
    p_state: f.state || null, p_before: before, p_limit: 50 }), [f]);
  const load = useCallback(() => call<RevPage>('admin_reviews_search', args(null))
    .then((p) => { setPage(p); setMore((p.items?.length ?? 0) === 50); }).catch((e) => setMsg((e as Error).message)), [args]);
  useEffect(() => { if (!ok) return; const h = setTimeout(() => void load(), 250); return () => clearTimeout(h); }, [ok, load]);
  if (!ok) return null;
  const list = page?.items ?? [];
  const older = async () => {
    try { const p = await call<RevPage>('admin_reviews_search', args(list.at(-1)?.at ?? null)); setPage({ summary: page!.summary, items: [...list, ...p.items] }); setMore(p.items.length === 50); }
    catch (e) { setMsg((e as Error).message); }
  };
  const hide = async (ticket: string, hidden: boolean, reason?: string) => {
    setMsg(null);
    try { await call('admin_review_hide', { p_ticket: ticket, p_hidden: hidden, p_reason: reason ?? null }); setHiding(null); setWhy(''); setTrail(null); await load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  const showTrail = async (id: string) => {
    if (trail?.id === id) { setTrail(null); return; }
    try { setTrail({ id, rows: await call('admin_review_history', { p_ticket: id }) }); } catch (e) { setMsg((e as Error).message); }
  };
  const sum = page?.summary;
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="star" size={22} />{t('التقييمات')}</h2>
      <p className="note"><span>{t('بنخفي التقييم لو فيه شتيمة أو بيانات شخصية أو إعلان أو لو وهمي. التقييم السلبي لوحده مش سبب. كل إخفاء بسببه بيتسجل.')}</span></p>
      {sum && <div className="kpi-grid">
        <div className="kpi"><Icon name="star" size={20} /><b className="num">{sum.avg ?? '—'}</b><span>{t('متوسط التقييم الظاهر')}</span></div>
        <div className="kpi"><Icon name="chat" size={20} /><b className="num">{n(sum.n)}</b><span>{t('تقييم')}</span></div>
        <div className={`kpi${sum.reported ? ' warn' : ''}`}><Icon name="alert" size={20} /><b className="num">{n(sum.reported)}</b><span>{t('عليها بلاغ')}</span></div>
        <div className="kpi"><Icon name="eyeOff" size={20} /><b className="num">{n(sum.hidden)}</b><span>{t('مخفية')}</span></div>
      </div>}
      {sum && <div className="chips">{[5, 4, 3, 2, 1].map((k) => <span key={k} className="chip">{'★'.repeat(k)} <b className="num">{n(sum.by_stars[k] ?? 0)}</b></span>)}</div>}
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={f.q} maxLength={80} placeholder={t('دوّر باسم المحل أو الزبون')} aria-label={t('دوّر باسم المحل أو الزبون')} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select className="input sm" aria-label={t('النجوم')} value={f.stars} onChange={(e) => setF({ ...f, stars: e.target.value })}>
          <option value="">{t('كل النجوم')}</option>{[5, 4, 3, 2, 1].map((k) => <option key={k} value={k}>{'★'.repeat(k)}</option>)}</select>
        <select className="input sm" aria-label={t('الحالة')} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}>
          <option value="">{t('كل التقييمات')}</option><option value="reported">{t('عليها بلاغ')}</option>
          <option value="visible">{t('ظاهرة')}</option><option value="hidden">{t('مخفية')}</option></select>
      </div>
      {msg && <p className="err">{msg}</p>}
      {!page ? null : !list.length && <span className="muted small">{t('مفيش تقييمات بالشروط دي.')}</span>}
      {list.map((r) => (
        <article key={r.ticket_id} className={`review${r.hidden ? ' is-hidden' : ''}`}>
          <div className="between"><b>{t(r.name)} · <button type="button" className="link-row" style={{ width: 'auto', display: 'inline' }} onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: r.shop_id }))}>{r.shop}</button></b>
            <span className="stars-row">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= r.stars ? 'on' : ''}>★</i>)}</span></div>
          <div className="chips">
            <span className={`pill${r.verified ? ' app' : ''}`}>{r.verified ? t('حجز خلص فعلًا') : t('الحجز ما خلصش')}</span>
            {r.reports > 0 && <span className="pill busy">{t('{n} بلاغ', { n: r.reports })}</span>}
          </div>
          {r.comment && <p>{r.comment}</p>}
          {r.reply && <p className="reply"><b>{t('رد المحل:')}</b> {r.reply}</p>}
          {r.hidden && r.hidden_reason && <span className="small muted">{t('اتخفى:')} {r.hidden_reason}</span>}
          <div className="between"><span className="small muted">{day(r.at)}{r.edited_at ? t(' · اتعدّل {v0}', { v0: day(r.edited_at) }) : ''}</span>
            <span className="chips">
              <button className="btn sm ghost" onClick={() => void showTrail(r.ticket_id)}>{t('السجل')}</button>
              {r.hidden
                ? <button className="btn sm" onClick={() => void hide(r.ticket_id, false)}>{t('رجّعه')}</button>
                : <button className="btn sm ghost danger" onClick={() => { setHiding(r.ticket_id); setWhy(''); }}>{t('اخفيه (مسيء أو وهمي)')}</button>}
            </span>
          </div>
          {trail?.id === r.ticket_id && (trail.rows.length ? <ul className="small muted grid gap-1">{trail.rows.map((x) => <li key={x.at}>{day(x.at)} · {x.by || t('النظام')} · {x.hidden ? t('اخفاه') : t('رجّعه')}{x.reason ? ` · ${x.reason}` : ''}</li>)}</ul>
            : <span className="small muted">{t('محدش غيّر حالة التقييم ده.')}</span>)}
          {hiding === r.ticket_id && (
            <div className="grid gap-2">
              <input className="input" maxLength={200} placeholder={t('سبب الإخفاء (مثلاً: شتيمة، تقييم وهمي)')} aria-label={t('سبب الإخفاء (مثلاً: شتيمة، تقييم وهمي)')} value={why} onChange={(e) => setWhy(e.target.value)} />
              <div className="actions two">
                <button className="btn sm danger" disabled={why.trim().length < 3} onClick={() => void hide(r.ticket_id, true, why)}>{t('اخفيه')}</button>
                <button className="btn sm ghost" onClick={() => setHiding(null)}>{t('رجوع')}</button>
              </div>
            </div>
          )}
        </article>
      ))}
      {more && <button type="button" className="btn ghost" onClick={() => void older()}>{t('اعرض أقدم')}</button>}
    </section>
  );
}

/* ============================================================ review suggestions (three per star, Arabic + English) */
type SugRow = { stars: number; pos: number; text_ar: string; text_en: string };
export function AdminReviewSuggestions() {
  const t = useT();
  const ok = useAdmin();
  const [rows, setRows] = useState<SugRow[] | null>(null);
  const [edit, setEdit] = useState<{ stars: number; ar: string[]; en: string[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    void sb().from('review_suggestions').select('stars,pos,text_ar,text_en').order('stars').order('pos')
      .then(({ data, error }) => { if (error) setMsg(error.message); else setRows((data ?? []) as SugRow[]); });
  }, []);
  useEffect(() => { if (ok) load(); }, [ok, load]);
  if (!ok || !rows) return null;
  const save = async () => {
    if (!edit) return;
    setMsg(null);
    try { await call('admin_set_review_suggestions', { p_stars: edit.stars, p_ar: edit.ar, p_en: edit.en }); setEdit(null); load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="edit" size={22} />{t('اقتراحات التقييم')}</h2>
      <span className="muted small">{t('3 اقتراحات لكل نجمة، بالعربي والإنجليزي. الزبون يختار منهم واحد أو أكتر. التقييمات القديمة بتفضل بكلامها.')}</span>
      {msg && <p className="err">{msg}</p>}
      {[1, 2, 3, 4, 5].map((st) => {
        const mine = rows.filter((r) => r.stars === st);
        return edit?.stars === st ? (
          <div key={st} className="grid gap-2">
            <b>{'★'.repeat(st)}</b>
            {[0, 1, 2].map((i) => (
              <div key={i} className="actions two">
                <input className="input" maxLength={80} aria-label={t('اقتراح {v0} بالعربي', { v0: i + 1 })} value={edit.ar[i]} onChange={(e) => setEdit({ ...edit, ar: edit.ar.map((x, j) => (j === i ? e.target.value : x)) })} />
                <input className="input" dir="ltr" maxLength={80} aria-label={`Suggestion ${i + 1} in English`} value={edit.en[i]} onChange={(e) => setEdit({ ...edit, en: edit.en.map((x, j) => (j === i ? e.target.value : x)) })} />
              </div>
            ))}
            <div className="actions two"><button className="btn sm" onClick={() => void save()}>{t('احفظ')}</button><button className="btn sm ghost" onClick={() => setEdit(null)}>{t('رجوع')}</button></div>
          </div>
        ) : (
          <div key={st} className="between">
            <span><b>{'★'.repeat(st)}</b> <span className="small">{mine.map((r) => r.text_ar).join(' · ') || '—'}</span></span>
            <button className="btn sm ghost" onClick={() => setEdit({ stars: st, ar: [0, 1, 2].map((i) => mine[i]?.text_ar ?? ''), en: [0, 1, 2].map((i) => mine[i]?.text_en ?? '') })}>{t('عدّل')}</button>
          </div>
        );
      })}
    </section>
  );
}

/* ============================================================ payment history */
type Pay = { id: string; shop: string; plan: string; cycle: string; egp: number; method: string; status: string; payer: string | null; ref: string | null; reason: string | null; at: string; has_receipt: boolean;
  number: number | null; refunded: number; reviewer?: string | null; same_ref_other?: boolean; resubmit_reason?: string | null; submitted_at?: string | null };
const PAY_STATES = [['', 'الكل'], ['waiting', 'مستنية مراجعة'], ['proof_needed', 'مطلوب إثبات جديد'], ['paid', 'اتأكدت'], ['failed', 'اترفضت'], ['void', 'اتلغت']] as const;
const PAY_PILL: Record<string, string> = { paid: 'ok', waiting: 'warn', proof_needed: 'warn', failed: 'busy', void: 'busy' };
/** The payments review centre (Admin 2.0 §13): every Vodafone Cash / InstaPay payment, by status, dates and search, with CSV export. */
export function AdminPaymentHistory() {
  const t = useT();
  const ok = useAdmin();
  const [list, setList] = useState<Pay[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [refunding, setRefunding] = useState<string | null>(null);
  const load = useCallback(() => {
    void call<{ counts: Record<string, number>; items: Pay[] }>('admin_payments_search', { p_status: status || null, p_from: from || null, p_to: to || null, p_q: q.trim() || null, p_limit: 300 })
      .then((r) => { setList(r.items); setCounts(r.counts); }).catch(softFail(setList, []));
  }, [status, from, to, q]);
  useEffect(() => { if (!ok) return; const h = setTimeout(load, 300); return () => clearTimeout(h); }, [ok, load]);
  if (!ok) return null;
  const label = (k: string) => t(PAY_STATES.find(([v]) => v === k)?.[1] ?? k);
  const total = Object.values(counts).reduce((x, y) => x + y, 0);
  const exportCsv = () => {
    // shop names and references are typed by users: a leading = + - @ would run as a spreadsheet formula
    const cell = (v: unknown) => { const x = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`; };
    const rows = [['number', 'shop', 'plan', 'cycle', 'egp', 'method', 'status', 'payer', 'reference', 'reason', 'reviewer', 'refunded', 'date'],
      ...(list ?? []).map((p) => [p.number, p.shop, p.plan, p.cycle, p.egp, p.method, p.status, p.payer, p.ref, p.reason, p.reviewer, p.refunded, p.at])];
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `ehlaqly-payments-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="card grid gap-2">
      <h2 className="h3 between"><span className="row"><Icon name="receipt" size={22} />{t('مركز المدفوعات')}</span>
        {!!list?.length && <button type="button" className="btn sm ghost" onClick={exportCsv}><Icon name="download" size={16} />{t('صدّر CSV')}</button>}</h2>
      <div className="chips" role="group" aria-label={t('حالة الدفعة')}>
        {PAY_STATES.map(([k, l]) => <button key={k} type="button" className={`chip${status === k ? ' on' : ''}`} aria-pressed={status === k} onClick={() => setStatus(k)}>
          {t(l)} <span className="num">({n(k ? counts[k] ?? 0 : total)})</span></button>)}
      </div>
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('محل، رقم المحوّل، رقم العملية أو الفاتورة')} aria-label={t('دوّر في المدفوعات')} />
        <label className="row small">{t('من')}<input className="input sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="row small">{t('لحد')}<input className="input sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!list ? <Loading /> : !list.length && <span className="muted small">{t('مفيش مدفوعات بالشروط دي.')}</span>}
      {list?.map((p) => (
        <div key={p.id} className="grid gap-1.5">
          <div className="qitem">
            <span className={`pill ${PAY_PILL[p.status] ?? 'warn'}`}>{label(p.status)}</span>
            <div className="qmain"><b>{p.shop} · {n(p.egp)} {t('ج')}{p.number ? ` · #${p.number}` : ''}</b>{p.plan} · {p.cycle === 'year' ? t('سنة') : t('شهر')} · {p.method === 'instapay' ? t('إنستاباي') : t('فودافون كاش')}{p.payer ? t(' · من {payer}', { payer: p.payer }) : ''}{p.ref ? ` · ${p.ref}` : ''}{p.reason ? ` · ${p.reason}` : ''}{p.resubmit_reason ? ` · ${p.resubmit_reason}` : ''}
              {p.reviewer && <span className="small muted"> · {t('راجعها {name}', { name: p.reviewer })}</span>}
              {p.refunded > 0 && <span className="small"> · {t('اترجع {n} ج', { n: n(p.refunded) })}</span>}
              {p.same_ref_other && <span className="small err"> · {t('نفس رقم العملية متسجّل على طلب تاني')}</span>}
              {p.has_receipt && <AdminTransferReceipt invoice={p.id} />}</div>
            <span className="small muted">{day(p.at)}</span>
          </div>
          {p.status === 'paid' && (
            <div className="row gap-2">
              <a className="btn sm ghost" href={`/barber/plan-invoice/${p.id}`} target="_blank" rel="noopener"><Icon name="receipt" size={16} />{t('الفاتورة')}</a>
              {p.refunded < p.egp && refunding !== p.id && <button className="btn sm ghost" onClick={() => setRefunding(p.id)}>{t('سجّل استرداد')}</button>}
            </div>
          )}
          {refunding === p.id && <RefundForm pay={p} onDone={() => { setRefunding(null); load(); }} />}
        </div>
      ))}
    </section>
  );
}

/** Logs money احلقلي already sent back by hand (R19.11). The database caps it at what is left on the invoice. */
function RefundForm({ pay, onDone }: { pay: Pay; onDone: () => void }) {
  const t = useT();
  const left = pay.egp - pay.refunded;
  const [egp, setEgp] = useState(String(left));
  const [method, setMethod] = useState('vodafone_cash');
  const [ref, setRef] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await call('admin_refund_payment', { p_invoice: pay.id, p_egp: Number(latinDigits(egp)) || 0, p_method: method, p_ref: ref, p_reason: reason });
      flushPush(); onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card grid gap-2">
      <span className="small">{t('سجّل فلوس رجعت لصاحب المحل بالفعل. الاسترداد مبيتعدلش بعد ما يتسجل، ومش بيوقف الباقة لوحده.')}</span>
      <label className="field"><span className="small muted">{t('المبلغ (فاضل {n} ج)', { n: n(left) })}</span>
        <input className="input num" dir="ltr" inputMode="numeric" value={egp} onChange={(e) => setEgp(e.target.value)} /></label>
      <label className="field"><span className="small muted">{t('رجعت إزاي')}</span>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="vodafone_cash">{t('فودافون كاش')}</option>
          <option value="instapay">{t('إنستاباي')}</option>
          <option value="bank">{t('تحويل بنكي')}</option>
          <option value="cash">{t('كاش')}</option>
        </select></label>
      <label className="field"><span className="small muted">{t('رقم العملية (اختياري)')}</span>
        <input className="input" dir="ltr" value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></label>
      <label className="field"><span className="small muted">{t('السبب')}</span>
        <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn sm danger" disabled={busy} onClick={() => void save()}>{busy ? t('لحظة...') : t('سجّل الاسترداد')}</button>
        <button className="btn sm ghost" disabled={busy} onClick={onDone}>{t('رجوع')}</button>
      </div>
    </div>
  );
}
