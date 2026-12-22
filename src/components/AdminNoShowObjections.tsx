'use client';
// Booking Rules V4 2.3: customers' objections to a no-show, with what the booking log says about each one.
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm } from '@/components/Dialogs';
import { OBJECTION_REASON } from '@/components/NoShowObjection';
import { call, callOr } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import { fmtCode, uiLocale } from '@/lib/i18n';

type Item = { id: string; reason: string; created_at: string; accepted: boolean | null; decided_by: string | null; shop: string; shop_code: number | null;
  customer: string; people: number; booking_no: number | null; scheduled_at: string | null; booked_at: string; missed_at: string | null;
  actor: 'customer' | 'shop' | 'admin' | 'system' | null; early: boolean | null; arrived: boolean | null; other_missed: number };
const BY: Record<string, string> = { shop: 'المحل سجّل الغياب', admin: 'الإدارة سجّلت الغياب', system: 'النظام سجّل الغياب لوحده', customer: 'النظام سجّل الغياب لوحده' };
const n = (x: number) => x.toLocaleString(uiLocale());
const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });

export default function AdminNoShowObjections({ canDecide }: { canDecide: boolean }) {
  const t = useT();
  const [d, setD] = useState<{ open: number; items: Item[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => callOr<typeof d>('admin_no_show_objections', {}, async () => null).then(setD).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  const decide = async (o: Item, accept: boolean) => {
    if (busy || !await askConfirm(accept ? t('الغياب مش هيتحسب على {name}، وهنبلغه.', { name: o.customer }) : t('الغياب هيفضل محسوب على {name}، وهنبلغه.', { name: o.customer }),
      { title: t(accept ? 'اقبل الاعتراض' : 'ارفض الاعتراض'), ok: t(accept ? 'اقبل' : 'ارفض'), cancel: t('رجوع'), danger: !accept })) return;
    setBusy(true); setErr('');
    try { await call('admin_no_show_decide', { p_booking: o.id, p_accept: accept }); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!d?.items?.length) return err ? <p className="err" role="alert">{t(err)}</p> : null;
  const row = (o: Item) => (
    <article key={o.id} className="admin-shop" data-objection={o.accepted == null ? 'open' : o.accepted ? 'accepted' : 'rejected'}>
      <div className="between wrap"><b>{o.customer} · {o.shop}{o.shop_code != null && <span className="muted small"> #{fmtCode(o.shop_code)}</span>}</b>
        <span className={`pill ${o.accepted == null ? 'warn' : o.accepted ? 'ok' : 'busy'}`}>{t(o.accepted == null ? 'مستني قرار' : o.accepted ? 'اتقبل' : 'اترفض')}</span></div>
      <span>{t('كلام الزبون: {reason}', { reason: t(OBJECTION_REASON[o.reason] ?? o.reason) })}</span>
      <span className="small muted">{o.booking_no != null && <>{t('حجز رقم {n}', { n: n(o.booking_no) })} · </>}{o.scheduled_at ? t('ميعاد: {v0}', { v0: when(o.scheduled_at) }) : t('اتطلب: {v0}', { v0: when(o.booked_at) })}{o.people > 1 && <> · {t('{people} أفراد', { people: n(o.people) })}</>}</span>
      <span className="small">{o.missed_at ? <>{t(BY[o.actor ?? 'system'])} · {when(o.missed_at)}</> : t('الحجز قبل سجل الحالات، فمش معروف مين سجّل الغياب.')}</span>
      {o.early && <span className="small err">{t('اتسجّل قبل الميعاد وفترة السماح.')}</span>}
      {o.arrived && <span className="small err">{t('الزبون كان مسجّل إنه وصل.')}</span>}
      <span className="small muted">{t('غيابات تانية آخر 30 يوم: {n}', { n: n(o.other_missed) })}{o.decided_by && <> · {t('القرار: {name}', { name: o.decided_by })}</>}</span>
      {canDecide && o.accepted == null && <div className="chips">
        <button type="button" className="btn sm" disabled={busy} onClick={() => void decide(o, true)}>{t('اقبل')}</button>
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void decide(o, false)}>{t('ارفض')}</button></div>}
    </article>
  );
  const waiting = d.items.filter((o) => o.accepted == null), decided = d.items.filter((o) => o.accepted != null);
  return (
    <section className="card grid gap-3 quality" aria-label={t('اعتراضات على الغياب')}>
      <h2 className="h3 row"><Icon name="alert" size={22} />{t('اعتراضات على الغياب')} ({n(d.open)})</h2>
      {err && <p className="err" role="alert">{t(err)}</p>}
      {waiting.length ? waiting.map(row) : <p className="muted small">{t('مفيش اعتراضات مستنية.')}</p>}
      {decided.length > 0 && <details><summary>{t('اتراجعت')} ({n(decided.length)})</summary>{decided.map(row)}</details>}
    </section>
  );
}
