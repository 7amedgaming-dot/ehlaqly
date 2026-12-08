'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import Icon from '@/components/Icon';
import InstallApp from '@/components/InstallApp';
import { usePrefs } from '@/components/PrefsProvider';
import { findMore, moveMore, orderMore } from '@/lib/more-order';
import { splitSections, type View } from '@/lib/desk-view';

export type MoreItem = { k: string; label: string; icon: string };

/**
 * «المزيد» (master plan R8.1): the shop's photo and name on top, a search box, and a vertical list of
 * every section this plan opens, in the person's own order («رتّب»), and the sections pinned to the bottom bar.
 * Both are settings, so they are saved on the account and follow the person to other devices.
 */
export default function MoreList({ items, bar = [], shopName, planName, photo, onOpen, found, favorites, view = 'full', onView }: {
  /** Simple or full desk (decisions 11, 12): simple shows the core sections first, the rest behind «كل الأقسام». */
  view?: View; onView?: (v: View) => void;
  items: MoreItem[]; shopName: string; planName: string; photo?: string | null; onOpen: (k: string) => void;
  /** The bottom bar as it shows now; in «رتّب» the person pins sections to it or takes them off (R8.6). */
  bar?: MoreItem[];
  /** Extra results for the same search box (the desk-wide search, R12.2). */
  found?: (q: string) => ReactNode;
  favorites: { items: MoreItem[]; options: MoreItem[]; keys: string[] | null; busy: boolean; error: boolean; toggle: (k: string) => void };
}) {
  const { prefs, setPrefs, t } = usePrefs();
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [sorting, setSorting] = useState(false);
  const list = orderMore(items, prefs.more);
  const searching = !!q.trim();
  const { first, rest } = splitSections(list, sorting || searching || all ? 'full' : view);
  const shown = sorting ? list : searching ? findMore(list, q, (x) => t(x.label)) : first;
  const move = (k: string, dir: -1 | 1) => setPrefs({ more: moveMore(list.map((x) => x.k), k, dir) });
  // pinning starts from the bar as it shows, so the first pin keeps the rest of it
  const current = bar.filter((b) => b.k !== 'more').map((b) => b.k);
  const pins = prefs.bar.length ? prefs.bar : current;
  const pin = (k: string) => pins.length < 4 && setPrefs({ bar: [...pins, k] });
  const unpin = (k: string) => setPrefs({ bar: pins.filter((x) => x !== k) });

  return (
    <div className="grid gap-3">
      <div className="more-head">
        {photo ? <img src={photo} alt="" className="more-photo" /> : <span className="more-photo"><Icon name="store" size={28} /></span>}
        <span className="grid"><b>{shopName}</b><span className="small muted">{planName}</span></span>
      </div>
      <InstallApp compact />

      {!sorting && (
        <label className="more-search">
          <Icon name="search" size={18} />
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(found ? 'دوّر على زبون، خدمة، منتج، فاتورة أو قسم' : 'دوّر في المزيد')} aria-label={t('دوّر في المزيد')} />
        </label>
      )}
      {!sorting && found?.(q)}

      {!sorting && !q.trim() && favorites.items.length > 0 && (
        <section className="grid gap-1" aria-label={t('المفضلة')}>
          <b className="small">{t('المفضلة')}</b>
          <div className="row flex-wrap">
            {favorites.items.map(item => <button key={item.k} type="button" className="chip" onClick={() => onOpen(item.k)}>
              <Icon name={item.icon} size={16} />{t(item.label)}
            </button>)}
          </div>
        </section>
      )}
      {sorting && favorites.keys && (
        <section className="grid gap-1" aria-label={t('المفضلة')}>
          <b className="small">{t('المفضلة، لحد ٨ أقسام')}</b>
          <div className="row flex-wrap">
            {favorites.options.map(item => {
              const selected = favorites.keys?.includes(item.k) ?? false;
              return <button key={item.k} type="button" className={`chip${selected ? ' on' : ''}`} aria-pressed={selected}
                disabled={favorites.busy || (!selected && (favorites.keys?.length ?? 0) >= 8)} onClick={() => favorites.toggle(item.k)}>
                <Icon name="star" size={16} />{t(item.label)}
              </button>;
            })}
          </div>
        </section>
      )}
      {sorting && favorites.error && <p className="err" role="alert">{t('المفضلة مش متاحة دلوقتي. جرّب تاني.')}</p>}

      {sorting && bar.length > 0 && (
        <div className="grid gap-1">
          <b className="small">{t('الشريط اللي تحت (لحد ٤ أقسام)')}</b>
          <div className="row flex-wrap">
            {bar.filter((b) => b.k !== 'more').map((b) => (
              <span key={b.k} className="pill">{t(b.label)}
                {bar.length > 2 && <button type="button" className="icon-btn" onClick={() => unpin(b.k)} aria-label={t('شيل {name} من الشريط', { name: t(b.label) })}><Icon name="x" size={14} /></button>}
              </span>
            ))}
          </div>
          <span className="small muted">{t('دوس + جنب أي قسم تحت عشان تثبته في الشريط. الألوان بتفضل زي ما هي.')}</span>
        </div>
      )}
      <div className="set-group more-list">
        {shown.map((m, i) => sorting ? (
          <div key={m.k} className="set-row">
            <span className="row"><Icon name={m.icon} size={22} />{t(m.label)}</span>
            <span className="row">
              <button type="button" className="icon-btn" disabled={pins.length >= 4} onClick={() => pin(m.k)} aria-label={t('ثبّت {name} في الشريط', { name: t(m.label) })}><Icon name="plus" size={18} /></button>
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
        {!sorting && !searching && rest.length > 0 && (
          <button type="button" className="set-row more-row" onClick={() => setAll(true)} aria-expanded={false}>
            <span className="row"><Icon name="plus" size={22} />{t('كل الأقسام ({n})', { n: rest.length })}</span><Icon name="chevron" size={18} />
          </button>
        )}
      </div>

      {onView && (
        <div className="row flex-wrap" role="radiogroup" aria-label={t('طريقة عرض السيستم')}>
          <span className="small muted">{t('طريقة عرض السيستم')}</span>
          {(['easy', 'full'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} className={`chip${view === v ? ' on' : ''}`}
              onClick={() => { onView(v); setAll(false); }}>{t(v === 'easy' ? 'مبسّطة' : 'كاملة')}</button>
          ))}
        </div>
      )}

      <div className="row flex-wrap">
        <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={() => { setSorting(!sorting); setQ(''); }} aria-pressed={sorting}>
          <Icon name={sorting ? 'check' : 'sliders'} size={16} />{t(sorting ? 'خلاص' : 'رتّب القائمة')}</button>
        {sorting && prefs.bar.length > 0 && (
          <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={() => setPrefs({ bar: [] })}><Icon name="edit" size={16} />{t('رجّع الشريط الأصلي')}</button>
        )}
        {sorting && prefs.more.length > 0 && (
          <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={() => setPrefs({ more: [] })}><Icon name="edit" size={16} />{t('رجّع الترتيب الأصلي')}</button>
        )}
      </div>

      <Link href="/settings" className="set-group"><span className="set-row"><span className="row"><Icon name="gear" size={22} />{t('الإعدادات والإشعارات')}</span><Icon name="chevron" size={18} /></span></Link>
    </div>
  );
}
