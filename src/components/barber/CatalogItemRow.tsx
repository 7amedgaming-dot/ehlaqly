'use client';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { price as money, n, type Item } from './pos-lib';
/** Shared inventory row, including the actual low-stock state. */
export default function CatalogItemRow({ i, owner, kind, onOpen, preview = false }: { i: Item; owner: boolean; kind: 'product' | 'drink'; onOpen: () => void; preview?: boolean }) {
  const t = useT();
  return (<button className={`mg-row${i.active ? '' : ' off'}`} onClick={onOpen} disabled={!owner || preview}>
            {i.photo_url ? <img src={i.photo_url} alt="" className="mg-thumb" /> : <span className="mg-thumb"><Icon name={kind === 'product' ? 'store' : 'drop'} size={20} /></span>}
            <span className="mg-main"><b>{t(i.name)}</b>
              <span className="small muted">{[i.category, i.track_stock ? t('المخزون {v0}', { v0: n(i.stock) }) : t('من غير مخزون'), owner && i.cost != null ? `${t('التكلفة')} ${money(i.cost)}` : ''].filter(Boolean).join(' · ')}</span></span>
            <span className="mg-end"><b className="num">{money(i.price)}</b>{!i.active ? <span className="pill off">{t('واقف')}</span> : i.low ? <span className="pill warn">{i.stock ? t('قرب يخلص') : t('خلص')}</span> : null}</span>
          </button>);
}
