'use client';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { price as money, n, type Service } from './pos-lib';
/** Shared service row: price, minutes, description, cost for the owner, stopped state. */
export default function ServiceRow({ s, owner, cost, onOpen, preview = false }: { s: Service; owner: boolean; cost: number | null; onOpen: () => void; preview?: boolean }) {
  const t = useT();
  return (
    <button className={`mg-row${s.offered ? '' : ' off'}`} onClick={onOpen} disabled={!owner || preview}>
      {s.photo_url ? <img src={s.photo_url} alt="" className="mg-thumb" /> : <span className="mg-thumb"><Icon name="scissors" size={20} /></span>}
      <span className="mg-main"><b>{t(s.name)}</b>
        <span className="small muted">{n(s.duration_min)} {t('دقيقة')}{s.description ? ` · ${s.description}` : ''}{s.custom ? t(' · خدمة خاصة') : ''}{owner && cost != null ? ` · ${t('التكلفة')} ${money(cost)}` : ''}</span></span>
      <span className="mg-end"><b className="num">{money(s.price)}</b>{!s.offered && <span className="pill off">{t('واقفة')}</span>}</span>
    </button>
  );
}
