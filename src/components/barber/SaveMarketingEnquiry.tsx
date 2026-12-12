'use client';
import { useRef, useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import { sb } from '@/lib/sb';
import type { MarketingRequestInput } from '@/lib/marketing-request';

export default function SaveMarketingEnquiry({ shopId, request }: { shopId: string; request: MarketingRequestInput }) {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const key = useRef<string | null>(null);
  async function submit() {
    if (pending.current || saved) return;
    pending.current = true;
    setBusy(true); setFailed(false);
    try {
      key.current ??= crypto.randomUUID();
      const token = (await sb().auth.getSession()).data.session?.access_token;
      if (!token) throw new Error('sign_in_required');
      const r = await fetch('/api/marketing/enquiry', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ shopId, requestKey: key.current, request }) });
      const j = await r.json();
      if (!r.ok || typeof j.enquiryId !== 'string') throw new Error('enquiry_failed');
      setSaved(j.enquiryId);
    } catch { setFailed(true); }
    finally { pending.current = false; setBusy(false); }
  }
  return <div className="grid gap-1">
    <button className="btn sm ghost" type="button" disabled={busy || !!saved} onClick={() => void submit()}>{saved ? (en ? 'Enquiry saved' : 'تم تسجيل الاستفسار') : (en ? 'Save enquiry' : 'سجّل استفسار')}</button>
    {saved && <p className="small muted" role="status">{en ? 'You can follow it under Support requests. No payment or activation has occurred.' : 'تابع الاستفسار من طلبات الدعم. لم يتم الدفع أو التفعيل.'}</p>}
    {failed && <p className="err small" role="alert">{en ? 'Could not save the enquiry. Try again.' : 'مقدرناش نسجل الاستفسار. جرّب تاني.'}</p>}
  </div>;
}
