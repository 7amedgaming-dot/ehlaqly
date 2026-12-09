'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';
import { askText } from '@/components/Dialogs';

type Kind = 'pct' | 'amount' | 'period';
type Coupon = { code: string; kind: Kind; pct: number | null; amount: number | null; months: number | null; plans: string[] | null;
  cycles: string[] | null; active: boolean; expires_at: string; note: string; uses: number; used_by: string | null;
  starts_at?: string | null; new_only?: boolean; shops?: { id: string; name: string }[] };
type PlanRow = { key: string; name: string };
const n = (x: number) => x.toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' });
const KINDS: { k: Kind; l: string; unit: string; max: number }[] = [
  { k: 'pct', l: 'خصم ٪', unit: '٪', max: 3 },
  { k: 'amount', l: 'خصم بالجنيه', unit: 'جنيه', max: 7 },
  { k: 'period', l: 'مدة ببلاش', unit: 'شهر', max: 2 },
];
export const couponValue = (c: { kind: Kind; pct: number | null; amount: number | null; months: number | null }) =>
  c.kind === 'pct' ? `خصم ${n(c.pct ?? 0)}٪` : c.kind === 'amount' ? `خصم ${n(c.amount ?? 0)} جنيه` : `${n(c.months ?? 0)} شهر ببلاش`;
const EMPTY = { code: '', kind: 'pct' as Kind, value: '', until: '', note: '', plans: [] as string[], cycle: '' as '' | 'month' | 'year',
  from: '', newOnly: false, shops: [] as { id: string; name: string }[] };

/**
 * «كوبونات الاشتراك»: codes the barber types when subscribing: % off, an amount off, or a free period, for
 * chosen plans and cycles. Each code works once in total, must have a last day, and the admin switches it on
 * and off. The database checks every rule (migration referral_rewards_and_promo_codes).
 */
