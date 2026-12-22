'use client';
import { usePrefs } from '@/lib/prefs-context';

/**
 * Shows احلقلي's maintenance message on every screen while the «maintenance» switch is on (admin «الأمان»).
 * The database refuses new bookings and new shops meanwhile (maintenance_guard); this only tells people why.
 * PrefsProvider reads it every minute while the page is on screen.
 */
export default function MaintenanceBanner() {
  const { maintenance } = usePrefs();
  if (!maintenance) return null;
  return <div role="status" className="maintenance-bar" dir="auto">{maintenance}</div>;
}
