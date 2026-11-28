'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/Icon';
import { iosBookingLink } from '@/lib/ios-app';
import { useIosApp } from '@/lib/useNative';
import { useT } from '@/components/PrefsProvider';

type Actions = {
  scanBooking: () => Promise<{ value?: string }>;
  shareBooking: (options: { url: string }) => Promise<void>;
};

export default function IosBookingActions({ ticket }: { ticket?: string }) {
  const ios = useIosApp();
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ios) return null;
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const plugin = (window as Window & { Capacitor?: { Plugins?: { EhlaqlyActions?: Actions } } }).Capacitor?.Plugins?.EhlaqlyActions;
      if (!plugin) throw new Error('الميزة دي محتاجة تحديث التطبيق.');
      if (ticket) {
        await plugin.shareBooking({ url: `https://ehlaqly.com/r/${ticket}` });
      } else {
        const { value } = await plugin.scanBooking();
        if (!value) return;
        const href = iosBookingLink(value);
        if (!href) throw new Error('الكود ده مش رابط حجز أو محل على احلقلي.');
        router.push(href);
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <div className="grid gap-1">
    <button type="button" className="btn ghost" disabled={busy} onClick={() => void run()}>
      <Icon name={ticket ? 'share' : 'ticket'} size={18} />{t(ticket ? 'شارك التذكرة' : 'امسح كود احلقلي')}
    </button>
    {error && <p className="err small" role="alert">{t(error)}</p>}
  </div>;
}
