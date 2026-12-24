'use client';
import Link from 'next/link';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { call, sbAvailable } from '@/lib/sb';
import { SOCIAL } from '@/lib/support';
import { aiFlag, ASK_EVENT } from '@/lib/ai';
import { usePrefs } from '@/lib/prefs-context';
import { useOptionalSession } from '@/lib/session';
import Hamada from '@/components/Hamada';
import Icon from '@/components/Icon';
import ContactIconLink from './ContactIconLink';
import SupportLinks from './SupportLinks';
import SupportTickets from './SupportTickets';
import AccountFeedback from './AccountFeedback';
import { AccountDisclosure, AccountRow, AccountSection } from './AccountMenu';

/**
 * «تابعنا»: احلقلي's Facebook and Instagram pages, at the bottom of the account screens, with a small
 * «محتاج مساعدة؟» button next to it (master plan R8.9). It opens an in-app list: WhatsApp, e-mail and
 * support tickets, the guide (`guide`, or «عن احلقلي» when the screen has none),
 * and the how-to videos the admin set («فيديوهات الشرح»). The owner retired the fixed-answer support bot on
 * 2026-12-13; «اسأل حمادة» is the real assistant, there when its switch is on.
 */
export default function FollowUs({ guide, account = false }: { account?: boolean; guide?: ReactNode }) {
  const { ai, t } = usePrefs();
  const role = useOptionalSession()?.me.role;
  const hamada = account && !!role && role !== 'admin' && !!ai?.includes(aiFlag(role));
  const [help, setHelp] = useState(false);
  const [tickets, setTickets] = useState(false);
  const panel = useId();
  const [videos, setVideos] = useState<{ title: string; url: string }[]>([]);
  useEffect(() => { if (help && sbAvailable) call<{ title: string; url: string }[]>('help_videos').then(setVideos).catch(() => setVideos([])); }, [help]);
  const social = !!(SOCIAL.facebook || SOCIAL.instagram);
  const toggleHelp = () => setHelp(value => !value);
  const socialLinks = social && (
    <div className="row flex-wrap">
      {SOCIAL.facebook && <ContactIconLink icon="facebook" href={SOCIAL.facebook} label={t('فيسبوك')} external />}
      {SOCIAL.instagram && <ContactIconLink icon="instagram" href={SOCIAL.instagram} label={t('إنستجرام')} external />}
    </div>
  );
  const helpPanel = help && (
    <div id={panel} className="help-panel grid gap-2" role="region" aria-label={t('محتاج مساعدة؟')}>
      {hamada && <button type="button" className="between link-row" onClick={() => window.dispatchEvent(new Event(ASK_EVENT))}>
        <span className="row"><Hamada role={role} size={34} />{t('اسأل حمادة')}</span><Icon name="chevron" size={18} />
      </button>}
      <span className="small muted">{t('تواصل مع فريق دعم احلقلي أو افتح طلب دعم.')}</span>
      <SupportLinks />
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
      {!account && (guide ?? <Link href="/about" className="between"><span className="row"><Icon name="info" size={20} />{t('عن احلقلي')}</span><Icon name="chevron" size={18} /></Link>)}
    </div>
  );

  if (account) return (
    <AccountSection title={t('المساعدة والمعلومات')}>
      {guide && <AccountDisclosure icon="info" label={t('دليل استخدام احلقلي')} lazy>{guide}</AccountDisclosure>}
      <div>
        <AccountRow icon="chat" label={t('محتاج مساعدة؟')} expanded={help} controls={help ? panel : undefined} onClick={toggleHelp} />
        {helpPanel}
      </div>
      <AccountDisclosure icon="rocket" label={t('ساعدنا نطور احلقلي')} lazy><AccountFeedback /></AccountDisclosure>
      <AccountRow icon="info" label={t('عن احلقلي')} href="/about" />
      {social && <AccountDisclosure icon="heart" label={t('تابعنا')}>{socialLinks}</AccountDisclosure>}
    </AccountSection>
  );

  return (
    <section className="card grid gap-2 follow-us">
      <div className="between">
        <b>{t(social ? 'تابعنا' : 'احلقلي')}</b>
        <button type="button" className="btn sm ghost help-btn" aria-expanded={help} aria-controls={help ? panel : undefined} onClick={toggleHelp}>
          <Icon name="chat" size={16} />{t('محتاج مساعدة؟')}</button>
      </div>
      {socialLinks}
      {helpPanel}
    </section>
  );
}
