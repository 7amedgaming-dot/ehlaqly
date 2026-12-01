'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

type Row = { request_id: string; name: string; phone: string | null; people: number; requested_at: string; scheduled_at: string | null; price: number; status: string };

/** How each request ended, in plain words. */
const STATUS: Record<string, { label: string; cls: string }> = {
  requested: { label: 'مستني ردك', cls: 'warn' },
  booked: { label: 'ميعاد متأكد', cls: 'ok' },
  queued: { label: 'في الدور', cls: 'ok' },
  called: { label: 'في الدور', cls: 'ok' },
  serving: { label: 'بيحلق', cls: 'ok' },
  done: { label: 'خلص', cls: 'ok' },
  paid: { label: 'خلص', cls: 'ok' },
  rejected: { label: 'اترفض', cls: 'off' },
  expired: { label: 'ما اتردش عليه', cls: 'off' },
  cancelled: { label: 'اتلغى', cls: 'off' },
  no_show: { label: 'مجاش', cls: 'off' },
};

const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** «سجل الطلبات»: the shop's platform booking requests of the last 30 days and how each one ended. */
export default function RequestLog({ shopId }: { shopId: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void call<Row[]>('shop_request_log', { p_shop: shopId, p_days: 30 }).then(setRows).catch((e) => { setErr((e as Error).message); setRows([]); });
  }, [shopId]);
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="clock" size={22} />{t('سجل الطلبات')}</h2>
      <span className="muted small">{t('طلبات الحجز اللي جاتلك من احلقلي في آخر 30 يوم.')}</span>
      {rows === null && <div className="empty small" aria-busy="true">{t('لحظة...')}</div>}
      {err && <p className="err">{err}</p>}
      {rows && !rows.length && !err && <div className="empty small">{t('لسه مفيش طلبات.')}</div>}
      {rows?.map((r) => {
        const s = STATUS[r.status] ?? { label: r.status, cls: '' };
        return (
          <article key={r.request_id} className="between" style={{ gap: 8 }}>
            <span className="grid" style={{ gap: 2 }}>
              <b>{r.name}{r.people > 1 ? ` · ${r.people.toLocaleString('ar-EG')} ${t('أفراد')}` : ''}</b>
              <span className="muted small">{when(r.requested_at)}{r.scheduled_at ? ` · ${t('ميعاد')} ${when(r.scheduled_at)}` : ''}</span>
            </span>
            <span className={`pill ${s.cls}`}>{t(s.label)}</span>
          </article>
        );
      })}
      <BlockedCustomers shopId={shopId} />
    </section>
  );
}

type Blocked = { customer_id: string; name: string; no_shows: number; at: string };

/** Customers this shop stopped from booking with it (from a request's «ارفض وامنعه»), with an undo. */
function BlockedCustomers({ shopId }: { shopId: string }) {
  const t = useT();
  const [list, setList] = useState<Blocked[]>([]);
  const load = useCallback(() => { void call<Blocked[]>('shop_blocked_customers', { p_shop: shopId }).then(setList).catch(() => setList([])); }, [shopId]);
  useEffect(() => { load(); }, [load]);
  if (!list.length) return null;
  return (
    <div className="grid gap-2" style={{ marginTop: 8 }}>
      <b className="row"><Icon name="lock" size={18} />{t('زباين ممنوعين يحجزوا عندك')}</b>
      {list.map((b) => (
        <div key={b.customer_id} className="between">
          <span>{b.name}{b.no_shows > 0 ? <span className="muted small"> · {t('مجاش {n} مرة', { n: b.no_shows.toLocaleString('ar-EG') })}</span> : null}</span>
          <button className="btn sm ghost" onClick={() => void call('shop_unblock_customer', { p_shop: shopId, p_customer: b.customer_id }).then(load)}>{t('رجّعه')}</button>
        </div>
      ))}
    </div>
  );
}
