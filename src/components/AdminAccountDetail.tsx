'use client';
// Admin 2.0 §15: one account for staff with «accounts.read». The phone shows as its last 4 digits only.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { Loading } from '@/components/ui';
import Icon from './Icon';

type Detail = { id: string; name: string | null; role: string; platform_role: string | null; phone_last4: string | null; phone_verified: boolean;
  created_at: string; deleted_at: string | null; terms_version: string | null; last_sign_in: string | null; devices: number;
  bookings: Record<string, number>; last_booking: string | null; recent: { id: string; shop: string; status: string; at: string }[];
  shops: { id: string; name: string; as: 'owner' | 'worker'; deleted: boolean }[]; reviews: number; support: { open: number; all: number }; reports_made: number };
const ROLE: Record<string, string> = { customer: 'زبون', barber: 'حلاق', owner: 'صاحب محل', admin: 'إدارة' };
const STATUS: Record<string, string> = { requested: 'في انتظار الرد', booked: 'ميعاد متأكد', queued: 'في الدور', called: 'اتنادى عليه',
  serving: 'بيحلق', done: 'خلص', paid: 'اتدفع', cancelled: 'اتلغى', rejected: 'اترفض', expired: 'ما اتردش عليه', no_show: 'مجاش' };
const when = (iso: string | null) => iso ? new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }) : '—';

export default function AdminAccountDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<Detail>('admin_account_detail', { p_user: id }).then(setD).catch((e) => setErr((e as Error).message)); }, [id]);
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
            {d.deleted_at ? <span className="pill busy">{t('اتمسح {d}', { d: when(d.deleted_at) })}</span> : <span className="pill">{t('شغال')}</span>}
            {d.platform_role && <span className="pill">{t('من فريق الإدارة')}</span>}</div>
          <dl className="kv">
            <dt>{t('الموبايل')}</dt><dd>{d.phone_last4 ? <span dir="ltr">•••• {d.phone_last4}</span> : '—'}{d.phone_verified ? ` · ${t('رقم مؤكّد')}` : ''}</dd>
            <dt>{t('اتسجل')}</dt><dd>{when(d.created_at)}</dd>
            <dt>{t('آخر دخول')}</dt><dd>{when(d.last_sign_in)}</dd>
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
          <p className="small muted">{t('مسح الحساب من «مسح حساب حلاق أو صاحب محل» تحت، أو الزبون بيمسحه بنفسه. تعليق الحسابات لسه مش متاح.')}</p>
        </>}
      </aside>
    </div>, document.body);
}
