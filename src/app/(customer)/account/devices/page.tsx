'use client';
import Link from 'next/link';
import { MyDevices } from '@/components/MyDevices';
import { useT } from '@/components/PrefsProvider';

export default function DevicesPage() {
  const t = useT();
  return <div className="c-pad">
    <Link href="/account" className="link-btn">{t('حسابي')}</Link>
    <h1 className="title">{t('الأجهزة المتصلة')}</h1>
    <MyDevices />
  </div>;
}
