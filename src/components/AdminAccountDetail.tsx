'use client';
// Admin 2.0 §15: one account for staff with «accounts.read». The phone shows as its last 4 digits only.
import { useCallback, useEffect, useState } from 'react';
import { askConfirm } from '@/components/Dialogs';
import { createPortal } from 'react-dom';
import { call, type RpcName } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import Icon from './Icon';

type Detail = { id: string; name: string | null; role: string; platform_role: string | null; phone_last4: string | null; phone_verified: boolean;
  created_at: string; deleted_at: string | null; terms_version: string | null; last_sign_in: string | null; devices: number;
  bookings: Record<string, number>; last_booking: string | null; recent: { id: string; shop: string; status: string; at: string }[];
  shops: { id: string; name: string; as: 'owner' | 'worker'; deleted: boolean }[]; reviews: number; support: { open: number; all: number }; reports_made: number;
  suspended_at: string | null; suspended_reason: string | null; sessions: number; last_seen: string | null };
const ROLE: Record<string, string> = { customer: 'زبون', barber: 'حلاق', owner: 'صاحب محل', admin: 'إدارة' };
const STATUS: Record<string, string> = { requested: 'في انتظار الرد', booked: 'ميعاد متأكد', queued: 'في الدور', called: 'اتنادى عليه',
  serving: 'بيحلق', done: 'خلص', paid: 'اتدفع', cancelled: 'اتلغى', rejected: 'اترفض', expired: 'ما اتردش عليه', no_show: 'مجاش' };
const when = (iso: string | null) => iso ? new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }) : '—';