export default function AdminCoupons() {
  const t = useT();
  const [list, setList] = useState<Coupon[] | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [f, setF] = useState(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call<Coupon[]>('admin_coupons').then(setList).catch((e) => setMsg({ ok: false, t: (e as Error).message })), []);
  useEffect(() => { void load(); void call<PlanRow[]>('admin_plans').then(setPlans).catch(() => {}); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); if (ok) setMsg({ ok: true, t: ok }); return true; }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); return false; }
    finally { setBusy(false); }
  };
  const add = async () => {
    const ok = await run(() => call('admin_coupon_save', {
      p_code: f.code, p_kind: f.kind, p_value: Number(f.value),
      p_expires_at: f.until ? new Date(`${f.until}T23:59:59+02:00`).toISOString() : null,
      p_plans: f.plans.length ? f.plans : null, p_cycles: f.kind === 'period' || !f.cycle ? null : [f.cycle], p_note: f.note,
      p_starts_at: f.from ? new Date(`${f.from}T00:00:00+02:00`).toISOString() : null,
      p_shops: f.shops.length ? f.shops.map((x) => x.id) : null, p_new_only: f.newOnly,
    }), t('اتحفظ الكوبون.'));
    if (ok) setF(EMPTY);
  };
  const kind = KINDS.find((k) => k.k === f.kind)!;
  const planName = (k: string) => plans.find((p) => p.key === k)?.name ?? k;

  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />{t('كوبونات الاشتراك')}</h2>
      <span className="muted small">{t('الحلاق بيكتب الكود وهو بيشترك. كل كوبون بيتستخدم مرة واحدة بس، ولازم يكون له آخر يوم. لو مفيش حاجة تتدفع، الباقة بتشتغل لوحدها.')}</span>
      <div className="grid gap-2">
        <div className="range-seg" role="tablist" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          {KINDS.map((k) => (
            <button key={k.k} role="tab" aria-selected={f.kind === k.k} className={f.kind === k.k ? 'on' : ''}
              onClick={() => setF({ ...f, kind: k.k, value: '' })}>{k.l}</button>
          ))}
        </div>
        <div className="row flex-wrap">
          <input className="input" dir="ltr" style={{ flex: '2 1 140px', textTransform: 'uppercase' }} placeholder="MH50" maxLength={20} aria-label={t('الكود')}
            value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() })} />
          <label className="row small" style={{ flex: '1 1 110px' }}>
            <input className="input num" dir="ltr" inputMode="numeric" aria-label={kind.l} value={f.value}
              onChange={(e) => setF({ ...f, value: onlyDigits(e.target.value, kind.max) })} />{kind.unit}</label>
        </div>
        <label className="row small">{t('يبدأ من (اختياري)')}<input className="input" type="date" dir="ltr" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="row small">{t('آخر يوم')}<input className="input" type="date" dir="ltr" aria-label={t('آخر يوم')} value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></label>
        {plans.length > 0 && (
          <div className="row flex-wrap small" role="group" aria-label={t('الباقات')}>
            <span className="muted">{t('الباقات:')}</span>
            {plans.map((p) => (
              <label key={p.key} className="row" style={{ gap: 4 }}>
                <input type="checkbox" checked={f.plans.includes(p.key)}
                  onChange={(e) => setF({ ...f, plans: e.target.checked ? [...f.plans, p.key] : f.plans.filter((x) => x !== p.key) })} />{t(p.name)}
              </label>
            ))}
            <span className="muted">{t('(ولا واحدة = كل الباقات)')}</span>
          </div>
        )}
        {f.kind !== 'period' ? (
          <select className="input" aria-label={t('المدة')} value={f.cycle} onChange={(e) => setF({ ...f, cycle: e.target.value as typeof f.cycle })}>
            <option value="">{t('شهري وسنوي')}</option><option value="month">{t('شهري بس')}</option><option value="year">{t('سنوي بس')}</option>
          </select>
        ) : <span className="muted small">{t('المدة الببلاش بتبدأ زي الاشتراك الشهري.')}</span>}
        <label className="row small"><input type="checkbox" checked={f.newOnly} onChange={(e) => setF({ ...f, newOnly: e.target.checked })} />{t('للمشتركين الجداد بس (محل عمره ما دفع باقة)')}</label>
        <ShopPick value={f.shops} onChange={(shops) => setF({ ...f, shops })} />
        <input className="input" placeholder={t('ملاحظة (مثلًا: لحلاق المعادي)')} aria-label={t('ملاحظة (مثلًا: لحلاق المعادي)')} maxLength={80} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className="btn" disabled={busy || f.code.length < 3 || !Number(f.value) || !f.until} onClick={add}><Icon name="plus" size={18} />{t('ضيف الكوبون')}</button>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
      {list === null ? <Loading /> : list.length === 0 ? <span className="muted small">{t('مفيش كوبونات لسه.')}</span> : list.map((c) => (
        <div key={c.code} className="qitem">
          <div className="qmain">
            <b dir="ltr">{c.code}</b> · {couponValue(c)}
            <span className="muted small">
              {' · '}{c.uses > 0 ? t('اتستخدم{v0}', { v0: c.used_by ? ` (${c.used_by})` : '' }) : t('لسه ما اتستخدمش')}
              {c.starts_at ? <>{' · '}{t('من')} {day(c.starts_at)}</> : null}
              {' · '}{t('لحد')} {day(c.expires_at)}
              {c.new_only ? t(' · {v0}', { v0: t('للمشتركين الجداد') }) : ''}
              {c.shops?.length ? t(' · {v0}', { v0: c.shops.map((x) => x.name).join('، ') }) : ''}
              {c.plans ? t(' · {v0}', { v0: c.plans.map(planName).join('، ') }) : ''}
              {c.cycles?.length === 1 ? t(' · {v0}', { v0: c.cycles[0] === 'month' ? 'شهري' : 'سنوي' }) : ''}
              {c.note ? ` · ${c.note}` : ''}
            </span>
          </div>
          <button className={`btn sm ${c.active ? 'ghost' : ''}`} disabled={busy}
            onClick={() => run(() => call('admin_coupon_set_active', { p_code: c.code, p_active: !c.active }))}>
            {c.active ? t('وقّفه') : t('شغّله')}</button>
        </div>
      ))}
    </section>
  );
}

