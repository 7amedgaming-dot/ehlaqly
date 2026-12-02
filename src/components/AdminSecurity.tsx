'use client';
import { useT } from '@/components/PrefsProvider';

import { useCallback, useEffect, useState } from 'react';
import { call, sb } from '@/lib/sb';
import AdminFlags from '@/components/AdminFlags';
import { can, ROLE_LABEL, type PlatformMe, type PlatformRole } from '@/lib/platform';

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

type Staff = { user_id: string; name: string; phone: string | null; role: PlatformRole; granted_at: string | null; mfa: boolean };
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
  const [log, setLog] = useState<Entry[] | null>(null);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<PlatformRole>('support');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const boss = can(me, 'platform');

  const load = useCallback(async () => {
    try {
      if (boss) setStaff(await call<Staff[]>('admin_staff_list'));
      if (can(me, 'audit.read')) setLog(await call<Entry[]>('admin_audit_log', { p_limit: 100 }));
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
        {t('دورك:')} <b>{t(ROLE_LABEL[me.role])}</b>. {me.mfa_enrolled ? t('التحقق بخطوتين متفعّل لحسابك.') : t('التحقق بخطوتين مش متفعّل لحسابك لسه.')}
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
      {staff?.map((s) => <div className="between" key={s.user_id}>
        <span><b>{s.name || '—'}</b> <span className="muted small" dir="ltr">{s.phone ?? ''}</span><br />
          <span className="small">{t(ROLE_LABEL[s.role])}{s.mfa ? t(' · تحقق بخطوتين') : ''}</span></span>
        {s.phone && <button className="btn sm ghost" disabled={busy} onClick={() => void act(() => call('admin_set_role', { p_phone: s.phone, p_role: null }))}>{t('شيل')}</button>}
      </div>)}
      <div className="grid gap-2">
        <input className="input" inputMode="tel" dir="ltr" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value.trim())} aria-label={t('رقم موبايل الحساب')} />
        <select className="input" value={role} onChange={(e) => setRole(e.target.value as PlatformRole)} aria-label={t('الدور')}>
          {(Object.keys(ROLE_LABEL) as PlatformRole[]).map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}
        </select>
        <button className="btn sm" disabled={busy || phone.length < 8} onClick={() => void act(async () => { await call('admin_set_role', { p_phone: phone, p_role: role }); setPhone(''); })}>
          {t('ادي الدور')}
        </button>
        <p className="muted small">{t('الحساب لازم يكون عامل تسجيل برقم متأكد، ومش حساب حلاق.')}</p>
      </div>
    </section>}

    {msg && <p className="err" role="alert">{msg}</p>}

    {boss && <AdminFlags />}

    {log && <section className="card grid gap-2">
      <h2 className="h3">{t('سجل المراجعة')}</h2>
      {log.length === 0 && <p className="muted small">{t('مفيش حاجة متسجلة لسه.')}</p>}
      {log.map((e) => <article className="admin-shop" key={e.id}>
        <div className="between"><b>{e.actor_name || t('النظام')}</b>
          <time className="muted small" dateTime={e.at}>{new Date(e.at).toLocaleString('ar-EG')}</time></div>
        <p className="small" dir="auto">{e.action} · {e.target_table}{e.target_id ? ` · ${e.target_id}` : ''}{e.actor_role ? ` · ${ROLE_LABEL[e.actor_role as PlatformRole] ?? e.actor_role}` : ''}</p>
        {changes(e) && <p className="muted small" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{changes(e)}</p>}
      </article>)}
    </section>}
  </>;
}
