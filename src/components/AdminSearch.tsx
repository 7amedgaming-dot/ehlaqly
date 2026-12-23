'use client';
// One search box in the admin header (Admin 2.0 §5): shops, people, bookings, plan payments, support tickets.
// The database decides what each staff account may see (admin_search); a result opens its section.
import { useEffect, useRef, useState } from 'react';
import { fmtCode } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import Icon from './Icon';

type Hit = { id: string; shop_code?: number; name?: string; area?: string; owner?: string | null; deleted?: boolean; role?: string; phone_last4?: string | null;
  booking_no?: number | null; status?: string; shop?: string; number?: number | null; egp?: number; subject?: string };
type Found = { shops?: Hit[]; people?: Hit[]; bookings?: Hit[]; payments?: Hit[]; tickets?: Hit[] };
type T = ReturnType<typeof useT>;
export type SearchGo = { kind: 'shop' | 'person' | 'booking' | 'payment' | 'ticket'; id: string };

const GROUPS: { k: keyof Found; label: string; icon: string; kind: SearchGo['kind']; text: (h: Hit, tr: T) => string }[] = [
  { k: 'shops', label: 'المحلات', icon: 'store', kind: 'shop', text: (h, tr) => [h.shop_code != null ? `#${fmtCode(h.shop_code)}` : '', h.name, h.area, h.owner, h.deleted ? tr('ممسوح') : ''].filter(Boolean).join(' · ') },
  { k: 'people', label: 'الناس', icon: 'users', kind: 'person', text: (h, tr) => [h.name || tr('من غير اسم'), h.role === 'barber' ? tr('حلاق') : tr('زبون'), h.phone_last4 ? `…${h.phone_last4}` : ''].filter(Boolean).join(' · ') },
  { k: 'bookings', label: 'الحجوزات', icon: 'calendar', kind: 'booking', text: (h) => [h.booking_no ? `#${h.booking_no}` : '', h.shop, h.status].filter(Boolean).join(' · ') },
  { k: 'payments', label: 'المدفوعات', icon: 'wallet', kind: 'payment', text: (h, tr) => [h.number ? `#${h.number}` : '', h.shop, h.egp != null ? `${h.egp} ${tr('ج')}` : '', h.status].filter(Boolean).join(' · ') },
  { k: 'tickets', label: 'تذاكر الدعم', icon: 'chat', kind: 'ticket', text: (h, tr) => [h.subject, h.status === 'open' ? tr('مفتوحة') : tr('اتحلّت')].filter(Boolean).join(' · ') },
];

export function AdminSearch({ onGo }: { onGo: (to: SearchGo) => void }) {
  const tr = useT();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setFound(null); return; }
    let live = true;
    const t = setTimeout(() => { void call<Found>('admin_search', { p_q: term }).then((f) => { if (live) setFound(f); }).catch(() => { if (live) setFound({}); }); }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  // Ctrl+K (⌘K) jumps to the box from anywhere in the dashboard
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const groups = GROUPS.filter((g) => found?.[g.k]?.length);
  const go = (to: SearchGo) => { setOpen(false); setQ(''); onGo(to); };
  return (
    <div className="admin-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); box.current?.blur(); } }}>
      <Icon name="search" size={16} />
      <input ref={box} className="input sm" type="text" inputMode="search" enterKeyHint="search" autoComplete="off" role="combobox" aria-autocomplete="list" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        placeholder={tr('دوّر على محل، شخص، رقم حجز أو دفعة')} aria-label={tr('دوّر في كل لوحة الإدارة')} aria-expanded={open && !!found} aria-controls="admin-search-list" />
      {open && found && <div id="admin-search-list" className="admin-search-list" role="listbox">
        {!groups.length ? <p className="small muted">{tr('مفيش نتايج.')}</p> : groups.map((g) => (
          <div key={g.k} role="group" aria-label={tr(g.label)}>
            <span className="admin-group-h">{tr(g.label)}</span>
            {found[g.k]!.map((h) => (
              <button key={h.id} type="button" role="option" aria-selected={false} className="admin-search-hit" onClick={() => go({ kind: g.kind, id: h.id })}>
                <Icon name={g.icon} size={16} /><span>{g.text(h, tr)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>}
    </div>
  );
}
