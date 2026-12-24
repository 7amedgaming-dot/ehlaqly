'use client';
import { useState } from 'react';
import GuideSteps from '@/components/GuideSteps';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';

/** «مميزات احلقلي» for the customer, in «حسابي». */
const ITEMS: { icon: string; t: string; d: string }[] = [
  { icon: 'ticket', t: 'احجز دورك من البيت', d: 'شوف قدامك كام واحد، وانزل لما دورك يقرّب. هيوصلك إشعار.' },
  { icon: 'clock', t: 'أو احجز ميعاد بالساعة', d: 'اختار اليوم والساعة لحد ١٤ يوم قدام، لنفسك أو لحد ٥ أفراد.' },
  { icon: 'chat', t: 'اتكلم مع الحلاق', d: 'بعد ما المحل يقبل: رسايل وصور، و«أنا في الطريق» و«هتأخر شوية».' },
  { icon: 'user', t: 'اختار حلاقك', d: 'لو المحل فيه أكتر من حلاق، تقدر تحجز مع اللي بتحبه.' },
  { icon: 'gift', t: 'كارت الولاء: ٩ زيارات والعاشرة ببلاش', d: 'في المحلات اللي مشغّلاه: كل زيارة بتخلص بتاخد ختم، والزيارة العاشرة أول خدمة فيها ببلاش.' },
  { icon: 'star', t: 'قيّم وشوف التقييمات', d: 'اختار الحلاق من تقييمات الناس، وقيّم بعد زيارتك.' },
  { icon: 'alert', t: 'اتسجل عليك غياب غلط؟', d: 'اعترض من الحجز نفسه خلال ١٤ يوم، وفريق احلقلي يراجع.' },
  { icon: 'heart', t: 'المفضلة', d: 'احفظ حلاقينك عشان توصلهم بسرعة.' },
];

export default function CustomerGuide() {
  const t = useT();
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const claim = async () => {
    setBusy(true); setMsg(null);
    try { const r = await call<{ shop: string }>('referral_claim_code', { p_code: code }); setMsg({ ok: true, t: t('تمام! اتسجلت دعوتك من {shop}.', { shop: r.shop }) }); setCode(''); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <>
      <GuideSteps audience="customer" />
      <details className="card">
        <summary><b className="row"><Icon name="star" size={20} />{t('مميزات احلقلي')}</b></summary>
        <div className="grid gap-2" style={{ marginTop: 10 }}>
          {ITEMS.map((x) => (
            <div key={x.t} className="row" style={{ alignItems: 'flex-start' }}>
              <Icon name={x.icon} size={20} /><span className="grid"><b>{t(x.t)}</b><span className="small muted">{t(x.d)}</span></span>
            </div>
          ))}
        </div>
      </details>
      <section className="card grid gap-2">
        <b className="row"><Icon name="gift" size={20} />{t('عندك كود دعوة من حلاقك؟')}</b>
        <div className="row">
          <input className="input num" dir="ltr" style={{ textTransform: 'uppercase' }} maxLength={8} placeholder="ABC123" aria-label={t('كود الدعوة')}
            value={code} onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())} />
          <button className="btn sm" style={{ width: 'auto' }} disabled={busy || code.length < 6} onClick={() => void claim()}>{t('سجّل')}</button>
        </div>
        {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
      </section>
    </>
  );
}
