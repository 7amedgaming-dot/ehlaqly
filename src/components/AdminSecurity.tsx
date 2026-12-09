'use client';
import { useT } from '@/components/PrefsProvider';

import { useCallback, useEffect, useState } from 'react';
import { call, sb } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import AdminFlags from '@/components/AdminFlags';
import { askText } from '@/components/Dialogs';
import { can, ROLE_LABEL, type BuiltinPlatformRole, type PlatformMe, type PlatformPerm, type PlatformRole } from '@/lib/platform';

/**
 * Admin security (phase 15): two-step sign-in (Supabase MFA, an authenticator app code), the platform team
 * and their roles, the «2FA required for everyone» switch, and the audit log. The database decides
 * everything (platform_can, platform_aal_ok); this screen only asks for the code and shows the answers.
 */

const digits6 = (v: string) => v.replace(/\D/g, '').slice(0, 6);

/** Enter a code from the authenticator app for this session (aal2). Enrolls the app first when there is none. */
export function MfaCode({ onDone, title }: { onDone: () => void; title: string }) {
  const t = useT();
  const [factor, setFactor] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data, error } = await sb().auth.mfa.listFactors();
      if (error) { setMsg(t('مقدرناش نقرا إعدادات التحقق. جرّب تاني.')); return; }
      const ready = data.totp.find((f) => f.status === 'verified');
      if (ready) { setFactor(ready.id); return; }
      // a half-made factor from an earlier try is removed so a fresh code can be scanned
      for (const f of data.all.filter((x) => x.status !== 'verified')) await sb().auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
      const e = await sb().auth.mfa.enroll({ factorType: 'totp', friendlyName: `ehlaqly-admin-${Date.now()}` });
      if (e.error || !e.data) { setMsg(t('مقدرناش نجهز التحقق بخطوتين. اتأكد إنه متفعّل في Supabase.')); return; }
      setFactor(e.data.id); setQr(e.data.totp.qr_code); setSecret(e.data.totp.secret);
    })();
  }, []);

  const verify = async () => {
    if (!factor || code.length !== 6) return;
    setBusy(true); setMsg(null);
    const { error } = await sb().auth.mfa.challengeAndVerify({ factorId: factor, code });
    setBusy(false);
    if (error) { setMsg(t('الكود مش صح أو خلص وقته. جرّب الكود اللي ظاهر دلوقتي.')); setCode(''); return; }
    onDone();
  };

  return <section className="card grid gap-3">
    <h2 className="h3">{title}</h2>
    {qr && <>
      <p className="muted small">{t('امسح الكود ده بتطبيق Google Authenticator أو أي تطبيق تحقق، وبعدين اكتب الأرقام الستة اللي هتظهر.')}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt={t('كود QR للتحقق بخطوتين')} width={180} height={180} style={{ background: '#fff', padding: 8, borderRadius: 8 }} />
      {secret && <p className="muted small" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{secret}</p>}
    </>}
    {!qr && factor && <p className="muted small">{t('افتح تطبيق التحقق واكتب الأرقام الستة.')}</p>}
    <input className="input" inputMode="numeric" autoComplete="one-time-code" dir="ltr" placeholder="123456"
      value={code} onChange={(e) => setCode(digits6(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') void verify(); }} aria-label={t('كود التحقق')} />
    {msg && <p className="err" role="alert">{msg}</p>}
    <button className="btn" disabled={busy || !factor || code.length !== 6} onClick={() => void verify()}>{t('تأكيد')}</button>
  </section>;
}

type Staff = { user_id: string; name: string; phone: string | null; role: PlatformRole; role_label?: string | null; granted_at: string | null; mfa: boolean;
  suspended_at?: string | null; suspended_reason?: string | null; last_sign_in?: string | null; actions_30d?: number;
  sessions?: { id: string; device: string; started: string; last_active: string }[] };
const stamp = (iso?: string | null) => iso ? new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }) : '—';
/** A short device name from the browser's user agent. */
const deviceName = (ua: string) => /ehlaqly|wv\)/i.test(ua) ? 'تطبيق أندرويد' : /iPhone|iPad/i.test(ua) ? 'آيفون' : /Android/i.test(ua) ? 'أندرويد'
  : /Windows/i.test(ua) ? 'ويندوز' : /Mac OS/i.test(ua) ? 'ماك' : ua ? 'جهاز تاني' : 'جهاز';
