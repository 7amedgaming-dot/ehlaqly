'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { usePrefs } from '@/lib/prefs-context';
import { call, sb, sbAvailable } from '@/lib/sb';

type Banner = { id: string; text_ar: string; text_en: string; link: string | null };
const HIDDEN = 'ehlaqly:banners-hidden';

/**
 * R25.6 احلقلي's banners (admin «المحتوى»): the ones showing now for this visitor (banners_now picks customers or
 * barbers). A closed banner stays closed on this device. Checked on load and every 10 minutes.
 */
export function PlatformBanners() {
  const { prefs, t } = usePrefs();
  const [list, setList] = useState<Banner[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    if (!sbAvailable) return;
    try { setHidden(JSON.parse(localStorage.getItem(HIDDEN) ?? '[]')); } catch { /* private mode */ }
    const load = () => { void call<Banner[]>('banners_now').then(setList).catch(() => {}); };
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, 10 * 60_000);
    return () => clearInterval(id);
  }, []);
  const shown = list.filter((b) => !hidden.includes(b.id));
  if (!shown.length) return null;
  const close = (id: string) => {
    const next = [...hidden, id].slice(-50);
    setHidden(next);
    try { localStorage.setItem(HIDDEN, JSON.stringify(next)); } catch { /* private mode */ }
  };
  return (
    <>
      {shown.map((b) => {
        const text = prefs.lang === 'en' && b.text_en ? b.text_en : b.text_ar;
        return (
          <div key={b.id} role="status" className="platform-banner" dir="auto">
            {b.link ? (b.link.startsWith('/') && !b.link.startsWith('//') ? <Link href={b.link}>{text}</Link> : <a href={b.link} target="_blank" rel="noreferrer">{text}</a>) : <span>{text}</span>}
            <button type="button" className="platform-banner-x" aria-label={t('اقفل الإعلان')} onClick={() => close(b.id)}><Icon name="x" size={18} /></button>
          </div>
        );
      })}
    </>
  );
}

type TermsStatus = { required: string; summary: string; accepted: string | null; needs: boolean };

/**
 * R25.6 re-consent: when احلقلي publishes a new terms version, every signed-in account must accept it before
 * going on. The database keeps the required version (my_terms_status) and refuses an older one (accept_terms).
 */
export function TermsReconsent() {
  const { t } = usePrefs();
  const [st, setSt] = useState<TermsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!sbAvailable) return;
    // once per signed-in account: auth events (initial session, token refresh…) repeat for the same person
    let last: string | null | undefined;
    const check = async (uid: string | null) => {
      if (uid === last) return;
      last = uid;
      if (!uid) { setSt(null); return; }
      setSt(await call<TermsStatus>('my_terms_status').catch(() => null));
    };
    void sb().auth.getSession().then(({ data }) => check(data.session?.user.id ?? null));
    const { data: sub } = sb().auth.onAuthStateChange((_e, session) => { void check(session?.user.id ?? null); });
    return () => sub.subscription.unsubscribe();
  }, []);
  if (!st?.needs) return null;
  const accept = async () => {
    setBusy(true); setErr(null);
    try { await call('accept_terms', { p_version: st.required }); setSt({ ...st, needs: false }); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="sheet-back">
      <section className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="terms-reconsent-title" aria-describedby="terms-reconsent-body">
        <h2 id="terms-reconsent-title" className="h3 row"><Icon name="shield" size={22} />{t('الشروط اتحدّثت')}</h2>
        <span id="terms-reconsent-body" className="muted">{t('غيّرنا الشروط وسياسة الخصوصية. لازم توافق على النسخة الجديدة عشان تكمّل.')}</span>
        {st.summary && <p className="note" dir="auto"><span>{st.summary}</span></p>}
        <span className="row small"><Link className="underline" href="/terms" target="_blank">{t('الشروط')}</Link> · <Link className="underline" href="/privacy" target="_blank">{t('سياسة الخصوصية')}</Link></span>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn lg" autoFocus aria-busy={busy} disabled={busy} onClick={() => void accept()}>{busy ? t('بنحفظ...') : t('موافق على الشروط الجديدة')}</button>
      </section>
    </div>
  );
}
