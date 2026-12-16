'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import AdminTransferReceipt from '@/components/AdminTransferReceipt';
import { call, sbAvailable, whoami } from '@/lib/sb';
import { askConfirm } from '@/components/Dialogs';

type Pay = { id: string; shop: string; owner_phone: string | null; plan: string; cycle: 'month' | 'year'; egp: number;
  /** extra bookings: the end of the cycle they were ordered for, and whether it already ended */ addon?: { until: string; late: boolean } | null;
  method: 'vodafone_cash' | 'instapay'; payer: string; ref: string | null; submitted_at: string; has_receipt: boolean;
  shop_id: string; owner?: string | null; pay_to?: { number?: string; link?: string; name?: string } | null; note?: string | null;
  temp_until?: string | null; paid_before?: number; refused_before?: number; same_receipt_refused?: boolean; payer_other_shops?: number; same_ref_other?: boolean };
type Summary = { waiting: number; new_today: number; resubmit: number; temp_active: number; temp_ending: number;
  paid_month: number; paid_month_egp: number; refused_month: number };
type Account = { number: string; name?: string; link?: string; vodafone?: boolean; instapay?: boolean };
type Targets = { vodafone?: string; instapay?: string; instapay_link?: string; name?: string; accounts?: Account[] };
type Cfg = { temp_days: number; receipt_keep_days: number; instructions?: string; msg_confirmed?: string; msg_refused?: string };
const METHOD = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي' } as const;

/**
 * Admin, real database: احلقلي's payment numbers, and barbers'
 * subscription payments waiting for confirmation (check the money arrived, then confirm or reject).
 */
