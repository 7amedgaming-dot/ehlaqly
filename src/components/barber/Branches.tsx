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
  branches: { id: string; name: string; area: string; is_verified: boolean; state: string; paid_until: string | null }[];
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
          <div className="qmain"><b>{b.name}</b>{b.area}{b.paid_until ? ` · ${t('مدفوع لحد')} ${day(b.paid_until)}` : ''}</div>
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

type Overview = {
  day: string; customers: number; income: number; profit: number | null;
  shops: { id: string; name: string; area: string; is_main: boolean; state: string; is_open: boolean; customers: number; income: number;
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
      {err != null && <ErrorNote error={err} />}
    </section>
  );
}
