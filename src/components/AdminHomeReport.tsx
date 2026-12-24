'use client';
// Admin 4.0 (4.1ج): a report on the admin home that opens on demand. A closed one is not drawn and asks the server for
// nothing. What this admin left open stays open on this device, and a link to its id (a card at the top) opens it.
import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '@/lib/prefs-context';

const KEY = 'ehlaqly:admin-home-open';
const saved = (): string[] => {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
};

export default function AdminHomeReport({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => typeof window !== 'undefined' && (location.hash === `#${id}` || saved().includes(id)));
  useEffect(() => {
    // the click, not «hashchange»: pressing the same card twice does not change the address
    const onClick = (e: MouseEvent) => { if (e.target instanceof Element && e.target.closest(`a[href="#${id}"]`)) setOpen(true); };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [id]);
  const onToggle = (now: boolean) => {
    setOpen(now);
    try { localStorage.setItem(KEY, JSON.stringify([...saved().filter((x) => x !== id), ...(now ? [id] : [])])); } catch { /* storage unavailable */ }
  };
  return (
    <section id={id} className="card" aria-label={title}>
      <details open={open} onToggle={(e) => { if (e.currentTarget.open !== open) onToggle(e.currentTarget.open); }}>
        <summary style={{ cursor: 'pointer', minHeight: 44, alignContent: 'center' }}><b>{title}</b></summary>
        {open && children}
      </details>
    </section>
  );
}

/** undefined = still loading, null = could not be read. */
export function ReportWait({ failed }: { failed: boolean }) {
  const t = useT();
  return <p className="muted small" role="status">{failed ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</p>;
}