/** `home`: on the admin home only the payments waiting for a decision, and nothing when none waits. */
export default function AdminPayments({ home = false, reviewOnly = false, onChanged }: { home?: boolean; reviewOnly?: boolean; onChanged?: () => void }) {
  const tr = useT();
  const [ok, setOk] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Pay[]>([]);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [sum, setSum] = useState<Summary | null>(null);
  const [accts, setAccts] = useState<Account[]>([]);
  const setAcct = (i: number, x: Partial<Account>) => setAccts((l) => l.map((a, j) => (j === i ? { ...a, ...x } : a)));
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const setC = (x: Partial<Cfg>) => setCfg((c) => (c ? { ...c, ...x } : c));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const me = await whoami();
      if (!me?.is_admin) { setOk(false); return; }
      if (home || reviewOnly) {
        setRows(await call<Pay[]>('admin_pending_payments'));
        setOk(true);
        return;
      }
      setOk(true);
      const [p, tg, sm, c] = await Promise.all([
        call<Pay[]>('admin_pending_payments'), call<Targets>('pay_targets'), call<Summary>('admin_payment_summary').catch(() => { setMsg(tr('ماقدرناش نحمّل ملخص المدفوعات. حدّث الصفحة.')); return null; }),
        call<Cfg>('admin_manual_pay').catch(() => { setMsg(tr('ماقدرناش نحمّل إعدادات الدفع اليدوي. حدّث الصفحة.')); return null; }),
      ]);
      setRows(p); setSum(sm); setCfg(c); setAccts(tg.accounts?.length ? tg.accounts : [{ number: '', vodafone: true, instapay: true }]);
    } catch (e) { setMsg((e as Error).message); }
  }, [tr, home, reviewOnly]);
  useEffect(() => { if (sbAvailable) void load(); }, [load]);
  if (!sbAvailable || ok === false) return null;
  if (ok !== true) return msg ? <p className="err" role="alert">{msg}</p> : null;
  if (home) return (
    <a href="#payments?view=waiting" data-kpi="waiting-amount" className={`kpi${rows.length ? ' warn' : ''}`}>
      <Icon name="wallet" size={22} />
      <b className="num">{rows.reduce((total, row) => total + Number(row.egp), 0).toLocaleString(uiLocale())} {tr('جنيه')}</b>
      <span>{tr('دفعة مستنية تأكيد')} · {rows.length.toLocaleString(uiLocale())}</span>
      <small className="muted">{tr('مراجعة المدفوعات')} · {tr('كل الوقت')}</small>
    </a>
  );

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); setMsg(done); await load(); onChanged?.(); } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4 row"><Icon name="wallet" size={20} /> {tr(home ? 'دفعات مستنياك' : 'مراجعة المدفوعات')}</h2>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {sum && !home && !reviewOnly && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([['مستنية مراجعة', sum.waiting], ['جديدة آخر 24 ساعة', sum.new_today], ['مطلوب صورة أوضح', sum.resubmit],
            ['مفتوحة مؤقتًا', sum.temp_active], ['مؤقت بيخلص خلال يومين', sum.temp_ending], ['اتأكدت الشهر ده', sum.paid_month],
            ['جنيه اتأكد الشهر ده', sum.paid_month_egp], ['اترفضت الشهر ده', sum.refused_month]] as const).map(([k, v]) => (
            <div key={k} className="card grid gap-0.5"><b className="num">{v.toLocaleString(uiLocale())}</b><span className="small muted">{tr(k)}</span></div>
          ))}
        </div>
      )}

      <section className="grid gap-2">
        <b>{tr('دفعات مستنية تأكيد (')}{rows.length})</b>
        {rows.length ? rows.map((r) => (
          <div key={r.id} className="card grid gap-1.5">
            <div className="between"><b>{r.shop}</b><b className="num">{r.egp.toLocaleString(uiLocale())} {tr('جنيه')}</b></div>
            <span className="small">{r.plan} · {r.addon ? tr('لحد {date}', { date: new Date(r.addon.until).toLocaleDateString(uiLocale(), { timeZone: 'Africa/Cairo' }) }) : r.cycle === 'month' ? tr('شهر') : tr('سنة')} · {tr(METHOD[r.method])}</span>
            {r.addon?.late && <p className="note warn" role="status"><Icon name="alert" size={18} /><span>{tr('دورة الحجوزات دي خلصت، فمينفعش تتأكد. ارفض الدفعة ورجّع الفلوس لو وصلت.')}</span></p>}
            <span className="small">{tr('حوّل من:')} <b dir="ltr">{r.payer}</b>{r.ref ? <> {tr('· رقم العملية:')} <b dir="ltr">{r.ref}</b></> : tr(' · من غير رقم عملية')}</span>
            {r.owner && <span className="small">{tr('صاحب المحل:')} {r.owner}</span>}
            {r.owner_phone && <a className="small underline num" dir="ltr" href={`tel:${r.owner_phone}`}>{r.owner_phone}</a>}
            {r.pay_to?.number && <span className="small">{tr('اتحوّل على:')} <b dir="ltr">{r.pay_to.number}</b>{r.pay_to.name ? ` · ${r.pay_to.name}` : ''}</span>}
            <span className="small muted">{tr('دفعات اتأكدت قبل كده: {a} · اترفضت: {b}', { a: String(r.paid_before ?? 0), b: String(r.refused_before ?? 0) })}</span>
            {r.temp_until && <span className="small"><Icon name="clock" size={14} /> {tr('مفتوح مؤقتًا لحد')} {new Date(r.temp_until).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo' })}</span>}
            {r.same_receipt_refused && <span className="small err">{tr('نفس صورة التحويل اتبعتت لطلب تاني قبل كده.')}</span>}
            {r.same_ref_other && <span className="small err">{tr('نفس رقم العملية متسجّل على طلب تاني. اتأكد قبل ما تقبل.')}</span>}
            {(r.payer_other_shops ?? 0) > 0 && <span className="small err">{tr('نفس رقم المحوّل دفع لمحلات تانية: {v}', { v: String(r.payer_other_shops) })}</span>}
            <p className="small muted">{tr('قبل التأكيد: اتأكد إن المبلغ وصل فعلًا على حساب الاستلام. صورة التحويل لوحدها مش دليل.')}</p>
            <span className="muted small">{tr('اتبعت')} {new Date(r.submitted_at).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo' })}</span>
            {r.has_receipt ? <AdminTransferReceipt invoice={r.id} />
              : <span className="muted small">{tr('دفعة قديمة من غير صورة تحويل.')}</span>}
            <div className="actions two">
              <button className="btn sm ok" disabled={busy || !!r.addon?.late} onClick={() => run(async () => { await call('admin_confirm_payment', { p_invoice: r.id, p_ok: true }); }, r.addon ? tr('اتأكدت دفعة «{shop}» والحجوزات اتضافت.', { shop: r.shop }) : tr('اتأكدت دفعة «{shop}» والباقة اشتغلت.', { shop: r.shop }))}>{tr('الفلوس وصلت · فعّل')}</button>
              <button className="btn sm danger" disabled={busy} onClick={() => void (async () => {
                if (!await askConfirm(tr('ترفض دفعة «{shop}»؟ صاحب المحل هيتبلغ بالسبب.', { shop: r.shop }), { title: tr('ارفض الدفعة'), ok: tr('ارفض'), cancel: tr('إلغاء') })) return;
                await run(async () => { await call('admin_confirm_payment', { p_invoice: r.id, p_ok: false, p_reason: reason[r.id] ?? '' }); }, tr('اترفضت واتبلغ صاحب المحل.'));
              })()}>{tr('ما وصلتش · ارفض')}</button>
            </div>
            <input className="input" placeholder={tr('سبب الرفض أو المطلوب من الحلاق')} aria-label={tr('سبب الرفض أو المطلوب من الحلاق')} maxLength={200} value={reason[r.id] ?? ''} onChange={(e) => setReason((x) => ({ ...x, [r.id]: e.target.value }))} />
            <div className="row flex-wrap">
              <button className="btn sm ghost" disabled={busy || !(reason[r.id] ?? '').trim()} onClick={() => run(async () => { await call('admin_payment_resubmit', { p_invoice: r.id, p_reason: reason[r.id] }); }, tr('اتبعت للحلاق يبعت التحويل تاني.'))}>{tr('اطلب صورة أوضح')}</button>
              {r.temp_until && <button className="btn sm ghost danger" disabled={busy || !(reason[r.id] ?? '').trim()} onClick={() => void (async () => {
                if (!await askConfirm(tr('تقفل الأيام المؤقتة لـ«{shop}»؟ المحل هيختفي من البحث لحد ما الدفعة تتأكد.', { shop: r.shop }), { title: tr('اقفل الفتح المؤقت'), ok: tr('اقفل'), cancel: tr('إلغاء') })) return;
                await run(async () => { await call('admin_end_temp', { p_shop: r.shop_id, p_reason: reason[r.id] }); }, tr('الفتح المؤقت اتقفل.'));
              })()}>{tr('اقفل الفتح المؤقت')}</button>}
            </div>
            <label className="field"><span className="small muted">{tr('ملاحظة داخلية (للإدارة بس)')}</span>
              <textarea className="input" rows={2} maxLength={500} value={note[r.id] ?? r.note ?? ''} onChange={(e) => setNote((x) => ({ ...x, [r.id]: e.target.value }))} /></label>
            <button className="btn sm ghost" disabled={busy || note[r.id] == null} onClick={() => run(() => call('admin_payment_note', { p_invoice: r.id, p_note: note[r.id] ?? '' }), tr('اتحفظت الملاحظة.'))}>{tr('احفظ الملاحظة')}</button>
          </div>
        )) : <span className="muted small">{tr('مفيش دفعات مستنية.')}</span>}
      </section>

      {!home && !reviewOnly && <section className="grid gap-2">
        <b>{tr('أرقام الدفع اللي بتظهر للحلاقين')}</b>
        <span className="small muted">{tr('كل رقم تقدر تحط عليه فودافون كاش أو إنستاباي أو الاتنين. الحلاق بيختار هيحوّل على أنهي رقم.')}</span>
        {accts.map((a, i) => (
          <div key={i} className="card grid gap-2">
            <label className="field"><span className="small muted">{tr('الرقم أو عنوان إنستاباي')}</span>
              <input className="input" dir="ltr" value={a.number} maxLength={70} onChange={(e) => setAcct(i, { number: e.target.value })} placeholder="01xxxxxxxxx" /></label>
            <div className="row flex-wrap gap-3">
              <label className="row gap-1"><input type="checkbox" checked={!!a.vodafone} onChange={(e) => setAcct(i, { vodafone: e.target.checked })} />{tr('فودافون كاش')}</label>
              <label className="row gap-1"><input type="checkbox" checked={!!a.instapay} onChange={(e) => setAcct(i, { instapay: e.target.checked })} />{tr('إنستاباي')}</label>
            </div>
            {a.instapay && <label className="field"><span className="small muted">{tr('لينك الدفع من إنستاباي (اختياري)')}</span>
              <input className="input" dir="ltr" value={a.link ?? ''} onChange={(e) => setAcct(i, { link: e.target.value })} placeholder="https://ipn.eg/..." /></label>}
            <label className="field"><span className="small muted">{tr('الاسم اللي هيظهر للحلاق (اختياري)')}</span>
              <input className="input" value={a.name ?? ''} maxLength={60} onChange={(e) => setAcct(i, { name: e.target.value })} /></label>
            {accts.length > 1 && <button className="btn sm ghost danger" onClick={() => setAccts((l) => l.filter((_, j) => j !== i))}>{tr('شيل الرقم ده')}</button>}
          </div>
        ))}
        <div className="row flex-wrap">
          {accts.length < 6 && <button className="btn sm ghost" onClick={() => setAccts((l) => [...l, { number: '', vodafone: true, instapay: true }])}><Icon name="plus" size={16} />{tr('ضيف رقم')}</button>}
          <button className="btn sm" disabled={busy} onClick={() => run(() => call('admin_set_pay_accounts', { p_accounts: accts.map((a) => ({ ...a, number: a.number.trim(), link: a.instapay ? a.link : undefined })) }), tr('اتحفظت أرقام الدفع.'))}>{tr('احفظ أرقام الدفع')}</button>
        </div>
      </section>}

      {cfg && !home && !reviewOnly && <section className="grid gap-2">
        <b>{tr('إعدادات الدفع اليدوي')}</b>
        <label className="field"><span className="small muted">{tr('أيام الفتح المؤقت بعد ما الحلاق يبعت التحويل (مرة واحدة لكل محل)')}</span>
          <input className="input num" type="number" inputMode="numeric" min={1} max={14} value={cfg.temp_days} onChange={(e) => setC({ temp_days: Number(e.target.value) })} /></label>
        <label className="field"><span className="small muted">{tr('تعليمات الدفع اللي بتظهر للحلاق (اختياري)')}</span>
          <textarea className="input" rows={3} maxLength={1000} value={cfg.instructions ?? ''} onChange={(e) => setC({ instructions: e.target.value })} /></label>
        <label className="field"><span className="small muted">{tr('رسالة تأكيد الدفع (فاضية = الرسالة العادية)')}</span>
          <input className="input" maxLength={300} value={cfg.msg_confirmed ?? ''} placeholder={tr('باقتك اتفعلت.')} onChange={(e) => setC({ msg_confirmed: e.target.value })} /></label>
        <label className="field"><span className="small muted">{tr('رسالة الرفض لما مفيش سبب (فاضية = الرسالة العادية)')}</span>
          <input className="input" maxLength={300} value={cfg.msg_refused ?? ''} placeholder={tr('الفلوس ما وصلتش. راجع التحويل وابعت تاني، أو كلّم الدعم.')} onChange={(e) => setC({ msg_refused: e.target.value })} /></label>
        <label className="field"><span className="small muted">{tr('نحتفظ بصور التحويل كام يوم بعد المراجعة (90 لـ 1825)')}</span>
          <input className="input num" type="number" inputMode="numeric" min={90} max={1825} value={cfg.receipt_keep_days} onChange={(e) => setC({ receipt_keep_days: Number(e.target.value) })} /></label>
        <span className="small muted">{tr('بعد المدة دي الصورة بتتمسح لوحدها، وبتفضل بصمتها عشان نفس الصورة ما تدفعش طلب تاني. الطلبات اللي لسه مستنية ما بتتمسحش.')}</span>
        <button className="btn sm" disabled={busy} onClick={() => run(() => call('admin_set_manual_pay', { p: cfg }), tr('اتحفظت إعدادات الدفع.'))}>{tr('احفظ إعدادات الدفع')}</button>
      </section>}

    </div>
  );
}
