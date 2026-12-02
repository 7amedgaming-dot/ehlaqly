'use client';

import { useEffect, useState } from 'react';
import { call, sbAvailable } from '@/lib/sb';

type Flags = Record<string, { on: boolean; message: string }>;

/**
 * Shows احلقلي's maintenance message on every screen while the «maintenance» switch is on (admin «الأمان»).
 * The database refuses new bookings and new shops meanwhile (maintenance_guard); this only tells people why.
 * Checked on load and every 5 minutes.
 */
export default function MaintenanceBanner() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!sbAvailable) return;
    const check = () => { void call<Flags>('app_flags').then((f) => setMsg(f.maintenance?.on ? f.maintenance.message : null)).catch(() => {}); };
    check();
    const id = setInterval(check, 5 * 60_000);
    return () => clearInterval(id);
  }, []);
  if (!msg) return null;
  return <div role="status" className="maintenance-bar" dir="auto">{msg}</div>;
}
