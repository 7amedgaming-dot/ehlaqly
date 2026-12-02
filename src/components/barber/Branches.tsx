'use client';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import { ErrorNote } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

export type BranchInfo = {
  is_branch: boolean; main: { id: string; name: string }; allowed: boolean; per_branch: number | null; cycle: 'month' | 'year' | null;
  period_end: string | null; due_egp: number;
  branches: { id: string; name: string; area: string; is_verified: boolean; state: string; paid_until: string | null; status?: 'active' | 'paused' | 'archived' }[];
  due: { id: string; name: string; from: string; egp: number }[];
};

const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
const n = (x: number) => x.toLocaleString(uiLocale());

/** On a branch: its subscription is the main shop's. */
export function BranchNote({ info }: { info: BranchInfo }) {
  const t = useT();
  return (
    <p className="note"><Icon name="building" size={18} />
      <span>{t('الفرع ده ماشي على اشتراك المحل الرئيسي «{main}». الاشتراك ورسوم الفروع بتتدفع من المحل الرئيسي.', { main: info.main.name })}</span>
    </p>
  );
}

/**
 * «الفروع» on a Business main shop (R20.1): open a branch, see each branch's state, and pay the branches
 * that are not paid up to the main shop's period end in one transfer. Prices come from the plans table.
 */
export default function Branches({ shopId, info, onChange }: { shopId: string; info: BranchInfo; onChange: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!info.allowed && !info.branches.length) return null;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); setMsg(done); onChange(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const add = () => run(async () => {
    await call('branch_create', { p_main: shopId, p_name: name, p_area: area });
    setName(''); setArea(''); setAdding(false);
  }, t('الفرع اتفتح. اختاره من فوق عشان تظبط مكانه على الخريطة وصوره وعماله.'));
  const setStatus = (id: string, status: 'active' | 'paused' | 'archived') => run(
    () => call('branch_set_status', { p_branch: id, p_status: status }),
    status === 'active' ? t('الفرع رجع. لو عليه رسوم هتظهر هنا.') : status === 'paused' ? t('الفرع اتوقف. بياناته محفوظة.') : t('الفرع اتأرشف. بياناته محفوظة.'));
  const pay = (method: 'vodafone_cash' | 'instapay') => run(
    () => call('branch_fees_order', { p_main: shopId, p_method: method }),
    t('طلب رسوم الفروع اتعمل. حوّل المبلغ وابعت التحويل من فوق.'));

  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="building" size={20} />{t('الفروع')}</h2>
      {info.allowed && info.per_branch != null && (
        <span className="small muted">{t('باقة بيزنس فيها المحل الرئيسي. كل فرع زيادة بـ {price} جنيه في {cycle}، ومدته على نفس مدة اشتراك المحل الرئيسي.', {
          price: n(info.per_branch), cycle: info.cycle === 'year' ? t('السنة') : t('الشهر'),
        })}</span>
      )}
      {!info.allowed && <p className="note warn"><span>{t('الفروع في باقة بيزنس بس. الفروع واقفة لحد ما المحل الرئيسي يرجع لبيزنس، وبياناتها محفوظة.')}</span></p>}
      {info.branches.map((b) => (
        <div key={b.id} className="qitem">
          <span className={`pill ${['trial', 'active'].includes(b.state) ? 'ok' : b.state === 'grace' ? 'warn' : 'busy'}`}>
            {['trial', 'active'].includes(b.state) ? t('شغال') : b.state === 'grace' ? t('مهلة') : t('واقف')}
          </span>
          <div className="qmain"><b>{b.name}</b>{b.area}{b.paid_until ? ` · ${t('مدفوع لحد')} ${day(b.paid_until)}` : ''}
            {b.status === 'paused' ? ` · ${t('متوقف')}` : b.status === 'archived' ? ` · ${t('متأرشف')}` : ''}</div>
          <span className="row gap-1">
            {b.status === 'active' || !b.status ? (
              <>
                <button className="btn sm ghost" disabled={busy} onClick={() => void setStatus(b.id, 'paused')}>{t('وقّف')}</button>
                <button className="btn sm ghost" disabled={busy} onClick={() => void setStatus(b.id, 'archived')}>{t('أرشف')}</button>
              </>
            ) : <button className="btn sm ghost" disabled={busy} onClick={() => void setStatus(b.id, 'active')}>{t('رجّعه')}</button>}
          </span>
        </div>
      ))}
      {info.due_egp > 0 && info.period_end && (
        <div className="card grid gap-2">
          <b>{t('رسوم الفروع لحد {date}: {egp} جنيه', { date: day(info.period_end), egp: n(info.due_egp) })}</b>
          <span className="small muted">{t('الفرع اللي مش مدفوع بيفضل واقف. المبلغ محسوب بالأيام الباقية في اشتراك المحل الرئيسي.')}</span>
          <div className="pay-methods">
            <button className="pay-method" disabled={busy} onClick={() => void pay('vodafone_cash')}><Icon name="phone" size={22} /><b>{t('فودافون كاش')}</b></button>
            <button className="pay-method" disabled={busy} onClick={() => void pay('instapay')}><Icon name="wallet" size={22} /><b>{t('إنستاباي')}</b></button>
          </div>
        </div>
      )}
      {info.allowed && (adding ? (
        <div className="grid gap-2">
          <label className="field"><span className="small muted">{t('اسم الفرع')}</span>
            <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span className="small muted">{t('المنطقة (اختياري)')}</span>
            <input className="input" value={area} maxLength={200} onChange={(e) => setArea(e.target.value)} /></label>
          <div className="actions two">
            <button className="btn sm" disabled={busy || name.trim().length < 2} onClick={() => void add()}>{busy ? t('لحظة...') : t('افتح الفرع')}</button>
            <button className="btn sm ghost" disabled={busy} onClick={() => setAdding(false)}>{t('رجوع')}</button>
          </div>
        </div>
      ) : (
        <button className="btn sm ghost" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t('فرع جديد')}</button>
      ))}
      {msg && <p className="note ok" role="status"><span>{msg}</span></p>}
      {err != null && <ErrorNote error={err} />}
    </section>
  );
}

