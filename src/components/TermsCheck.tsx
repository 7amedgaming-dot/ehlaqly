'use client';
import Link from 'next/link';
import { useT } from '@/lib/prefs-context';

/** «موافق على الشروط وسياسة الخصوصية»: shown before any step that makes a new account (R9.8). */
export default function TermsCheck({ checked, onChange, id = 'terms-ok' }: { checked: boolean; onChange: (v: boolean) => void; id?: string }) {
  const t = useT();
  return (
    <label htmlFor={id} className="terms-check small">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {t('قريت ووافقت على')}{' '}
        <Link href="/terms" target="_blank" className="underline">{t('الشروط')}</Link>{' '}
        {t('و')}{' '}
        <Link href="/privacy" target="_blank" className="underline">{t('سياسة الخصوصية')}</Link>{' '}
        {t('واستلام عروض احلقلي على واتساب. تقدر توقفها في أي وقت من الدعم.')}
      </span>
    </label>
  );
}
