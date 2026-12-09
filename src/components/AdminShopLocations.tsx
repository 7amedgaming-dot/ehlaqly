'use client';
// #310: every shop's location state. 'review' = the pin is outside the chosen governorate (the barber confirmed it),
// 'legacy' = saved before the governorate and city list. The admin opens the place on the map or asks the owner to
// update it (a notice, at most once a day). Nothing here moves a shop.
import { useCallback, useEffect, useState } from 'react';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { Loading } from '@/components/ui';
import Icon from './Icon';

type Row = { id: string; name: string; area: string | null; lat: number | null; lng: number | null; status: 'ok' | 'review' | 'legacy';
  source: 'gps' | 'map' | null; accuracy: number | null; updated_at: string | null; asked_at: string | null;
  governorate: string | null; city: string | null; branch: boolean };
const STATUS: Record<Row['status'], [string, string]> = { review: ['محتاج مراجعة', 'warn'], legacy: ['لسه محدّثش موقعه', 'busy'], ok: ['سليم', 'ok'] };
const day = (x: string | null) => (x ? new Date(x).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' }) : '—');
const detail = (id: string) => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: id }));

export default function AdminShopLocations({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [only, setOnly] = useState<'' | Row['status']>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void call<Row[]>('admin_shop_locations').then(setRows).catch((e) => setMsg({ ok: false, text: (e as Error).message })); }, []);
  useEffect(() => { load(); }, [load]);
  const ask = async (r: Row) => {
    setMsg(null);
    try { await call('admin_ask_location_update', { p_shop: r.id }); setMsg({ ok: true, text: t('اتبعت لصاحب «{name}» يحدّث موقعه.', { name: r.name }) }); load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  const count = (k: Row['status']) => rows?.filter((r) => r.status === k).length ?? 0;
  const shown = (rows ?? []).filter((r) => !only || r.status === only);
  return (
    <section className="card grid gap-3" aria-labelledby="loc-review-h">
      <h2 id="loc-review-h" className="h3 row"><Icon name="pin" size={20} />{t('مراجعة مواقع المحلات')}</h2>
      <p className="muted small">{t('«محتاج مراجعة»: الـ pin برّه المحافظة اللي الحلاق اختارها وهو أكد. «لسه محدّثش موقعه»: محل اتسجل قبل قايمة المحافظات والمدن. مش بننقل مكان أي محل لوحدنا.')}</p>
      <div className="chips" role="group" aria-label={t('الحالة')}>
        <button type="button" className={`chip${only === '' ? ' on' : ''}`} onClick={() => setOnly('')}>{t('الكل')} <span className="num">{rows?.length ?? 0}</span></button>
        {(Object.keys(STATUS) as Row['status'][]).map((k) => <button key={k} type="button" className={`chip${only === k ? ' on' : ''}`} onClick={() => setOnly(k)}>
          {t(STATUS[k][0])} <span className="num">{count(k)}</span></button>)}
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.text}</p>}
      {!rows ? !msg && <Loading /> : shown.length === 0 ? <p className="muted">{t('مفيش محلات هنا.')}</p> : <div className="table-wrap"><table>
        <thead><tr><th>{t('المحل')}</th><th>{t('الحالة')}</th><th>{t('المحافظة / المدينة')}</th><th>{t('المصدر')}</th><th>{t('آخر تحديث')}</th><th>{t('آخر طلب')}</th><th /></tr></thead>
        <tbody>{shown.map((r) => <tr key={r.id}>
          <td><button type="button" className="link-btn" onClick={() => detail(r.id)}>{r.name}</button>{r.branch && <span className="muted small"> · {t('فرع')}</span>}
            {r.area && <div className="muted small">{r.area}</div>}</td>
          <td><span className={`pill ${STATUS[r.status][1]}`}>{t(STATUS[r.status][0])}</span></td>
          <td>{r.governorate ? `${r.governorate} / ${r.city ?? '—'}` : '—'}</td>
          <td className="small">{r.source === 'gps' ? `GPS${r.accuracy != null ? ` ± ${r.accuracy}m` : ''}` : r.source === 'map' ? t('على الخريطة') : '—'}</td>
          <td className="num small">{day(r.updated_at)}</td>
          <td className="num small">{day(r.asked_at)}</td>
          <td className="row">
            {r.lat != null && r.lng != null && <a className="btn sm ghost" target="_blank" rel="noopener noreferrer"
              href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=18/${r.lat}/${r.lng}`}>{t('الخريطة')}</a>}
            {canEdit && r.status !== 'ok' && <button type="button" className="btn sm" onClick={() => void ask(r)}>{t('اطلب تحديث الموقع')}</button>}
          </td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  );
}
