'use client';
// Admin 4.0 (4.8أ): what needs attention, by fixed rules over the real numbers (admin_alerts). Each one says the fact, the
// days it covers and what to do about it. It changes nothing by itself.
import { useCallback, useEffect, useState } from 'react';
import { ReportWait } from '@/components/AdminHomeReport';
import { GOAL_LABELS } from '@/components/AdminGoals';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

type Item = { key: string; level: 1 | 2 | 3; value: number; base: number | null; detail: string[] | null; assignee: string | null; assignee_name: string | null;
  note: string; closed: boolean; closed_until: string | null };
const LEVELS = { 1: ['معلومة', 'app'], 2: ['تحذير', 'warn'], 3: ['خطر', 'busy'] } as const;
const DAYS7 = 'آخر 7 أيام كاملة، مقارنة باللي قبلهم';
/** title, fact, days covered, what to do, where */
const RULES: Record<string, readonly [string, string, string, string, string]> = {
  signups_down: ['التسجيلات قلّت', '{n} تسجيل، بعد {b}', DAYS7, 'راجع زيارات الموقع والمصادر: الزيارات قلّت ولا الناس بتقف قبل ما تسجّل؟', '#admin-visits'],
  bookings_down: ['الحجوزات قلّت', '{n} طلب، بعد {b}', DAYS7, 'راجع جودة الحجوزات: محلات مابتردش ولا الطلب نفسه قلّ؟', '#bookings'],
  codes_failed: ['أكواد تحقق مابتتبعتش', '{n} كود فشل من {b}', 'النهارده وامبارح', 'راجع رصيد BeOn وحالته. الزبون الجديد مش بيعرف يسجّل من غير الكود.', '#admin-codes'],
  codes_unused: ['ناس كتير بتطلب الكود وماتكملش', '{n} كود اتأكد من {b}', 'آخر 7 أيام كاملة', 'جرّب التسجيل بنفسك: الكود بيوصل بسرعة ولا لأ؟', '#admin-codes'],
  push_failed: ['إشعارات بتفشل', '{n} إشعار فشل من {b}', 'آخر 24 ساعة', 'راجع المهام المجدولة ومفاتيح الإشعارات في «التكاملات».', '#integrations'],
  db_size: ['قاعدة البيانات قربت تتملي', '{n} ميجا من {b}', 'دلوقتي', 'جهّز قرار الترقية لباقة Supabase Pro. الترقية بفلوس ومحتاجة موافقتك.', '#integrations'],
  payments_late: ['مدفوعات متأخرة في التأكيد', '{n} دفعة عدّى عليها 24 ساعة', 'دلوقتي', 'راجع الإيصال وأكّد أو ارفض. الحلاق دفع ومستني.', '#payments?view=waiting'],
  support_late: ['طلبات دعم من غير رد', '{n} طلب عدّى عليه 24 ساعة', 'دلوقتي', 'ردّ على الأقدم الأول.', '#help'],
  complaints_repeat: ['شكاوى بتتكرر في نفس الموضوع', '{n} طلب دعم في: {list}', 'آخر 7 أيام', 'اقرا الطلبات دي مع بعض. غالبًا مشكلة واحدة تتحل مرة واحدة.', '#help'],
  plans_ending: ['اشتراكات قربت تخلص', '{n} محل مدته بتخلص', '7 أيام جاية', 'كلّم المحلات دي قبل ما مدتها تخلص.', '#crm'],
  shops_idle: ['محلات مابتستخدمش احلقلي', '{n} محل من {b} من غير حجز ولا فاتورة', 'آخر 14 يوم، للمحلات الأقدم من 14 يوم', 'ابدأ بقايمة «صحة المحلات» واتصل بالأضعف.', '#crm?view=health'],
  areas_empty: ['مناطق من غير محلات', '{n} منطقة: {list}', 'دلوقتي', 'وجّه السيلز للمناطق دي.', '#map'],
  expenses_high: ['المصروفات قربت من الحد', '{n} جنيه من حد {b}', 'الشهر ده', 'راجع أكبر بنود المصروفات في «المالية».', '#books'],
  goals_behind: ['أهداف الشهر متأخرة', '{n} هدف: {list}', 'توقع بنفس سرعة الشهر ده لحد دلوقتي', 'شوف الأهداف المتأخرة وقرّر تزوّد الشغل أو تعدّل الهدف.', '#admin-goals'],
};
const CATEGORIES: Record<string, string> = { account: 'الحساب', booking: 'الحجز', payment: 'الدفع', shop: 'المحل', technical: 'مشكلة تقنية' };
const n = (x: number) => x.toLocaleString(uiLocale(), { maximumFractionDigits: 0 });
const day = (x: string) => new Date(x).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });

