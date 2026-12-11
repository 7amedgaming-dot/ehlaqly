'use client';
import { useCallback, useEffect, useState } from 'react';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

type Settings = {
  chat: boolean; reminders: boolean; offsets: number[]; chat_hours: number;
  texts: Record<string, string>; quick_customer: string[]; quick_barber: string[];
};
type Stats = { days: number; messages: number; images: number; chats: number; on_way: number; arrived: number; late: number;
  reminders: Record<string, number>; reports_open: number };
type Reminder = { id: number; status: string; reason: string | null; audience: string; offset_min: number; due_at: string;
  slot_at: string; sent_at: string | null; attempts: number; shop: string; booking_no: number | null };

const TEXTS: [string, string][] = [
  ['c1_title', 'الزبون: التذكير الأول (عنوان)'], ['c1_body', 'الزبون: التذكير الأول (النص)'],
  ['c2_title', 'الزبون: التذكير التاني (عنوان)'], ['c2_body', 'الزبون: التذكير التاني (النص)'],
  ['b1_title', 'الحلاق: التذكير الأول (عنوان)'], ['b1_body', 'الحلاق: التذكير الأول (النص)'],
  ['b2_title', 'الحلاق: التذكير التاني (عنوان)'], ['b2_body', 'الحلاق: التذكير التاني (النص)'],
  ['b2_move', 'آخر جملة لو الزبون لسه ماقالش إنه في الطريق'], ['b2_move_on_way', 'آخر جملة لو الزبون في الطريق'],
  ['on_way_title', '«في الطريق» (عنوان)'], ['on_way_body', '«في الطريق» (النص)'],
  ['arrived_title', '«وصل» (عنوان)'], ['arrived_body', '«وصل» (النص)'],
  ['chat_customer_title', 'عنوان رسالة للزبون'], ['chat_staff_title', 'عنوان رسالة للمحل'],
];
const STATUS: Record<string, string> = { scheduled: 'متجدول', sent: 'اتبعت', cancelled: 'اتلغى', failed: 'فشل' };