type CustomRole = { id: string; name: string; perms: PlatformPerm[] };
const DELEGABLE: { key: PlatformPerm; label: string }[] = [
  { key: 'stats', label: 'الأرقام' }, { key: 'shops.read', label: 'عرض المحلات' },
  { key: 'accounts.read', label: 'عرض المستخدمين' }, { key: 'bookings.read', label: 'سجل الحجوزات' },
  { key: 'support.tickets', label: 'تذاكر الدعم' }, { key: 'moderation', label: 'مراجعة البلاغات والتقييمات' },
  { key: 'payments', label: 'المدفوعات' }, { key: 'books', label: 'الحسابات' }, { key: 'coupons', label: 'الكوبونات' },
  { key: 'listings', label: 'الخريطة' }, { key: 'plans.read', label: 'عرض الباقات' }, { key: 'audit.read', label: 'سجل المراجعة' },
];
const BUILTIN = Object.keys(ROLE_LABEL) as BuiltinPlatformRole[];
const NEW_ROLE = { id: '', name: '', perms: [] as PlatformPerm[] };
type Entry = { id: number; at: string; actor_name: string; actor_role: string | null; aal: string | null; action: string;
  target_table: string; target_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };

/** The fields that changed in an update, as «field: old → new». */
function changes(e: Entry): string {
  if (e.action !== 'update' || !e.before || !e.after) return '';
  return Object.keys(e.after).filter((k) => JSON.stringify(e.before![k]) !== JSON.stringify(e.after![k]) && k !== 'updated_at')
    .slice(0, 6).map((k) => `${k}: ${JSON.stringify(e.before![k])} → ${JSON.stringify(e.after![k])}`).join(' · ');
}

