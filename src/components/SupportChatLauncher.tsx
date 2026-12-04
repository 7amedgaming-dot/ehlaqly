'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import FaqBot from './FaqBot';

/** Accessible, lightweight entry point for the existing database-backed FAQ assistant. */
export default function SupportChatLauncher() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const isAdmin = pathname?.startsWith('/admin');
  const audience = pathname?.startsWith('/barber') || pathname?.startsWith('/barbers') ? 'barber' : 'customer';

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (isAdmin) return null;
  return (
    <div className="support-chat-launcher">
      {open && (
        <section ref={panel} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby="support-chat-heading" className="support-chat-panel">
          <div className="support-chat-heading">
            <h2 id="support-chat-heading">مساعد إحلقلي</h2>
            <button type="button" className="btn sm ghost" aria-label="إغلاق المساعد" onClick={() => { setOpen(false); button.current?.focus(); }}>✕</button>
          </div>
          <div className="support-chat-body"><FaqBot audience={audience} /></div>
        </section>
      )}
      <button ref={button} type="button" className="support-chat-toggle" aria-label={open ? 'إغلاق مساعد إحلقلي' : 'افتح مساعد إحلقلي'} aria-expanded={open} aria-controls={open ? 'support-chat-heading' : undefined} onClick={() => setOpen(v => !v)}>
        <span aria-hidden="true">💬</span><span>محتاج مساعدة؟</span>
      </button>
    </div>
  );
}
