import { useEffect, useState } from 'react';
import './desk-side.css';
import { useGlassNav } from '@/components/GlassNav';
import Icon from '@/components/Icon';
import { type Go } from '@/components/barber/Dashboard';
import { type BarItem } from '@/lib/desk-access';
import { useT } from '@/lib/prefs-context';
import { loadMoneyMasked, saveMoneyMasked, setMoneyMasked } from '@/components/barber/money-mask';

export type Tab = 'dash' | 'more' | 'stats' | 'log' | 'marketing' | Go;

/** acc_settings_get: what the desk needs from «إعدادات الحسابات» and the receipt settings. */
export type AccSettings = { tax_pct: number; service_pct: number; receipt_header: string; receipt_address: string; receipt_footer: string;
  paper: '58' | '80' | 'a4'; free_hand: boolean; max_discount_pct: number; closed_until: string | null };

export const MORE: { k: 'dash' | Go | 'stats' | 'log'; label: string; icon: string }[] = [
  { k: 'dash', label: 'الرئيسية', icon: 'store' },
  { k: 'queue', label: 'الدور', icon: 'chair' },
  { k: 'stats', label: 'الأرقام', icon: 'chart' },
  { k: 'accounts', label: 'الحسابات', icon: 'wallet' },
  { k: 'report', label: 'التقارير', icon: 'chart' },
  { k: 'invoices', label: 'الفواتير', icon: 'ticket' },
  { k: 'customers', label: 'الزباين', icon: 'users' },
  { k: 'services', label: 'الخدمات', icon: 'scissors' },
  { k: 'products', label: 'المنتجات', icon: 'store' },
  { k: 'drinks', label: 'المشروبات', icon: 'drop' },
  { k: 'custom', label: 'تخصيص', icon: 'sliders' },
  { k: 'shop', label: 'إعدادات المحل', icon: 'gear' },
];

/** Bottom tabs on mobile and a searchable sidebar on desktop (master plan §6). */
export function DeskNav({ tab, setTab, items, badge, sections, favorites, sub, section, setSection, marketing = false }: {
  tab: Tab; setTab: (t: Tab) => void; items: BarItem[]; badge: number; sections: BarItem[]; favorites: BarItem[];
  sub: string[][]; section: string; setSection: (k: string) => void; marketing?: boolean;
}) {
  const t = useT();
  const on = (k: string) => tab === k || (k === 'more' && sections.some((m) => m.k === tab) && !items.some((i) => i.k === tab));
  const glass = useGlassNav('desk', items.length, items.findIndex((item) => on(item.k)));
  const side = sections.filter(section => !favorites.some(favorite => favorite.k === section.k));
  const shortcut = (m: BarItem) => (
    <button key={m.k} title={glass.compact ? t(m.label) : undefined} className={`side-only${tab === m.k ? ' on' : ''}`} onClick={() => setTab(m.k as Tab)} aria-current={tab === m.k ? 'page' : undefined}>
      <span className="ico"><Icon name={m.icon} size={20} /></span><span>{t(m.label)}</span>
    </button>
  );
  return (
    <nav {...glass.nav} data-compact-nav={glass.compact || undefined} className={`desk-nav${items.length === 3 ? ' three' : ''}`} aria-label={t('أقسام المحل')}>
      {glass.lens}
      {items.map((i) => (
        <button key={i.k} title={glass.compact ? t(i.label) : undefined} className={`${on(i.k) ? 'on' : ''}${i.k === 'pos' ? ' main' : ''}${i.k === 'more' ? ' more-btn' : ''}`} onClick={() => setTab(i.k as Tab)}
          aria-current={on(i.k) ? 'page' : undefined} aria-label={i.k === 'requests' && badge > 0 ? t('{label}، {n} طلب جديد', { label: t(i.label), n: badge }) : t(i.label)}>
          <span className="ico"><Icon name={i.icon} size={i.k === 'pos' ? 28 : 24} />{i.k === 'requests' && badge > 0 && <span className="badge num" aria-hidden>{badge}</span>}</span>
          <span>{t(i.label)}</span>
        </button>
      ))}
      <button title={glass.compact ? t('دوّر في المحل') : undefined} className={`side-only${tab === 'more' ? ' on' : ''}`} onClick={() => setTab('more')} aria-current={tab === 'more' ? 'page' : undefined}>
        <span className="ico"><Icon name="search" size={20} /></span><span>{t('دوّر في المحل')}</span>
      </button>
      {/* owner 2026-12-22: marketing is a clear entry of its own, not hidden under «المزيد» */}
      {marketing && <button title={glass.compact ? t('سوّق لمحلك') : undefined} className={`side-only side-market${tab === 'marketing' ? ' on' : ''}`} onClick={() => setTab('marketing')} aria-current={tab === 'marketing' ? 'page' : undefined}>
        <span className="ico"><Icon name="rocket" size={20} /></span><span>{t('سوّق لمحلك')}</span>
      </button>}
      {favorites.length > 0 && <span className="side-only side-h">{t('المفضلة')}</span>}
      {favorites.map(shortcut)}
      {side.length > 0 && <span className="side-only side-h">{t('كل الأقسام')}</span>}
      {side.map(shortcut)}
      {sub.length > 0 && <span className="side-only side-h">{t('إعدادات المحل')}</span>}
      {sub.map(([k, l, i]) => (
        <button key={`sub-${k}`} title={glass.compact ? t(l) : undefined} className={`side-only side-sub${section === k ? ' on' : ''}`} onClick={() => setSection(k)} aria-current={section === k ? 'page' : undefined}>
          <span className="ico"><Icon name={i} size={18} /></span><span>{t(l)}</span>
        </button>
      ))}
      {glass.toggle}
    </nav>
  );
}

/** One tap hides or shows the money totals on this device (Ehlaqly 2.0 decision 41). */
export function useMoneyMask() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const v = loadMoneyMasked();
    setMoneyMasked(v); setHidden(v);
    return () => setMoneyMasked(false);   // the customer pages never hide amounts
  }, []);
  const toggle = () => { const v = !hidden; setMoneyMasked(v); saveMoneyMasked(v); setHidden(v); };
  return { hidden, toggle };
}

export function MoneyEye({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <div className="row" style={{ justifyContent: 'flex-end' }}>
      <button type="button" className="btn sm ghost" style={{ width: 'auto' }} aria-pressed={hidden} onClick={onToggle}>
        <Icon name={hidden ? 'eye' : 'eyeOff'} size={18} />{hidden ? t('اظهر المبالغ') : t('اخفي المبالغ')}
      </button>
    </div>
  );
}

export const MONEY_TABS = ['dash', 'stats', 'accounts', 'report', 'customers'];
