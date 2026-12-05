'use client';
import { uiLocale } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';
import { roleLabel, type ShopRole } from '@/lib/shop-roles';

type Row = { id: number; at: string; actor_role: ShopRole | null; actor_name: string | null; action: string; entity: string;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string };

/** What each logged action is called on the screen (table.op from audit_row, or an RPC's own action). */
const ACTION: Record<string, string> = {
  'chairs.insert': 'ضاف حد للفريق', 'chairs.update': 'غيّر في الفريق', 'chairs.delete': 'شال حد من الفريق',
  'acc_shifts.insert': 'فتح وردية', 'acc_shifts.update': 'عدّل وردية',
  'shop_customers.update': 'عدّل بيانات زبون', 'shop_customers.delete': 'شال زبون',
  'receipts.update': 'لغى فاتورة', 'acc_ledger.update': 'لغى حركة فلوس',
  'acc_staff.insert': 'حدد مرتب حد', 'acc_staff.update': 'غيّر مرتب حد', 'shops.update': 'غيّر بيانات المحل',
  'shop_custom_roles.insert': 'عمل دور مخصص', 'shop_custom_roles.update': 'عدّل دور مخصص', 'shop_custom_roles.delete': 'شال دور مخصص',
};
/** Fields worth showing in a change, and only when they changed. */
const SKIP = new Set(['id', 'shop_id', 'created_at', 'updated_at', 'position', 'status', 'ticket_id', 'ends_at', 'grace_until']);
function changes(b: Row['before'], a: Row['after']): string[] {
  if (!b || !a) return [];
  return Object.keys(a).filter((k) => !SKIP.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .slice(0, 6).map((k) => `${k}: ${fmt(b[k])} ← ${fmt(a[k])}`);
}
const fmt = (v: unknown) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 40);

/** سجل العمليات (R26.4): owner, manager and accountant read who changed what, newest first. Nothing here edits it. */
export default function AuditLog({ shopId }: { shopId: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const load = useCallback(async (before: number | null) => {
    try {
      const r = await call<Row[]>('shop_audit_log', { p_shop: shopId, p_before: before, p_limit: 50 });
      setRows((x) => (before && x ? [...x, ...r] : r)); setMore(r.length === 50); setErr(null);
    } catch (e) { setErr((e as Error).message); setRows((x) => x ?? []); }
  }, [shopId]);
  useEffect(() => { void load(null); }, [load]);
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="shield" size={22} />{t('سجل العمليات')}</h2>
      <span className="muted small">{t('كل تعديل مهم بيتسجل هنا: مين، إمتى، وكان إيه وبقى إيه. محدش يقدر يعدّله أو يمسحه.')}</span>
      {err && <p className="err" role="alert">{err}</p>}
      {!rows ? <Loading /> : !rows.length ? <div className="empty">{t('لسه مفيش عمليات متسجلة.')}</div> : (
        <ul className="grid gap-2">
          {rows.map((r) => (
            <li key={r.id} className="team-row">
              <div className="between"><b>{t(ACTION[r.action] ?? r.action)}</b>
                <span className="small muted num">{new Date(r.at).toLocaleString(uiLocale(), { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span></div>
              <span className="small">{r.actor_name ?? t('النظام')}{r.actor_role ? ` · ${t(roleLabel(r.actor_role))}` : ''}</span>
              {r.reason && <span className="small muted">{r.reason}</span>}
              {changes(r.before, r.after).map((c) => <span key={c} className="small muted num" dir="ltr" style={{ textAlign: 'end' }}>{c}</span>)}
            </li>
          ))}
        </ul>
      )}
      {rows && rows.length > 0 && more && <button className="btn ghost sm" onClick={() => void load(rows[rows.length - 1].id)}>{t('أقدم')}</button>}
    </section>
  );
}
