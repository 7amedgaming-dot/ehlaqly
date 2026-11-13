'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApp } from '@/lib/store';
import { setSpeed } from '@/lib/actions';
import { clock } from '@/lib/format';

const SPEEDS: [number, string][] = [[1, '×1'], [10, '×10'], [60, '×60']];

/** Demo-only control: speeds up time so a full haircut cycle can be tried in minutes. */
export default function DemoBar() {
  const { s, now, dispatch } = useApp();
  const path = usePathname();
  const wide = path.startsWith('/shop') || path.startsWith('/admin');
  return (
    <div className={`demo-bar${wide ? ' wide' : ''}`} role="group" aria-label="وضع التجربة">
      <span className="num" title="ساعة التجربة">{clock(now)}</span>
      {SPEEDS.map(([v, label]) => (
        <button key={v} className={s.clock.speed === v ? 'on' : ''} onClick={() => dispatch((st, r) => setSpeed(st, r, v))} aria-pressed={s.clock.speed === v}>
          {label}
        </button>
      ))}
      <Link href={wide ? '/' : '/shop'}>{wide ? 'تطبيق الزبون' : 'سيستم المحل'}</Link>
    </div>
  );
}