/** Admin: booking chat and reminders: switches, offsets, texts, quick replies, the chat window, numbers and the reminder log. */
export default function AdminBookingComms({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const [s, setS] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [log, setLog] = useState<Reminder[]>([]);
  const [filter, setFilter] = useState<string>('');
  const [more, setMore] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadLog = useCallback(async (before?: number) => {
    const reply = await call<Reminder[]>('admin_booking_reminders', { p_status: filter || null, p_before: before ?? null });
    const rows = Array.isArray(reply) ? reply : [];
    setLog((l) => before ? [...l, ...rows] : rows); setMore(rows.length === 50);
  }, [filter]);
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([call<Settings>('admin_booking_comms'), call<Stats>('admin_booking_comms_stats', { p_days: 7 })]);
      // Keep only well-formed replies: a malformed one must not crash the bookings tab this panel shares.
      setS(a && Array.isArray(a.offsets) ? { ...a, texts: a.texts ?? {}, quick_customer: a.quick_customer ?? [], quick_barber: a.quick_barber ?? [] } : null);
      setStats(b && !Array.isArray(b) ? { ...b, reminders: b.reminders ?? {} } : null);
      await loadLog();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  }, [loadLog]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!s) return;
    setBusy(true); setMsg(null);
    try {
      setS(await call<Settings>('admin_booking_comms_set', { p: { ...s, quick_customer: s.quick_customer.filter(Boolean), quick_barber: s.quick_barber.filter(Boolean) } }));
      setMsg({ ok: true, t: t('اتحفظ. الحجوزات الجاية اتظبطت على المواعيد الجديدة.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const retry = async (id: number) => {
    try { await call('admin_booking_reminder_retry', { p_id: id }); await loadLog(); setMsg({ ok: true, t: t('التذكير هيتبعت في الدقيقة الجاية.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const when = (iso: string | null) => iso ? new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) : '—';

  return <section className="card grid gap-3" aria-labelledby="comms-h">
    <h2 className="h3" id="comms-h">{t('رسايل الحجز والتذكيرات')}</h2>
    {msg && <p className={msg.ok ? 'note' : 'err'} role="status">{msg.t}</p>}
    {stats && <div className="chips" aria-label={t('آخر {v0} أيام', { v0: stats.days })}>
      <span className="pill">{t('رسايل')}: <b className="num">{stats.messages}</b></span>
      <span className="pill">{t('محادثات')}: <b className="num">{stats.chats}</b></span>
      <span className="pill">{t('صور')}: <b className="num">{stats.images}</b></span>
      <span className="pill">{t('في الطريق')}: <b className="num">{stats.on_way}</b></span>
      <span className="pill">{t('وصل المحل')}: <b className="num">{stats.arrived}</b></span>
      <span className="pill">{t('هيتأخر')}: <b className="num">{stats.late}</b></span>
      {Object.entries(stats.reminders).map(([k, n]) => <span key={k} className={`pill${k === 'failed' ? ' warn' : ''}`}>{t('تذكيرات')} {t(STATUS[k] ?? k)}: <b className="num">{n}</b></span>)}
      <span className={`pill${stats.reports_open ? ' warn' : ''}`}>{t('بلاغات مفتوحة')}: <b className="num">{stats.reports_open}</b></span>
    </div>}
    {s && <fieldset className="grid gap-2" disabled={!canEdit || busy}>
      <label className="row"><input type="checkbox" checked={s.chat} onChange={(e) => setS({ ...s, chat: e.target.checked })} />{t('الشات بين الزبون والمحل شغال')}</label>
      <label className="row"><input type="checkbox" checked={s.reminders} onChange={(e) => setS({ ...s, reminders: e.target.checked })} />{t('التذكيرات قبل الميعاد شغالة')}</label>
      <label className="grid gap-1"><span>{t('مواعيد التذكير بالدقايق قبل الميعاد (رقم أو رقمين)')}</span>
        <input className="input" dir="ltr" value={s.offsets.join(', ')} onChange={(e) => setS({ ...s, offsets: e.target.value.split(/[,،\s]+/).filter(Boolean).map(Number) })} /></label>
      <label className="grid gap-1"><span>{t('الشات يفضل مفتوح كام ساعة بعد ما الحجز يخلص')}</span>
        <input className="input" type="number" min={1} max={168} value={s.chat_hours} onChange={(e) => setS({ ...s, chat_hours: Number(e.target.value) })} /></label>
      <details><summary>{t('نصوص الإشعارات')}</summary>
        <p className="muted small">{t('تقدر تستخدم {shop} و{name} و{no} و{move}.')}</p>
        {TEXTS.map(([k, label]) => <label key={k} className="grid gap-1"><span className="small">{t(label)}</span>
          <input className="input" dir="auto" maxLength={300} value={s.texts[k] ?? ''} onChange={(e) => setS({ ...s, texts: { ...s.texts, [k]: e.target.value } })} /></label>)}
      </details>
      <details><summary>{t('الردود السريعة')}</summary>
        <label className="grid gap-1"><span className="small">{t('الزبون (رد في كل سطر)')}</span>
          <textarea className="input" rows={5} dir="auto" value={s.quick_customer.join('\n')} onChange={(e) => setS({ ...s, quick_customer: e.target.value.split('\n') })} /></label>
        <label className="grid gap-1"><span className="small">{t('المحل (رد في كل سطر)')}</span>
          <textarea className="input" rows={5} dir="auto" value={s.quick_barber.join('\n')} onChange={(e) => setS({ ...s, quick_barber: e.target.value.split('\n') })} /></label>
        <p className="muted small">{t('«أنا في الطريق» و«وصلت المحل» و«هتأخر» و«إرسال موقع المحل» بيظهروا لوحدهم.')}</p>
      </details>
      {canEdit && <button type="button" className="btn" onClick={() => void save()}>{t('احفظ')}</button>}
    </fieldset>}
    <div className="between"><h3 className="h4">{t('سجل التذكيرات')}</h3>
      <select className="input sm" style={{ width: 'auto' }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('الحالة')}>
        <option value="">{t('الكل')}</option>
        {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
      </select></div>
    {!log.length && <p className="muted small">{t('مفيش تذكيرات.')}</p>}
    <ul className="grid gap-1" style={{ listStyle: 'none', padding: 0 }}>
      {log.map((r) => <li key={r.id} className="admin-shop between">
        <span className="small">
          <b>{t(r.shop)}</b>{r.booking_no != null && <> · {t('حجز رقم')} <span className="num">{r.booking_no}</span></>}
          {' · '}{t(r.audience === 'customer' ? 'للزبون' : 'للمحل')} · {t('قبل {v0} دقيقة', { v0: r.offset_min })}
          <br /><span className="muted">{t('المعاد')} {when(r.slot_at)} · {t('يتبعت')} {when(r.due_at)}{r.sent_at && <> · {t('اتبعت')} {when(r.sent_at)}</>}</span>
        </span>
        <span className="row">
          <span className={`pill${r.status === 'failed' ? ' warn' : r.status === 'sent' ? ' ok' : ''}`} title={r.reason ?? ''}>{t(STATUS[r.status] ?? r.status)}{r.reason ? ` · ${r.reason}` : ''}</span>
          {canEdit && r.status === 'failed' && <button type="button" className="btn sm ghost" onClick={() => void retry(r.id)}>{t('ابعته تاني')}</button>}
        </span>
      </li>)}
    </ul>
    {more && <button type="button" className="btn sm ghost" onClick={() => void loadLog(log[log.length - 1]?.id)}>{t('أقدم')}</button>}
  </section>;
}
