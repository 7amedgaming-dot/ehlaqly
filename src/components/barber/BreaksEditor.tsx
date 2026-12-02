'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { DAY_NAME, WEEK, hourWords } from './HoursEditor';

type Break = { dow: number; starts: string; ends: string; label: string };

/**
 * «أوقات الراحة» (U-2.1): e.g. lunch 3–4 every day, Friday prayer 12–2. No appointment can start in
 * one or run into it, and the booking screen doesn't offer those times (checked in the database).
 */
export default function BreaksEditor({ shopId }: { shopId: string }) {
  const t = useT();
  const [list, setList] = useState<Break[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void call<Break[]>('shop_breaks_get', { p_shop: shopId }).then(setList).catch(softFail(setList, [])); }, [shopId]);
  if (!list) return null;
  const save = async (next: Break[]) => {
    setBusy(true); setMsg(null);
    try { await call('shop_breaks_set', { p_shop: shopId, p_breaks: next }); setList(next); setMsg({ ok: true, t: t('اتحفظ ✓') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const lunch = () => save([...list.filter((b) => b.label !== 'غدا'), ...WEEK.map((dow) => ({ dow, starts: '15:00', ends: '16:00', label: t('غدا') }))]);
  const friday = () => save([...list.filter((b) => !(b.dow === 5 && b.label === 'صلاة الجمعة')), { dow: 5, starts: '12:00', ends: '14:00', label: t('صلاة الجمعة') }]);
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="clock" size={22} />{t('أوقات الراحة')}</h2>
      <span className="muted small">{t('مفيش مواعيد بتتحجز فيها. اختار جاهز أو امسح اللي مش عايزه.')}</span>
      <div className="row flex-wrap">
        <button type="button" className="chip" disabled={busy} onClick={lunch}>{t('غدا من ٣ لـ ٤ كل يوم')}</button>
        <button type="button" className="chip" disabled={busy} onClick={friday}>{t('صلاة الجمعة من ١٢ لـ ٢')}</button>
      </div>
      {list.length === 0 ? <span className="small muted">{t('مفيش أوقات راحة.')}</span> : WEEK.flatMap((dow) => list.filter((b) => b.dow === dow).map((b, i) => (
        <div key={`${dow}-${b.starts}-${i}`} className="between small">
          <span><b>{t(DAY_NAME[dow])}</b> · {hourWords(b.starts)} – {hourWords(b.ends)}{b.label ? ` · ${b.label}` : ''}</span>
          <button type="button" className="link-btn small" disabled={busy} aria-label={t('امسح راحة {v0}', { v0: DAY_NAME[dow] })}
            onClick={() => save(list.filter((x) => x !== b))}>{t('امسح')}</button>
        </div>
      )))}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}
