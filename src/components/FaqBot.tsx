'use client';
import { useEffect, useRef, useState } from 'react';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { usePrefs } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import SupportLinks from './SupportLinks';

export type FaqSection = 'bookings' | 'account' | 'reviews' | 'problems' | 'subscriptions' | 'system' | 'support';
export type Faq = {
  id: string; section: FaqSection; audience: 'all' | 'customer' | 'barber'; plans: string[] | null;
  q_ar: string; a_ar: string; q_en: string | null; a_en: string | null; sort: number; active: boolean;
};

/** The sections in the order the bot offers them. */
export const FAQ_SECTIONS: { k: FaqSection; ar: string; icon: string }[] = [
  { k: 'bookings', ar: 'الحجوزات', icon: 'ticket' },
  { k: 'account', ar: 'الحساب', icon: 'user' },
  { k: 'reviews', ar: 'التقييمات', icon: 'star' },
  { k: 'problems', ar: 'مشاكل', icon: 'info' },
  { k: 'subscriptions', ar: 'الاشتراكات', icon: 'wallet' },
  { k: 'system', ar: 'السيستم', icon: 'store' },
  { k: 'support', ar: 'الدعم', icon: 'chat' },
];

type Step = { who: 'bot' | 'me'; text: string };

/**
 * «أسئلة شائعة»: a help bot with no AI (master plan R24.1). The person picks a section, then a question,
 * and gets the ready answer. Questions come from the database (faq_list) for a customer or a barber,
 * and for a barber the shop's plan. When nothing fits, the WhatsApp and e-mail support buttons are
 * always at the bottom (R24.3).
 */
export default function FaqBot({ audience, plan, preview, onHandoff }: {
  audience: 'customer' | 'barber'; plan?: string | null;
  /** Admin test: show these questions (hidden ones too) without counting or reporting anything. */
  preview?: Faq[];
  /** Opens a support request when the bot can't answer. */
  onHandoff?: () => void;
}) {
  const { prefs, t } = usePrefs();
  const en = prefs.lang === 'en';
  const [list, setList] = useState<Faq[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [section, setSection] = useState<FaqSection | null>(null);
  const [chat, setChat] = useState<Step[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(true);
  const [asking, setAsking] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (preview) { setList(preview); return; }
    if (!sbAvailable) { setList([]); return; }
    let live = true;
    call<boolean>('help_bot_enabled').then((e) => { if (live && e === false) setEnabled(false); }).catch(() => {});
    call<Faq[]>('faq_list', { p_audience: audience, p_plan: plan ?? null })
      .then((l) => { if (live) setList(l ?? []); })
      .catch(() => { if (live) { setFailed(true); setList([]); } });
    return () => { live = false; };
  }, [audience, plan, preview]);
  useEffect(() => { if (chat.length || section) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [chat, section]);

  const q = (f: Faq) => (en && f.q_en) || f.q_ar;
  const a = (f: Faq) => (en && f.a_en) || f.a_ar;
  const sections = FAQ_SECTIONS.filter((s) => list?.some((f) => f.section === s.k));
  const pickSection = (k: FaqSection) => {
    setSection(k);
    setChat((c) => [...c, { who: 'me', text: t(FAQ_SECTIONS.find((s) => s.k === k)!.ar) }]);
  };
  const pickQuestion = (f: Faq) => {
    setChat((c) => [...c, { who: 'me', text: q(f) }, { who: 'bot', text: a(f) }]);
    if (!preview && sbAvailable) void call('faq_hit', { p_faq: f.id }).catch(() => {});
  };
  const sendMiss = async () => {
    const text = (asking ?? '').trim();
    if (text.length < 3 || sending) return;
    setSendError(null);
    setSending(true);
    try {
      if (!preview) {
        if (!sbAvailable || !(await hasSession())) {
          setSendError(t('سجّل دخولك عشان تبعت سؤالك، أو كلمنا مباشرة.'));
          return;
        }
        await call('faq_miss', { p_audience: audience, p_section: section, p_body: text });
      }
    } catch {
      setSendError(t('حصلت مشكلة. جرّب تاني.'));
      return;
    } finally {
      setSending(false);
    }
    setAsking(null); setAsked(true);
    setChat((c) => [...c, { who: 'me', text }, { who: 'bot', text: t('شكرًا، وصلنا سؤالك وهنضيف إجابته. لو مستعجل افتح طلب دعم أو كلمنا.') }]);
  };
  if (!enabled) return (
    <div className="faq-bot grid gap-2">
      <div className="faq-msg bot grid gap-2"><span>{t('المساعد متوقف دلوقتي. كلمنا واتساب أو ابعتلنا إيميل.')}</span><SupportLinks /></div>
    </div>
  );
  const restart = () => { setSection(null); setChat([]); };

  return (
    <div className="faq-bot grid gap-2" aria-live="polite">
      <div className="faq-msg bot"><Icon name="chat" size={16} />{t('أهلًا! اختار الموضوع اللي محتاج فيه مساعدة.')}</div>
      {chat.map((m, i) => <div key={i} className={`faq-msg ${m.who}`}>{m.text}</div>)}
      {list === null ? <div className="empty small" aria-busy>{t('بنحمّل...')}</div>
        : failed ? <p className="note warn"><span>{t('مقدرناش نجيب الأسئلة دلوقتي. كلمنا على طول.')}</span></p>
        : section === null ? (
          <div className="row flex-wrap" role="group" aria-label={t('الأقسام')}>
            {sections.map((s) => (
              <button key={s.k} type="button" className="btn sm ghost faq-chip" onClick={() => pickSection(s.k)}>
                <Icon name={s.icon} size={16} />{t(s.ar)}</button>
            ))}
          </div>
        ) : (
          <div className="grid gap-1" role="group" aria-label={t('الأسئلة')}>
            {list.filter((f) => f.section === section).map((f) => (
              <button key={f.id} type="button" className="faq-q" onClick={() => pickQuestion(f)}>{q(f)}</button>
            ))}
            <button type="button" className="link-btn small" onClick={restart}>{t('اختار موضوع تاني')}</button>
          </div>
        )}
      {asking !== null ? (
        <div className="grid gap-1">
          <textarea className="input" rows={2} maxLength={200} autoFocus aria-label={t('اكتب سؤالك')} placeholder={t('اكتب سؤالك')} value={asking} onChange={(e) => setAsking(e.target.value)} />
          <button type="button" className="btn sm" disabled={sending || asking.trim().length < 3} onClick={sendMiss}>{t('ابعت السؤال')}</button>
          {sendError && <p className="err" role="alert">{sendError}</p>}
        </div>
      ) : !asked && list && !failed && <button type="button" className="link-btn small" onClick={() => setAsking('')}>{t('سؤالي مش هنا')}</button>}
      <div className="faq-msg bot grid gap-2">
        <span>{t('مالقيتش إجابتك؟ كلمنا واتساب أو ابعتلنا إيميل.')}</span>
        {onHandoff && <button type="button" className="btn sm ghost" onClick={onHandoff}><Icon name="ticket" size={16} />{t('افتح طلب دعم')}</button>}
        <SupportLinks />
      </div>
      <div ref={end} />
    </div>
  );
}