/** Keeps a coupon to chosen shops: search by name (admin_search), up to 200; empty = every shop. */
function ShopPick({ value, onChange }: { value: { id: string; name: string }[]; onChange: (v: { id: string; name: string }[]) => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ id: string; name: string; deleted?: boolean }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    let live = true;
    const h = setTimeout(() => { void call<{ shops?: { id: string; name: string; deleted?: boolean }[] }>('admin_search', { p_q: q.trim() })
      .then((r) => { if (live) setHits((r.shops ?? []).filter((x) => !x.deleted)); }).catch(() => { if (live) setHits([]); }); }, 300);
    return () => { live = false; clearTimeout(h); };
  }, [q]);
  return (
    <div className="grid gap-1">
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('لمحلات معيّنة بس؟ دوّر باسم المحل')} aria-label={t('لمحلات معيّنة بس؟ دوّر باسم المحل')} />
      {hits.length > 0 && <div className="chips">{hits.filter((h) => !value.some((v) => v.id === h.id)).map((h) => (
        <button key={h.id} type="button" className="chip" onClick={() => { onChange([...value, { id: h.id, name: h.name }].slice(0, 200)); setQ(''); }}><Icon name="plus" size={14} />{h.name}</button>))}</div>}
      {value.length > 0 ? <div className="chips">{value.map((v) => (
        <button key={v.id} type="button" className="chip on" aria-label={t('شيل {name}', { name: v.name })} onClick={() => onChange(value.filter((x) => x.id !== v.id))}>{v.name}<Icon name="x" size={14} /></button>))}</div>
        : <span className="muted small">{t('(ولا محل = كل المحلات)')}</span>}
    </div>
  );
}

type ReviewDecision = 'cleared' | 'follow_up';
type Reward = {
  id: string; shop: string; kind: 'customers' | 'invite' | 'invited'; months: number; status: 'pending' | 'applied' | 'refused'; note: string; at: string;
  counterparty?: string | null; flags?: string[]; review?: { decision: ReviewDecision; note: string; at: string } | null;
};
const KIND_LABEL = { customers: '١٠ زباين جداد', invite: 'دعا محل', invited: 'اتدعى من محل' } as const;
const STATUS_LABEL = { pending: 'مستنية', applied: 'اتضافت', refused: 'اترفضت' } as const;
const REVIEW_LABEL = { cleared: 'اتراجعت', follow_up: 'تحتاج متابعة' } as const;
const FLAG_LABEL: Record<string, string> = { same_owner: 'المحلّين لنفس المالك', first_payment_refunded: 'أول دفعة اترجعت بالكامل' };

/**
 * «مكافآت الدعوات»: what an invited shop gets (the inviter always gets one month), and the log of every
 * reward so the admin can refuse a waiting one that looks fake.
 */
