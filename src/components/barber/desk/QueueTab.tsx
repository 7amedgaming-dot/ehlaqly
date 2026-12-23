import { uiLocale } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { openBookingChat } from '@/components/BookingChat';
import { askConfirm, askText } from '@/components/Dialogs';
import { type State, svcName } from './types';
import { type Act } from './useDesk';

/** R11.5: how long the service has run, and how much is left or over. Ticks every second. */
function ServiceTimer({ started, ends }: { started: string; ends?: string | null }) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const run = Math.max(0, Math.floor((now - new Date(started).getTime()) / 1000));
  const left = ends ? Math.round((new Date(ends).getTime() - now) / 60000) : null;
  const mmss = `${Math.floor(run / 60)}:${String(run % 60).padStart(2, '0')}`;
  return (
    <span className={`small ${left != null && left < 0 ? 'pill warn' : 'muted'}`} role="timer" aria-live="off">
      <Icon name="clock" size={14} /> <span className="num" dir="ltr">{mmss}</span>
      {left != null && (left >= 0 ? <> · {t('فاضل حوالي {m} دقيقة', { m: left })}</> : <> · {t('عدّى الوقت بـ {m} دقيقة', { m: -left })}</>)}
    </span>
  );
}

export function QueueTab({ st, act, preview = false }: { st: State; act: Act; preview?: boolean }) {
  const t = useT();
  // R11.4: drag a waiting customer onto another one to put them right before; «قدّم» does the same without a mouse
  const [drag, setDrag] = useState<string | null>(null);
  const moveBefore = (id: string, before: string) => { if (id !== before) void act('shop_queue_reorder', { p_ticket: id, p_before: before }, t('اترتب الدور.')); };
  return (
    <div className="desk-queue">
      <section className="grid gap-3" aria-labelledby="desk-chairs-heading">
      <h2 className="desk-h" id="desk-chairs-heading"><Icon name="chair" size={22} />{t('الكراسي')}</h2>
      <div className="bchairs">
        {st.chairs.map((c, i) => (
          <div key={c.id} className={`bchair ${c.status}`}>
            <div className="row"><Icon name="chair" size={22} /><b className="flex-1"><span className="num">{(i + 1).toLocaleString(uiLocale())}</span> · {c.barber}</b>
              <span className={`pill ${c.status === 'busy' ? 'busy' : c.status === 'free' ? 'ok' : c.status === 'waiting' ? 'warn' : 'off'}`}>
                {c.status === 'busy' ? t('بيحلق') : c.status === 'free' ? t('فاضي') : c.status === 'waiting' ? t('مستني زبون')
                  : t('مقفول')}</span></div>
            {c.status === 'busy' && c.started_at && <span className="row" style={{ gap: 6 }}>
              {c.customer && <b className="small">{t(c.customer)}</b>}<ServiceTimer started={c.started_at} ends={c.ends_at} /></span>}
            {!preview && <div className="bc-actions">
              {c.status === 'busy' && <button className="btn sm" onClick={() => act('shop_finish', { p_chair: c.id })}><Icon name="check" size={16} />{t('خلص')}</button>}
              {c.status === 'free' && <button className="btn sm" onClick={() => act('shop_start_next', { p_chair: c.id })}><Icon name="scissors" size={16} />{t('ابدأ اللي عليه الدور')}</button>}
              {c.status === 'waiting' && <>
                <button className="btn sm" onClick={() => act('shop_arrived', { p_chair: c.id })}>{t('وصل، ابدأ')}</button>
                <button className="btn sm danger" onClick={async () => { if (await askConfirm(t('تسجّل إن الزبون مجاش؟ بيتحسب عليه، و3 حجوزات زي ده في 30 يوم بتوقف حجزه من احلقلي 7 أيام. لو سجّلته قبل الميعاد ومهلة الوصول مش بيتحسب.'), { danger: true, ok: t('مجاش') })) await act('shop_no_show', { p_chair: c.id }); }}>{t('مجاش')}</button>
              </>}
              {(c.status === 'free' || c.status === 'off') && (
                <button className={`btn sm ${c.status === 'off' ? '' : 'ghost'}`} aria-pressed={c.status !== 'off'}
                  onClick={() => act('shop_chair_state', { p_chair: c.id, p_state: c.status === 'off' ? 'free' : 'break' })}>
                  <Icon name="lock" size={16} />{c.status === 'off' ? t('افتح الكرسي') : t('اقفل الكرسي')}</button>
              )}
            </div>}
          </div>
        ))}
      </div>
      </section>
      <section className="grid gap-3" aria-labelledby="desk-queue-heading">
      <h2 className="desk-h" id="desk-queue-heading"><Icon name="users" size={22} />{t('الدور (')}{st.queue.length.toLocaleString(uiLocale())})</h2>
      {st.queue.length ? st.queue.map((q, i) => (
        <div key={q.id} className={`qitem${drag === q.id ? ' dragging' : ''}`} draggable={!preview}
          onDragStart={(e) => { if (preview) return; setDrag(q.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)}
          onDragOver={(e) => { if (drag && drag !== q.id) e.preventDefault(); }}
          onDrop={(e) => { e.preventDefault(); if (drag) moveBefore(drag, q.id); setDrag(null); }}
          title={t('اسحبه فوق زبون تاني عشان يبقى قبله')}><span className="qno num">#{q.no}</span>
          <div className="qmain"><b>{t(q.name)}</b>{q.services ? svcName(q.services, t) : ''} {t('· يبدأ بعد حوالي')} {Math.ceil(q.start_min)} {t('دقيقة')}</div>
          {q.checked_in === false && <span className="pill warn">{t('لسه موصلش')}</span>}
          {q.late_min ? <span className="pill warn">{t('هيتأخر {v0} د', { v0: q.late_min })}</span> : null}
          {q.arrival === 'on_way' && <span className="pill">{t('في الطريق')}</span>}
          {q.arrival === 'arrived' && <span className="pill ok">{t('وصل المحل')}</span>}
          {!preview && q.chat && <button type="button" className="btn sm ghost" aria-label={t('تواصل مع الزبون')} onClick={() => openBookingChat(q.chat!)}><Icon name="chat" size={16} /></button>}
          {!preview && <span className="row" style={{ gap: 4 }}>
            {i > 0 && <button className="btn sm ghost" aria-label={t('قدّمه خطوة في الدور')} onClick={() => moveBefore(q.id, st.queue[i - 1].id)}>{t('قدّم')}</button>}
            {st.chairs.length > 1 && (
              <select className="input sm" aria-label={t('انقله لكرسي')} value="" style={{ width: 'auto' }}
                onChange={(e) => { const v = e.target.value; if (v) void act('shop_queue_move', { p_ticket: q.id, p_chair: v === 'any' ? null : v }, t('اتنقل.')); }}>
                <option value="">{t('انقله لكرسي')}</option>
                <option value="any">{t('أي كرسي فاضي')}</option>
                {st.chairs.map((c) => <option key={c.id} value={c.id}>{c.barber}</option>)}
              </select>
            )}
            <button className="btn sm ghost" onClick={() => act('shop_queue_skip', { p_ticket: q.id }, t('رجع لآخر الدور.'))} title={t('آخر الدور')}>{t('آخر الدور')}</button>
            <button className="btn sm ghost danger" onClick={async () => {
              const why = await askText(t('اكتب سبب الإلغاء.'), { ok: t('الغي'), required: true });
              if (why?.trim()) await act('shop_queue_cancel', { p_ticket: q.id, p_reason: why }, t('اتلغى الدور.'));
            }}>{t('الغي')}</button>
          </span>}
        </div>
      )) : <div className="empty-ico"><Icon name="users" size={40} /><span>{t('الدور فاضي.')}</span></div>}
      </section>
    </div>
  );
}