export default function AdminAccountDetail({ id, onClose, canSuspend = false }: { id: string; onClose: () => void; canSuspend?: boolean }) {
  const t = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const load = useCallback(() => call<Detail>('admin_account_detail', { p_user: id }).then(setD).catch((e) => setErr((e as Error).message)), [id]);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: RpcName, args: Record<string, unknown>, ask: string, ok: string) => {
    if (!(await askConfirm(ask, { danger: true }))) return;
    setBusy(true); setErr(null); setDone(null);
    try { await call(fn, { p_user: id, ...args }); setWhy(''); setDone(ok); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const total = d ? Object.values(d.bookings).reduce((a, b) => a + b, 0) : 0;
  return createPortal(
    <div className="sheet-back drawer-back" onClick={onClose}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={t('تفاصيل الحساب')} onClick={(e) => e.stopPropagation()}>
        <div className="between"><h2 className="h3">{d?.name || t('تفاصيل الحساب')}</h2>
          <button type="button" className="btn sm ghost" onClick={onClose} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        {err && <p className="err" role="alert">{err}</p>}
        {!d ? !err && <Loading /> : <>
          <div className="chips"><span className="pill app">{t(ROLE[d.role] ?? d.role)}</span>
            {d.deleted_at ? <span className="pill busy">{t('اتمسح {d}', { d: when(d.deleted_at) })}</span>
              : d.suspended_at ? <span className="pill busy">{t('متوقف من {d}', { d: when(d.suspended_at) })}</span> : <span className="pill">{t('شغال')}</span>}
            {d.platform_role && <span className="pill">{t('من فريق الإدارة')}</span>}</div>
          <dl className="kv">
            <dt>{t('الموبايل')}</dt><dd>{d.phone_last4 ? <span dir="ltr">•••• {d.phone_last4}</span> : '—'}{d.phone_verified ? ` · ${t('رقم مؤكّد')}` : ''}</dd>
            <dt>{t('اتسجل')}</dt><dd>{when(d.created_at)}</dd>
            <dt>{t('آخر دخول')}</dt><dd>{when(d.last_sign_in)}</dd>
            {d.suspended_at && d.suspended_reason && <><dt>{t('سبب الإيقاف')}</dt><dd>{d.suspended_reason}</dd></>}
            <dt>{t('أجهزة داخلة دلوقتي')}</dt><dd className="num">{d.sessions}{d.last_seen ? ` · ${t('آخر نشاط')} ${when(d.last_seen)}` : ''}</dd>
            <dt>{t('أجهزة عليها إشعارات')}</dt><dd className="num">{d.devices}</dd>
            <dt>{t('الحجوزات')}</dt><dd className="num">{total}{d.last_booking ? ` · ${t('آخرها')} ${when(d.last_booking)}` : ''}</dd>
            <dt>{t('تقييمات كتبها')}</dt><dd className="num">{d.reviews}</dd>
            <dt>{t('طلبات الدعم')}</dt><dd className="num">{d.support.all}{d.support.open ? ` · ${t('{n} مفتوح', { n: d.support.open })}` : ''}</dd>
            <dt>{t('بلاغات بعتها')}</dt><dd className="num">{d.reports_made}</dd>
            {d.terms_version && <><dt>{t('نسخة الشروط')}</dt><dd>{d.terms_version}</dd></>}
          </dl>
          {total > 0 && <div className="chips">{Object.entries(d.bookings).map(([k, v]) => <span key={k} className="chip">{t(STATUS[k] ?? k)}: <b className="num">{v}</b></span>)}</div>}
          {d.shops.length > 0 && <><h3 className="h4">{t('المحلات')}</h3>
            <div className="chips">{d.shops.map((s) => <button key={s.id} type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: s.id }))}>
              <Icon name="store" size={14} />{s.name} · {s.as === 'owner' ? t('صاحبه') : t('بيشتغل فيه')}{s.deleted ? ` · ${t('اتمسح')}` : ''}</button>)}</div></>}
          {d.recent.length > 0 && <><h3 className="h4">{t('آخر الحجوزات')}</h3>
            <ul className="grid gap-1 small">{d.recent.map((r) => <li key={r.id + r.at} className="between"><span>{r.shop} · {t(STATUS[r.status] ?? r.status)}</span><time className="muted">{when(r.at)}</time></li>)}</ul></>}
          {canSuspend && !d.deleted_at && <div className="grid gap-2">
            <h3 className="h4">{t('إجراءات الحساب')}</h3>
            <p className="small muted">{t('الإيقاف بيخرّج الحساب من كل الأجهزة ويمنعه يستخدم احلقلي لحد ما ترجّعه. بياناته ومحلاته بتفضل زي ما هي. السبب بيتسجل.')}</p>
            <input className="input" maxLength={200} placeholder={d.suspended_at ? t('سبب الرجوع') : t('سبب الإيقاف')} aria-label={d.suspended_at ? t('سبب الرجوع') : t('سبب الإيقاف')} value={why} onChange={(e) => setWhy(e.target.value)} />
            <div className="chips">
              {d.suspended_at
                ? <button type="button" className="btn sm" disabled={busy || why.trim().length < 5} onClick={() => void act('admin_account_suspend', { p_suspend: false, p_reason: why }, t('ترجّع الحساب ده يشتغل؟'), t('الحساب رجع يشتغل.'))}>{t('رجّع الحساب')}</button>
                : <button type="button" className="btn sm danger" disabled={busy || why.trim().length < 5} onClick={() => void act('admin_account_suspend', { p_suspend: true, p_reason: why }, t('توقف الحساب ده؟ هيخرج من كل الأجهزة ومش هيقدر يستخدم احلقلي.'), t('الحساب اتوقف.'))}>{t('وقّف الحساب')}</button>}
              <button type="button" className="btn sm ghost" disabled={busy || !d.sessions} onClick={() => void act('admin_account_sign_out', {}, t('تخرّج الحساب ده من كل الأجهزة؟ هيقدر يدخل تاني عادي.'), t('اتعمل خروج من كل الأجهزة.'))}>{t('خروج من كل الأجهزة')}</button>
            </div>
            {done && <p className="note" role="status"><span>{done}</span></p>}
          </div>}
          <p className="small muted">{t('مسح الحساب من «مسح حساب حلاق أو صاحب محل»، أو الزبون بيمسحه بنفسه.')}</p>
        </>}
      </aside>
    </div>, document.body);
}
