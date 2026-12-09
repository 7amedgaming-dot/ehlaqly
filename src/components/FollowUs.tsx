'use client';
import Link from 'next/link';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { call, sbAvailable } from '@/lib/sb';
import { SOCIAL } from '@/lib/support';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import ContactIconLink from './ContactIconLink';
import SupportLinks from './SupportLinks';
import FaqBot from './FaqBot';
import SupportTickets from './SupportTickets';

/**
 * «تابعنا»: احلقلي's Facebook and Instagram pages, at the bottom of the account screens, with a small
 * «محتاج مساعدة؟» button next to it (master plan R8.9). It opens an in-app list: WhatsApp, e-mail and
 * the guide (`guide`, or «عن احلقلي» when the screen has none), «أسئلة شائعة»: the FAQ help bot
 * for a customer or a barber on `plan` (R24.1), and the how-to videos the admin set («فيديوهات الشرح»).
 */
export default function FollowUs({ guide, audience = 'customer', plan }: { guide?: ReactNode; audience?: 'customer' | 'barber'; plan?: string | null }) {
  const t = useT();
  const [help, setHelp] = useState(false);
  const [faq, setFaq] = useState(false);
  const [tickets, setTickets] = useState(false);
  const panel = useId();
  const [videos, setVideos] = useState<{ title: string; url: string }[]>([]);
  useEffect(() => { if (help && sbAvailable) call<{ title: string; url: string }[]>('help_videos').then(setVideos).catch(() => setVideos([])); }, [help]);
  const social = !!(SOCIAL.facebook || SOCIAL.instagram);
  return (
    <section className="card grid gap-2 follow-us">
      <div className="between">
        <b>{t(social ? 'تابعنا' : 'احلقلي')}</b>
        <button type="button" className="btn sm ghost help-btn" aria-expanded={help} aria-controls={panel} onClick={() => { setHelp(!help); setFaq(!help); }}>
          <Icon name="chat" size={16} />{t('محتاج مساعدة؟')}</button>
      </div>
      {social && (
        <div className="row flex-wrap">
          {SOCIAL.facebook && <ContactIconLink icon="facebook" href={SOCIAL.facebook} label={t('فيسبوك')} external />}
          {SOCIAL.instagram && <ContactIconLink icon="instagram" href={SOCIAL.instagram} label={t('إنستجرام')} external />}
        </div>
      )}
      {help && (
        <div id={panel} className="help-panel grid gap-2" role="region" aria-label={t('محتاج مساعدة؟')}>
          <span className="small muted">{t('اختار سؤالك من مساعد إحلقلي، أو تواصل مع الدعم.')}</span>
          <SupportLinks />
          <button type="button" className="between link-row" aria-expanded={faq} onClick={() => setFaq(!faq)}>
            <span className="row"><Icon name="chat" size={20} />{t('أسئلة شائعة')}</span><Icon name="chevron" size={18} /></button>
          {faq && <FaqBot audience={audience} plan={plan} onHandoff={() => setTickets(true)} />}
          <button type="button" className="between link-row" aria-expanded={tickets} onClick={() => setTickets(!tickets)}>
            <span className="row"><Icon name="ticket" size={20} />{t('طلبات الدعم')}</span><Icon name="chevron" size={18} />
          </button>
          {tickets && <SupportTickets />}
          {videos.length > 0 && (
            <div className="grid gap-1">
              <span className="row small muted"><Icon name="monitor" size={18} />{t('فيديوهات الشرح')}</span>
              {videos.map((v) => (
                <a key={v.url} href={v.url} target="_blank" rel="noopener noreferrer" className="between">
                  <span>{v.title}</span><Icon name="external" size={16} /></a>
              ))}
            </div>
          )}
          {guide ?? <Link href="/about" className="between"><span className="row"><Icon name="info" size={20} />{t('عن احلقلي')}</span><Icon name="chevron" size={18} /></Link>}
        </div>
      )}
    </section>
  );
}
