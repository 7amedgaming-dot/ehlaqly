'use client';
import Link from 'next/link';
import RoleGate from '@/components/RoleGate';
import { useT } from '@/components/PrefsProvider';

export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  const t = useT();
  return <RoleGate role="barber">
    <main className="desk">
      <div className="note warn between" role="status">
        <b>{t('دي معاينة')}</b>
        <Link href="/barber" className="link-btn">{t('ارجع للوحة المحل')}</Link>
      </div>
      {children}
    </main>
  </RoleGate>;
}