export default function AdminSecurity({ me, reload }: { me: PlatformMe; reload: () => void }) {
  const t = useT();
  const [step, setStep] = useState(false);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [roleForm, setRoleForm] = useState<CustomRole | null>(null);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<PlatformRole>('support');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openStaff, setOpenStaff] = useState<string | null>(null);
  const boss = can(me, 'platform');
  const roleName = (role: string, label?: string | null) => label ?? t(ROLE_LABEL[role as BuiltinPlatformRole] ?? 'دور مخصص');

  const load = useCallback(async () => {
    try {
      if (boss) {
        setStaff(await call<Staff[]>('admin_staff_list'));
        setCustomRoles(await call<CustomRole[]>('admin_custom_roles').catch(() => []));
      }
    } catch (e) { setMsg((e as Error).message); }
  }, [boss, me]);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); reload(); }
    catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };

  return <>
    <section className="card grid gap-3">
      <h2 className="h3">{t('التحقق بخطوتين')}</h2>
      <p className="muted small">
        {t('دورك:')} <b>{roleName(me.role, me.role_label)}</b>. {me.mfa_enrolled ? t('التحقق بخطوتين متفعّل لحسابك.') : t('التحقق بخطوتين مش متفعّل لحسابك لسه.')}
        {' '}{me.aal === 'aal2' ? t('الجلسة دي متأكدة بالكود.') : t('الجلسة دي بكلمة السر بس.')}
      </p>
      {me.mfa_enrolled && !me.recent_mfa && <p className="muted small">{t('التغييرات الحساسة (الأدوار، الأسعار، مسح الحسابات) محتاجة الكود تاني كل ربع ساعة.')}</p>}
      {!step && <button className="btn sm" onClick={() => setStep(true)}>{me.mfa_enrolled ? t('ادخل الكود دلوقتي') : t('فعّل التحقق بخطوتين')}</button>}
      {step && <MfaCode title={me.mfa_enrolled ? t('كود التحقق') : t('تفعيل التحقق بخطوتين')} onDone={() => { setStep(false); reload(); }} />}
      {boss && <div className="between">
        <span className="small">{t('التحقق بخطوتين إجباري لكل فريق الإدارة:')} <b>{me.mfa_required ? t('شغّال') : t('مقفول')}</b></span>
        <button className="btn sm ghost" disabled={busy} onClick={() => void act(() => call('admin_mfa_require', { p_on: !me.mfa_required }))}>
          {me.mfa_required ? t('اقفله') : t('شغّله')}
        </button>
      </div>}
    </section>

    {boss && <section className="card grid gap-3">
      <h2 className="h3">{t('فريق الإدارة')}</h2>
      {staff?.map((s) => <div className="grid gap-1" key={s.user_id} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
        <div className="between">
          <span><b>{s.name || '—'}</b> <span className="muted small" dir="ltr">{s.phone ?? ''}</span><br />
            <span className="small">{roleName(s.role, s.role_label)}{s.mfa ? t(' · تحقق بخطوتين') : ''}</span>
            {s.suspended_at && <span className="pill busy small" style={{ marginInlineStart: 6 }}>{t('موقوف')}</span>}</span>
          <span className="row">
            <button className="btn sm ghost" onClick={() => setOpenStaff(openStaff === s.user_id ? null : s.user_id)} aria-expanded={openStaff === s.user_id}>{t('التفاصيل')}</button>
            {s.phone && s.role !== 'super_admin' && <button className="btn sm ghost" disabled={busy} onClick={() => void act(() => call('admin_set_role', { p_phone: s.phone, p_role: null }))}>{t('شيل')}</button>}
          </span>
        </div>
        {openStaff === s.user_id && <div className="grid gap-1 small">
          <span>{t('آخر دخول')}: {stamp(s.last_sign_in)} · {t('تعديلات آخر 30 يوم')}: <b className="num">{(s.actions_30d ?? 0).toLocaleString(uiLocale())}</b></span>
          {s.suspended_at && <span className="err">{t('موقوف من')} {stamp(s.suspended_at)}{s.suspended_reason ? ` · ${s.suspended_reason}` : ''}</span>}
          <b>{t('الأجهزة المفتوحة')}</b>
          {!s.sessions?.length ? <span className="muted">{t('مفيش أجهزة مفتوحة.')}</span> : s.sessions.map((d) => <div key={d.id} className="between">
            <span title={d.device}>{t(deviceName(d.device))} · {t('آخر نشاط')} {stamp(d.last_active)}</span>
            {(s.role !== 'super_admin' || me.role === 'super_admin') && <button className="btn sm ghost" disabled={busy}
              onClick={() => void act(() => call('admin_staff_session_end', { p_session: d.id }))}>{t('اقفل الجهاز ده')}</button>}
          </div>)}
          {s.role !== 'super_admin' && <button className="btn sm ghost danger" style={{ width: 'auto' }} disabled={busy} onClick={() => void (async () => {
            const why = await askText(t(s.suspended_at ? 'سبب رجوع الحساب؟' : 'سبب إيقاف الحساب؟ كل أجهزته هتتقفل.'), { ok: t(s.suspended_at ? 'رجّعه' : 'وقّفه'), required: true });
            if (why !== null) await act(() => call('admin_account_suspend', { p_user: s.user_id, p_suspend: !s.suspended_at, p_reason: why }));
          })()}>{t(s.suspended_at ? 'رجّع الحساب' : 'وقّف الحساب')}</button>}
        </div>}
      </div>)}
      <div className="grid gap-2">
        <input className="input" inputMode="tel" dir="ltr" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value.trim())} aria-label={t('رقم موبايل الحساب')} />
        <select className="input" value={role} onChange={(e) => setRole(e.target.value as PlatformRole)} aria-label={t('الدور')}>
          {BUILTIN.map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}
          {customRoles.map((r) => <option key={r.id} value={`custom:${r.id}`}>{r.name}</option>)}
        </select>
        <button className="btn sm" disabled={busy || phone.length < 8} onClick={() => void act(async () => { await call('admin_set_role', { p_phone: phone, p_role: role }); setPhone(''); })}>
          {t('ادي الدور')}
        </button>
        <p className="muted small">{t('الحساب لازم يكون عامل تسجيل برقم متأكد، ومش حساب حلاق.')}</p>
      </div>
    </section>}

    {boss && <section className="card grid gap-3">
      <div className="between"><h2 className="h3">{t('الأدوار المخصصة')}</h2>
        <button className="btn sm ghost" onClick={() => setRoleForm(NEW_ROLE)}>{t('دور جديد')}</button>
      </div>
      {customRoles.map((r) => <div className="between" key={r.id}>
        <span>{r.name} · {r.perms.length} {t('صلاحيات')}</span>
        <button type="button" className="btn sm ghost" onClick={() => setRoleForm(r)}>{t('عدّل')}</button>
      </div>)}
      {roleForm && <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (busy || roleForm.name.trim().length < 2 || !roleForm.perms.length) return;
        void act(async () => {
          await call('admin_save_custom_role', { p_id: roleForm.id || null, p_name: roleForm.name, p_perms: roleForm.perms });
          setRoleForm(null);
        });
      }}>
        <label className="field"><span>{t('اسم الدور')}</span>
          <input className="input" value={roleForm.name} maxLength={48} onChange={(event) => setRoleForm({ ...roleForm, name: event.target.value })} />
        </label>
        <fieldset className="grid gap-2">
          <legend>{t('صلاحيات الدور')}</legend>
          {DELEGABLE.map(({ key, label }) => <label className="row small" key={key}>
            <input type="checkbox" checked={roleForm.perms.includes(key)} onChange={(event) => {
              setRoleForm({ ...roleForm, perms: event.target.checked ? [...roleForm.perms, key] : roleForm.perms.filter((perm) => perm !== key) });
            }} />
            {t(label)}
          </label>)}
        </fieldset>
        <div className="actions two">
          <button type="submit" className="btn sm" disabled={busy || roleForm.name.trim().length < 2 || !roleForm.perms.length}>{t('احفظ')}</button>
          <button type="button" className="btn sm ghost" onClick={() => setRoleForm(null)}>{t('رجوع')}</button>
        </div>
      </form>}
    </section>}

    {msg && <p className="err" role="alert">{msg}</p>}

    {boss && <AdminFlags />}

    {can(me, 'audit.read') && <AuditLog roleName={(r) => roleName(r, customRoles.find((c) => `custom:${c.id}` === r)?.name)} />}
  </>;
}

