'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { shopBySlug } from '@/lib/queue';
import { hasActiveTicket, joinQr } from '@/lib/actions';
import { SERVICES, SERVICE_KEYS, priceOf } from '@/lib/catalog';
import { PHONE_RE, shopStatus } from '@/lib/format';
import type { ServiceKey } from '@/lib/types';

/** Page opened by scanning the QR poster at the shop door: join the queue without an account. */
export default function QrJoinPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { s, now, dispatch } = useApp();
  const [name, setName] = useState(s.me.name);
  const [phone, setPhone] = useState(s.me.phone);
  const [svc, setSvc] = useState<ServiceKey>('hair');
  const [err, setErr] = useState<string | null>(null);
  const shop = shopBySlug(s, slug);
  if (!shop) return <div className="c-pad"><div className="empty">المحل ده مش موجود.<Link className="btn sm" href="/">الرئيسية</Link></div></div>;
  const st = shopStatus(s, shop, now);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setErr('اكتب اسمك عشان الحلاق يناديك بيه.');
    if (phone && !PHONE_RE.test(phone)) return setErr('رقم الموبايل مش مظبوط (اختياري، ممكن تسيبه فاضي).');
    const e2 = dispatch((st2, r) => joinQr(st2, r, { shopId: shop.id, name, phone, service: svc }));
    if (e2) return setErr(e2);
    router.push('/ticket');
  };

  return (
    <div className="c-pad">
      <span className="eyebrow">إنت في</span>
      <h1 className="title">{shop.name}</h1>
      <div className="row"><span className={`pill ${st.cls}`}>{st.txt}</span><span className="muted small">{shop.queue.length} في الدور</span></div>
      {hasActiveTicket(s) ? (
        <Link href="/ticket" className="btn">عندك دور شغال، شوفه</Link>
      ) : (
        <form className="card grid gap-3" onSubmit={submit} noValidate>
          <h2 className="h4">ادخل الدور من غير ما تستنى واقف</h2>
          <div className="field"><label htmlFor="qname">اسمك</label><input id="qname" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
          <div className="field"><label htmlFor="qphone">موبايلك (اختياري)</label><input id="qphone" className="input num" dir="ltr" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} placeholder="01xxxxxxxxx" /></div>
          <div className="svc-grid">
            {SERVICE_KEYS.map((k) => (
              <button type="button" key={k} className={`svc${svc === k ? ' on' : ''}`} onClick={() => setSvc(k)} aria-pressed={svc === k}>
                <b>{SERVICES[k].name}</b><span className="num">{SERVICES[k].durationMin} د · {priceOf(shop, k)} ج.م</span>
              </button>
            ))}
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn" type="submit">ادخل الدور</button>
        </form>
      )}
    </div>
  );
}