export function AdminReferrals() {
  const t = useT();
  const [s, setS] = useState<{ invitee_months: number; rewards: Reward[] } | null>(null);
  const [months, setMonths] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const load = useCallback(() => call<{ invitee_months: number; rewards: Reward[] }>('admin_referral_settings')
    .then((x) => { setS(x); setMonths(String(x.invitee_months)); }).catch((e) => setMsg({ ok: false, t: (e as Error).message })), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); if (ok) setMsg({ ok: true, t: ok }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  if (!s) return msg ? <p className="err">{msg.t}</p> : null;
  const rewards = flaggedOnly
    ? s.rewards.filter((r) => r.review?.decision === 'follow_up' || (r.review?.decision !== 'cleared' && r.flags?.length))
    : s.rewards;
  const reviewReward = async (reward: Reward, decision: ReviewDecision) => {
    const note = await askText(t('اكتب سبب قرار المراجعة.'), { ok: t(REVIEW_LABEL[decision]), required: true });
    if (note !== null) await run(() => call('admin_review_referral_reward', { p_reward: reward.id, p_decision: decision, p_note: note }));
  };
  const refuse = async (reward: Reward) => {
    const note = await askText(t('اكتب سبب رفض المكافأة.'), { ok: t('ارفضها'), required: true });
    if (note !== null) await run(() => call('admin_reward_refuse', { p_id: reward.id, p_note: note }));
  };
  return (
    <>
    <ReferralOverview />
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />{t('مكافآت الدعوات')}</h2>
      <span className="muted small">{t('المحل اللي بيدعي محل تاني بياخد شهر ببلاش بعد أول دفعة حقيقية للمحل الجديد. كل ١٠ زباين جداد يخلصوا أول خدمة = شهر ببلاش للمحل. باقة سيستم مالهاش مكافآت.')}</span>
      <div className="row flex-wrap">
        <label className="row small" style={{ flex: '1 1 200px' }}>{t('المحل المدعو ياخد')}
          <select className="input" value={months} onChange={(e) => setMonths(e.target.value)} aria-label={t('مكافأة المحل المدعو')}>
            {[0, 1, 2, 3].map((m) => <option key={m} value={m}>{m === 0 ? t('ولا حاجة') : m === 1 ? t('شهر ببلاش') : m === 2 ? t('شهرين ببلاش') : t('٣ شهور ببلاش')}</option>)}
          </select></label>
        <button className="btn sm" style={{ width: 'auto' }} disabled={busy || Number(months) === s.invitee_months}
          onClick={() => run(() => call('admin_set_invitee_reward', { p_months: Number(months) }), t('اتحفظ. المحلات اللي كتبت الكود قبل كده بتاخد اللي اتوعدت بيه.'))}>{t('احفظ')}</button>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
      <label className="row small"><input type="checkbox" checked={flaggedOnly} onChange={(event) => setFlaggedOnly(event.target.checked)} />
        {t('عرض المكافآت اللي تحتاج مراجعة')}</label>
      {rewards.length === 0 ? <span className="muted small">{t(flaggedOnly ? 'مفيش مكافآت محتاجة مراجعة.' : 'مفيش مكافآت لسه.')}</span> : rewards.map((r) => (
        <article key={r.id} className="admin-shop">
          <div className="between">
            <b>{r.shop}{r.counterparty ? ` · ${r.counterparty}` : ''}</b>
            <span className={`pill ${r.status === 'applied' ? 'ok' : 'busy'}`}>{t(STATUS_LABEL[r.status])}</span>
          </div>
          <span className="small muted">{t(KIND_LABEL[r.kind])} · {n(r.months)} {t('شهر ·')} {day(r.at)}{r.note ? ` · ${r.note}` : ''}</span>
          {r.flags?.map((flag) => <span className="small muted" key={flag}>{t(FLAG_LABEL[flag] ?? flag)}</span>)}
          {r.review && <span className="small">{t(REVIEW_LABEL[r.review.decision])} · {day(r.review.at)} · {r.review.note}</span>}
          <div className="chips">
            <button className="btn sm ghost" disabled={busy} onClick={() => void reviewReward(r, 'cleared')}>{t('اتراجعت')}</button>
            <button className="btn sm ghost" disabled={busy} onClick={() => void reviewReward(r, 'follow_up')}>{t('تحتاج متابعة')}</button>
            {r.status === 'pending' && <button className="btn sm ghost danger" disabled={busy} onClick={() => void refuse(r)}>{t('ارفضها')}</button>}
          </div>
        </article>
      ))}
    </section>
    </>
  );
}

type RefOverview = { totals: { invites: number; qualified: number; pending: number; ineligible: number; months: Record<string, number>; pending_rewards: number; codes: number };
  invites: { id: string; name: string; by_id: string; by_name: string; at: string; state: string }[];
  top: { id: string; name: string; code: string | null; invites: number; qualified: number }[] };
const REF_STATE: Record<string, string> = { qualified: 'مؤهلة (المدعو دفع)', pending: 'مستنية أول دفعة', 'ineligible:same_owner': 'مش مؤهلة: نفس صاحب المحل',
  'ineligible:system_plan': 'مش مؤهلة: باقة سيستم', 'ineligible:deleted': 'مش مؤهلة: محل اتمسح', 'ineligible:refunded': 'مش مؤهلة: الدفعة اترجعت' };

/** Admin 2.0 §20: the referral programme at a glance (codes, invitations and their state, free months given). Read only. */
function ReferralOverview() {
  const t = useT();
  const [o, setO] = useState<RefOverview | null>(null);
  const [state, setState] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<RefOverview>('admin_referral_overview').then((x) => { if (x?.totals) setO(x); }).catch((e) => setErr((e as Error).message)); }, []);
  if (err) return <p className="err">{err}</p>;
  if (!o) return null;
  const list = o.invites.filter((i) => !state || (state === 'ineligible' ? i.state.startsWith('ineligible') : i.state === state));
  const detail = (id: string) => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: id }));
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="users" size={22} />{t('برنامج الدعوات')}</h2>
      <div className="kpi-grid">
        <div className="kpi"><b className="num">{n(o.totals.invites)}</b><span>{t('دعوة')}</span></div>
        <div className="kpi"><b className="num">{n(o.totals.qualified)}</b><span>{t('مؤهلة')}</span></div>
        <div className="kpi"><b className="num">{n(o.totals.pending)}</b><span>{t('مستنية أول دفعة')}</span></div>
        <div className="kpi"><b className="num">{n(o.totals.ineligible)}</b><span>{t('مش مؤهلة')}</span></div>
        <div className="kpi"><b className="num">{n(o.totals.codes)}</b><span>{t('محل عنده كود دعوة')}</span></div>
      </div>
      <div className="chips">
        <span className="chip">{t('شهور ببلاش اتدت للدعوات')}: <b className="num">{n((o.totals.months.invite ?? 0) + (o.totals.months.invited ?? 0))}</b></span>
        <span className="chip">{t('شهور ببلاش اتدت للزباين الجداد')}: <b className="num">{n(o.totals.months.customers ?? 0)}</b></span>
        {o.totals.pending_rewards > 0 && <span className="chip">{t('مكافآت مستنية')}: <b className="num">{n(o.totals.pending_rewards)}</b></span>}
      </div>
      {o.top.length > 0 && <div className="grid gap-1"><b>{t('أكتر محلات بتدعي')}</b>
        {o.top.slice(0, 10).map((x) => <div key={x.id} className="between small"><button type="button" className="link-btn" onClick={() => detail(x.id)}>{x.name}{x.code ? ` · ${x.code}` : ''}</button>
          <span className="num">{n(x.invites)} · {t('مؤهلة')} {n(x.qualified)}</span></div>)}</div>}
      <label className="row small">{t('الدعوات')}
        <select className="input sm" value={state} onChange={(e) => setState(e.target.value)} aria-label={t('حالة الدعوة')}>
          <option value="">{t('الكل')}</option><option value="qualified">{t('مؤهلة')}</option><option value="pending">{t('مستنية أول دفعة')}</option><option value="ineligible">{t('مش مؤهلة')}</option>
        </select></label>
      {!list.length ? <span className="muted small">{t('مفيش دعوات.')}</span> : list.slice(0, 100).map((i) => (
        <div key={i.id} className="between small">
          <span><button type="button" className="link-btn" onClick={() => detail(i.id)}>{i.name}</button> {t('← من')} <button type="button" className="link-btn" onClick={() => detail(i.by_id)}>{i.by_name}</button></span>
          <span className={`pill${i.state === 'qualified' ? ' ok' : i.state === 'pending' ? '' : ' busy'}`}>{t(REF_STATE[i.state] ?? i.state)}</span>
        </div>))}
    </section>
  );
}