type Item = { id: string; name: string; stock: number; track_stock: boolean; variant?: string | null };
type LogRow = { id: string; kind: 'staff' | 'stock' | 'status'; from: string; to: string | null; qty: number | null; detail: string; note: string; by: string; at: string };

/** Move a worker or stock from one branch to another (R20.3). Every move is kept in the log below. */
function BranchMoves({ shops, onDone }: { shops: Overview['shops']; onDone: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<'staff' | 'stock'>('staff');
  const [from, setFrom] = useState(shops[0]?.id ?? '');
  const [to, setTo] = useState(shops[1]?.id ?? '');
  const [chair, setChair] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const [log, setLog] = useState<LogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const loadLog = useCallback(() => { if (from) call<LogRow[]>('branch_transfer_log', { p_shop: from, p_limit: 10 }).then(setLog).catch(() => setLog([])); }, [from]);
  useEffect(loadLog, [loadLog]);
  useEffect(() => {
    if (kind !== 'stock' || !from) return;
    call<Item[]>('shop_item_list', { p_shop: from }).then((l) => setItems(l.filter((x) => x.track_stock && x.stock > 0))).catch(() => setItems([]));
  }, [kind, from]);
  const source = shops.find((s) => s.id === from);
  const move = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      if (kind === 'staff') await call('branch_move_worker', { p_chair: chair, p_to: to, p_note: note });
      else await call('branch_move_stock', { p_item: item, p_to: to, p_qty: Number(qty) || 0, p_note: note });
      setMsg(t('اتنقل، واتسجل في سجل النقل.')); setChair(''); setItem(''); setNote(''); loadLog(); onDone();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  if (shops.length < 2) return null;
  return (
    <div className="card grid gap-2">
      <b>{t('نقل بين الفروع')}</b>
      <div className="range-seg" role="tablist" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <button role="tab" aria-selected={kind === 'staff'} className={kind === 'staff' ? 'on' : ''} onClick={() => setKind('staff')}>{t('عامل')}</button>
        <button role="tab" aria-selected={kind === 'stock'} className={kind === 'stock' ? 'on' : ''} onClick={() => setKind('stock')}>{t('مخزون')}</button>
      </div>
      <label className="field"><span className="small muted">{t('من')}</span>
        <select className="input" value={from} onChange={(e) => { setFrom(e.target.value); setChair(''); setItem(''); }}>
          {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
      {kind === 'staff' ? (
        <label className="field"><span className="small muted">{t('العامل')}</span>
          <select className="input" value={chair} onChange={(e) => setChair(e.target.value)}>
            <option value="">—</option>
            {(source?.linked ?? []).map((w) => <option key={w.chair} value={w.chair}>{w.name}</option>)}
          </select></label>
      ) : (
        <>
          <label className="field"><span className="small muted">{t('الصنف')}</span>
            <select className="input" value={item} onChange={(e) => setItem(e.target.value)}>
              <option value="">—</option>
              {items.map((x) => <option key={x.id} value={x.id}>{x.name}{x.variant ? ` · ${x.variant}` : ''} ({n(x.stock)})</option>)}
            </select></label>
          <label className="field"><span className="small muted">{t('الكمية')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ''))} /></label>
        </>
      )}
      <label className="field"><span className="small muted">{t('إلى')}</span>
        <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
          {shops.filter((s) => s.id !== from).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
      <label className="field"><span className="small muted">{t('ملاحظة (اختياري)')}</span>
        <input className="input" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} /></label>
      <button className="btn sm" disabled={busy || !to || to === from || (kind === 'staff' ? !chair : !item)} onClick={() => void move()}>{busy ? t('لحظة...') : t('انقل')}</button>
      {msg && <p className="note ok" role="status"><span>{msg}</span></p>}
      {err != null && <ErrorNote error={err} />}
      {log.length > 0 && (
        <div className="grid gap-1">
          <b className="small">{t('سجل النقل')}</b>
          {log.map((l) => (
            <span key={l.id} className="small muted">
              {day(l.at)} · {l.kind === 'status' ? `${l.from}: ${l.detail}` : `${l.detail}${l.qty ? ` × ${n(l.qty)}` : ''} · ${l.from} ← ${l.to ?? ''}`}{l.by ? ` · ${l.by}` : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

type Overview = {
  day: string; customers: number; income: number; profit: number | null;
  shops: { id: string; name: string; area: string; is_main: boolean; state: string; status?: string; is_open: boolean; customers: number; income: number;
    profit: number | null; waiting: number; staff: number; managers: { chair: string; name: string }[];
    linked: { chair: string; name: string; role: string }[] }[];
};

/**
 * Central management (R20.2): today's numbers for the main shop and every branch, and who manages each one.
 * A branch manager runs only their branch; this view is the owner's.
 */
export function BranchesOverview({ shopId }: { shopId: string }) {
  const t = useT();
  const [v, setV] = useState<Overview | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { call<Overview>('branches_overview', { p_shop: shopId }).then(setV).catch(setErr); }, [shopId]);
  useEffect(load, [load]);
  if (err != null && !v) return <ErrorNote error={err} retry={load} />;
  if (!v || v.shops.length < 2) return null;
  const setManager = async (chair: string, on: boolean) => {
    setBusy(true); setErr(null);
    try { await call('branch_manager_set', { p_chair: chair, p_manager: on }); load(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="chart" size={20} />{t('كل الفروع النهارده')}</h2>
      <span className="small muted">{t('{n} زبون · {income} جنيه', { n: n(v.customers), income: n(v.income) })}{v.profit != null ? ` · ${t('ربح {p} جنيه', { p: n(v.profit) })}` : ''}</span>
      {v.shops.map((s) => (
        <div key={s.id} className="card grid gap-1.5">
          <div className="between">
            <b>{s.is_main ? t('{name} (الرئيسي)', { name: s.name }) : s.name}</b>
            <span className={`pill ${['trial', 'active'].includes(s.state) ? (s.is_open ? 'ok' : 'off') : 'busy'}`}>
              {!['trial', 'active', 'grace'].includes(s.state) ? t('واقف') : s.is_open ? t('مفتوح') : t('مقفول')}
            </span>
          </div>
          <span className="small">{t('{n} زبون · {income} جنيه · {w} مستني · {s} عامل', { n: n(s.customers), income: n(s.income), w: n(s.waiting), s: n(s.staff) })}</span>
          <span className="small muted">{s.managers.length ? t('المدير: {names}', { names: s.managers.map((m) => m.name).join('، ') }) : t('مفيش مدير')}</span>
          {s.linked.length > 0 && (
            <label className="field"><span className="small muted">{t('اختار مدير')}</span>
              <select className="input" disabled={busy} value="" onChange={(e) => {
                const [chair, on] = e.target.value.split('|');
                if (chair) void setManager(chair, on === '1');
              }}>
                <option value="">—</option>
                {s.linked.map((w) => (
                  <option key={w.chair} value={`${w.chair}|${w.role === 'manager' ? '0' : '1'}`}>
                    {w.role === 'manager' ? t('شيل {name} من الإدارة', { name: w.name }) : t('خلّي {name} مدير', { name: w.name })}
                  </option>
                ))}
              </select></label>
          )}
        </div>
      ))}
      <BranchMoves shops={v.shops.filter((s) => s.status !== 'paused')} onDone={load} />
      {err != null && <ErrorNote error={err} />}
    </section>
  );
}