const AUDIT_TABLES: [string, string][] = [['', 'كل الحاجات'], ['shops', 'المحلات'], ['profiles', 'الحسابات'], ['invoices', 'المدفوعات'],
  ['subscriptions', 'الاشتراكات'], ['plans', 'الباقات'], ['coupons', 'الكوبونات'], ['coupon_campaigns', 'حملات الكوبونات'],
  ['platform_roles', 'الصلاحيات'], ['app_settings', 'الإعدادات'], ['reviews', 'التقييمات'], ['platform_expenses', 'المصاريف'],
  ['subscription_transfer_receipts', 'صور التحويل'], ['listings', 'الخريطة'], ['safety_reports', 'البلاغات']];
const AUDIT_ACTIONS: Record<string, string> = { insert: 'إضافة', update: 'تعديل', delete: 'مسح', purge: 'مسح نهائي' };

/** Admin 2.0 §25: the audit log with filters (what, which action, who, dates, one row) and «load more». Read only. */
function AuditLog({ roleName }: { roleName: (role: string) => string }) {
  const t = useT();
  const [f, setF] = useState({ table: '', action: '', actor: '', from: '', to: '', target: '' });
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(false);
  const [actors, setActors] = useState<{ id: string; name: string }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<{ id: string; name: string }[]>('admin_audit_actors').then(setActors).catch(() => {}); }, []);
  const fetchPage = useCallback((before: number | null) => call<Entry[]>('admin_audit_log', {
    p_limit: 100, p_before: before, p_table: f.table || null, p_actor: f.actor || null, p_action: f.action || null,
    p_from: f.from || null, p_to: f.to || null, p_target: f.target.trim() || null }), [f]);
  useEffect(() => {
    let live = true;
    const h = setTimeout(() => { void fetchPage(null).then((r) => { if (live) { setRows(r); setMore(r.length === 100); setErr(null); } })
      .catch((e) => { if (live) setErr((e as Error).message); }); }, 250);
    return () => { live = false; clearTimeout(h); };
  }, [fetchPage]);
  const loadMore = async () => {
    try { const r = await fetchPage(rows?.at(-1)?.id ?? null); setRows([...(rows ?? []), ...r]); setMore(r.length === 100); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <section className="card grid gap-2">
      <h2 className="h3">{t('سجل المراجعة')}</h2>
      <p className="muted small">{t('كل تعديل بيعمله فريق الإدارة بيتسجّل هنا ومحدش يقدر يعدّله أو يمسحه.')}</p>
      <div className="row wrap gap-2">
        <select className="input sm" aria-label={t('نوع البيانات')} value={f.table} onChange={(e) => setF({ ...f, table: e.target.value })}>
          {AUDIT_TABLES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        <select className="input sm" aria-label={t('العملية')} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>
          <option value="">{t('كل العمليات')}</option>{Object.entries(AUDIT_ACTIONS).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        <select className="input sm" aria-label={t('مين عمل العملية')} value={f.actor} onChange={(e) => setF({ ...f, actor: e.target.value })}>
          <option value="">{t('كل الفريق')}</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name || a.id.slice(0, 8)}</option>)}</select>
        <label className="row small">{t('من')}<input className="input sm" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="row small">{t('لحد')}<input className="input sm" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <input className="input sm" dir="ltr" placeholder={t('رقم العنصر (اختياري)')} aria-label={t('رقم العنصر (اختياري)')} value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} />
      </div>
      {err && <p className="err">{err}</p>}
      {rows?.length === 0 && <p className="muted small">{t('مفيش حاجة متسجلة بالشروط دي.')}</p>}
      {rows?.map((e) => <article className="admin-shop" key={e.id}>
        <div className="between"><b>{e.actor_name || t('النظام')}</b>
          <time className="muted small" dateTime={e.at}>{new Date(e.at).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo' })}</time></div>
        <p className="small" dir="auto">{t(AUDIT_ACTIONS[e.action] ?? e.action)} · {t(AUDIT_TABLES.find(([k]) => k === e.target_table)?.[1] ?? e.target_table)}{e.target_id ? ` · ${e.target_id}` : ''}{e.actor_role ? ` · ${roleName(e.actor_role)}` : ''}{e.aal === 'aal2' ? ` · ${t('بخطوتين')}` : ''}</p>
        {changes(e) && <p className="muted small" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{changes(e)}</p>}
      </article>)}
      {more && <button type="button" className="btn ghost" onClick={() => void loadMore()}>{t('اعرض أقدم')}</button>}
    </section>
  );
}