export default function AdminAlerts() {
  const t = useT();
  const [d, setD] = useState<{ checked_at: string; items: Item[] } | null | undefined>();
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const load = useCallback(() => call<{ checked_at: string; items: Item[] }>('admin_alerts').then((r) => setD(Array.isArray(r?.items) ? r : null)).catch(() => setD(null)), []);
  useEffect(() => { void load(); void call<{ id: string; name: string }[]>('admin_crm_staff').then((r) => { if (Array.isArray(r)) setStaff(r); }).catch(() => { /* no list: nobody to choose */ }); }, [load]);
  const items = d?.items.filter((x) => RULES[x.key]) ?? [];
  const open = items.filter((x) => !x.closed), closed = items.filter((x) => x.closed);
  const row = (x: Item) => <AlertRow key={x.key} x={x} staff={staff} onSaved={load} />;
  return (
    <section className="card grid gap-3" aria-label={t('محتاج انتباهك')}>
      <b>{t('محتاج انتباهك')}</b>
      {!d ? <ReportWait failed={d === null} /> : <>
        {!open.length && <p className="muted small">{t('مفيش مشكلة ظاهرة في الأرقام دلوقتي.')}</p>}
        {open.map(row)}
        {closed.length > 0 && <details><summary style={{ cursor: 'pointer', minHeight: 44, alignContent: 'center' }}>{t('مقفولة ({n})', { n: n(closed.length) })}</summary><div className="grid gap-3">{closed.map(row)}</div></details>}
        <small className="muted">{t('قواعد ثابتة على أرقام احلقلي. توقف الموقع وفشل النشر بيتابعوا من')} <a href="#integrations">{t('التكاملات')}</a>.</small>
      </>}
    </section>
  );
}

function AlertRow({ x, staff, onSaved }: { x: Item; staff: { id: string; name: string }[]; onSaved: () => Promise<void> }) {
  const t = useT();
  const [who, setWho] = useState(x.assignee ?? '');
  const [note, setNote] = useState(x.note);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [title, fact, days, todo, href] = RULES[x.key];
  const [level, look] = LEVELS[x.level];
  const names = (x.detail ?? []).map((k) => t(x.key === 'goals_behind' ? GOAL_LABELS[k] ?? k : x.key === 'complaints_repeat' ? CATEGORIES[k] ?? k : k));
  const list = names.slice(0, 5).join(t('، ')) + (names.length > 5 ? '…' : '');
  const save = async (closed: boolean) => {
    setBusy(true); setMsg(null);
    try { await call('admin_alert_save', { p_key: x.key, p_assignee: who || null, p_note: note, p_closed: closed }); setMsg({ ok: true, t: 'اتحفظ.' }); await onSaved(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-1" role="group" aria-label={t(title)} data-alert={x.key} style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <div className="between wrap"><b>{t(title)}</b><span className={`pill ${look}`}>{t(level)}</span></div>
      <span>{t(fact, { n: n(x.value), b: n(x.base ?? 0), list })}</span>
      <small className="muted">{t(days)}</small>
      <span className="small">{t('اقتراح:')} {t(todo)}</span>
      <a className="btn sm ghost" style={{ width: 'auto', justifySelf: 'start' }} href={href}>{t('افتح')}</a>
      {x.closed && x.closed_until && <small className="muted">{t('مقفول لحد {day}، أو لو المشكلة زادت.', { day: day(x.closed_until) })}</small>}
      <details>
        <summary style={{ cursor: 'pointer', minHeight: 44, alignContent: 'center' }}>{x.assignee_name ? t('المسؤول: {name}', { name: x.assignee_name }) : t('من غير مسؤول')}</summary>
        <div className="grid gap-2">
          <select className="input sm" aria-label={t('المسؤول')} value={who} onChange={(e) => { setWho(e.target.value); setMsg(null); }}>
            <option value="">{t('من غير مسؤول')}</option>
            {x.assignee && !staff.some((s) => s.id === x.assignee) && <option value={x.assignee}>{x.assignee_name ?? '—'}</option>}
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input className="input sm" aria-label={t('ملاحظة')} placeholder={t('ملاحظة')} maxLength={300} value={note} onChange={(e) => { setNote(e.target.value); setMsg(null); }} />
          <div className="chips"><button type="button" className="btn sm" disabled={busy} onClick={() => void save(x.closed)}>{t('احفظ')}</button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void save(!x.closed)}>{x.closed ? t('افتحه تاني') : t('اقفله 7 أيام')}</button></div>
        </div>
      </details>
      {msg && <p className={msg.ok ? 'note' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{t(msg.t)}</span></p>}
    </div>
  );
}
