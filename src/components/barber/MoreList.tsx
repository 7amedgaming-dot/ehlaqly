'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import Icon from '@/components/Icon';
import { usePrefs } from '@/components/PrefsProvider';
import { findMore, moveMore, orderMore } from '@/lib/more-order';

export type MoreItem = { k: string; label: string; icon: string };

/**
 * «المزيد» (master plan R8.1): the shop's photo and name on top, a search box, and a vertical list of
 * every section this plan opens, in the person's own order («رتّب»). The order is a setting, so it is
 * saved on the account and follows the person to other devices.
 */
export default function MoreList({ items, shopName, planName, photo, onOpen, found }: {
  items: MoreItem[]; shopName: string; planName: string; photo?: string | null; onOpen: (k: string) => void;
  /** Extra results for the same search box (the desk-wide search, R12.2). */
  found?: (q: string) => ReactNode;
}) {
  const { prefs, setPrefs, t } = usePrefs();
  const [q, setQ] = useState('');
  const [sorting, setSorting] = useState(false);
  const list = orderMore(items, prefs.more);
  const shown = sorting ? list : findMore(list, q, (x) => t(x.label));
  const move = (k: string, dir: -1 | 1) => setPrefs({ more: moveMore(list.map((x) => x.k), k, dir) });

  return (
    <div className="grid gap-3">
      <div className="more-head">
        {photo ? <img src={photo} alt="" className="more-photo" /> : <span className="more-photo"><Icon name="store" size={28} /></span>}
        <span className="grid"><b>{shopName}</b><span className="small muted">{planName}</span></span>
      </div>

      {!sorting && (
        <label className="more-search">
          <Icon name="search" size={18} />
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(found ? 'دوّر على زبون، خدمة، منتج، فاتورة أو قسم' : 'دوّر في المزيد')} aria-label={t('دوّر في المزيد')} />
        </label>
      )}
      {!sorting && found?.(q)}

      <div className="set-group more-list">
        {shown.map((m, i) => sorting ? (
          <div key={m.k} className="set-row">
            <span className="row"><Icon name={m.icon} size={22} />{t(m.label)}</span>
            <span className="row">
              <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(m.k, -1)} aria-label={t('طلّع {name} لفوق', { name: t(m.label) })}><Icon name="chevron" size={18} className="more-up" /></button>
              <button type="button" className="icon-btn" disabled={i === shown.length - 1} onClick={() => move(m.k, 1)} aria-label={t('نزّل {name} لتحت', { name: t(m.label) })}><Icon name="chevron" size={18} className="more-down" /></button>
            </span>
          </div>
        ) : (
          <button key={m.k} type="button" className="set-row more-row" onClick={() => onOpen(m.k)}>
            <span className="row"><Icon name={m.icon} size={22} />{t(m.label)}</span><Icon name="chevron" size={18} />
          </button>
        ))}
        {!shown.length && <div className="set-row"><span className="muted">{t('مفيش حاجة بالاسم ده.')}</span></div>}
      </div>

      <div className="row flex-wrap">
        <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={() => { setSorting(!sorting); setQ(''); }} aria-pressed={sorting}>
          <Icon name={sorting ? 'check' : 'sliders'} size={16} />{t(sorting ? 'خلاص' : 'رتّب القائمة')}</button>
        {sorting && prefs.more.length > 0 && (
          <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={() => setPrefs({ more: [] })}><Icon name="edit" size={16} />{t('رجّع الترتيب الأصلي')}</button>
        )}
      </div>

      <Link href="/settings" className="set-group"><span className="set-row"><span className="row"><Icon name="gear" size={22} />{t('الإعدادات والإشعارات')}</span><Icon name="chevron" size={18} /></span></Link>
    </div>
  );
}
