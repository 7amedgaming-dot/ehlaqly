'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { login } from '@/lib/actions';
import { PHONE_RE } from '@/lib/format';

const DEMO_CODE = '1234';

export default function LoginPage() {
  const router = useRouter();
  const { s, dispatch } = useApp();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [name, setName] = useState(s.me.name);
  const [phone, setPhone] = useState(s.me.phone);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const goNext = () => {
    const next = new URLSearchParams(window.location.search).get('next');
    router.push(next && next.startsWith('/') ? next : '/');
  };

  const sendCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setErr('اكتب اسمك.');
    if (!PHONE_RE.test(phone.trim())) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    setErr(null);
    setStep('code');
  };
  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim() !== DEMO_CODE) return setErr('الكود غلط. في التجربة الكود هو 1234.');
    dispatch((st) => login(st, { name, phone }));
    goNext();
  };

  return (
    <div className="c-pad">
      <div className="row" style={{ gap: 12 }}>
        <span className="pole" aria-hidden="true" />
        <div><h1 className="display" style={{ fontSize: 36, lineHeight: 1, color: 'var(--accent)' }}>احلقلي</h1><span className="muted">احجز دورك من غير ما تستنى</span></div>
      </div>
      {step === 'phone' ? (
        <form className="card grid gap-3" onSubmit={sendCode} noValidate>
          <h2 className="h4">سجّل دخولك برقم موبايلك</h2>
          <div className="field">
            <label htmlFor="name">اسمك</label>
            <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="مثلًا: أحمد" />
          </div>
          <div className="field">
            <label htmlFor="phone">رقم الموبايل</label>
            <input id="phone" className="input num" dir="ltr" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} autoComplete="tel" placeholder="01xxxxxxxxx" />
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn" type="submit">ابعتلي كود التأكيد</button>
        </form>
      ) : (
        <form className="card grid gap-3" onSubmit={verify} noValidate>
          <h2 className="h4">اكتب الكود اللي وصلك على <span dir="ltr" className="num">{phone}</span></h2>
          <div className="note"><span>نسخة تجريبية: مفيش رسالة بتتبعت، والكود هو <b className="num">1234</b>.</span></div>
          <div className="field">
            <label htmlFor="code">كود التأكيد</label>
            <input id="code" className="input num" dir="ltr" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" />
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn" type="submit">تأكيد ودخول</button>
          <button className="btn ghost" type="button" onClick={() => { setStep('phone'); setErr(null); }}>غيّر الرقم</button>
        </form>
      )}
    </div>
  );
}
