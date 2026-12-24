'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { isAndroid, isIos, promptPwaInstall } from '@/components/InstallApp';
import { scrollMotion } from '@/lib/prefs';

/** The /app page is Arabic only (like the SEO pages): every label here comes from the server page as a prop. */

const SECTIONS = ['computer', 'android', 'iphone'];

/** Opens the visitor's own device section first (and any section a #link points at). */
export function OpenMyDevice() {
  useEffect(() => {
    const mine = isIos() ? 'iphone' : isAndroid() ? 'android' : 'computer';
    const open = (id: string) => {
      const d = document.getElementById(id);
      if (d instanceof HTMLDetailsElement) d.open = true;
      return d;
    };
    const mineEl = open(mine);
    if (mineEl) mineEl.dataset.mine = '1';
    const onHash = () => {
      const id = location.hash.slice(1);
      if (SECTIONS.includes(id)) open(id)?.scrollIntoView({ block: 'start' });
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return null;
}

/** Computer: the browser's own «install» prompt when it offers one, otherwise jump to the written steps. */
export function PwaInstallButton({ children, stepsId }: { children: ReactNode; stepsId: string }) {
  const [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    try {
      if (!await promptPwaInstall()) document.getElementById(stepsId)?.scrollIntoView({ behavior: scrollMotion(), block: 'start' });
    } finally { setBusy(false); }
  };
  return <button type="button" className="btn lg dl-big" disabled={busy} onClick={() => void click()}>{children}</button>;
}

/** iPhone: copies the site link so a visitor in Chrome or an in-app browser can paste it into Safari. */
export function CopyLinkButton({ children, done, url }: { children: ReactNode; done: ReactNode; url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { window.prompt('', url); }
  };
  return <button type="button" className="btn lg dl-big" onClick={() => void copy()}>{copied ? done : children}</button>;
}
