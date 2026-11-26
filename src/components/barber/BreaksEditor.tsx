'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';
import { DAY_NAME, WEEK } from './HoursEditor';

type Break = { dow: number; starts: string; ends: string; label: string };
type Draft = Break & { id: number };

export default function BreaksEditor({ shopId }: { shopId: string }) {
  const t = useT();
  const [list, setList] = useState<Draft[] | null>(null);
  const [serial, setSerial] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    void call<Break[]>('shop_breaks_get', { p_shop: shopId }).then((days) => {
      if (!active) return;
      setList(days.map((day, id) => ({ ...day, id })));
      setSerial(days.length);
    }).catch((e) => { if (active) setMsg({ ok: false, text: (e as Error).message }); });
    return () => { active = false; };
  }, [shopId]);
  const change = (id: number, patch: Partial<Break>) => {
    setDirty(true);
    setList((rows) => rows?.map((row) => row.id === id ? { ...row, ...patch } : row) ?? null);
  };
  const save = async () => {
    if (!list) return;
    setBusy(true); setMsg(null);
    try {
      await call('shop_breaks_set', { p_shop: shopId, p_breaks: list.map(({ id, ...day }) => day) });
      setDirty(false);
      setMsg({ ok: true, text: t('اتحفظت الفسحات.') });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return <section className="card grid gap-2">
    <h2 className="desk-h"><Icon name="clock" size={20} />{t('فسحات المحل')}</h2>
    <span className="muted small">{t('الحجز بيقف وقت الفسحة كل أسبوع.')}</span>
    {list?.map((row) => <fieldset key={row.id} className="grid gap-2" disabled={busy}>
      <label className="field">{t('اليوم')}<select className="input" value={row.dow} onChange={(e) => change(row.id, { dow: Number(e.target.value) })}>
        {WEEK.map((d) => <option key={d} value={d}>{t(DAY_NAME[d])}</option>)}
      </select></label>
      <label className="field">{t('اسم الفسحة (اختياري)')}<input className="input" value={row.label} maxLength={40} onChange={(e) => change(row.id, { label: e.target.value })} /></label>
      <div className="two-inputs">
        <label className="field">{t('من ساعة')}<input className="input" dir="ltr" type="time" value={row.starts} onChange={(e) => change(row.id, { starts: e.target.value })} /></label>
        <label className="field">{t('لحد ساعة')}<input className="input" dir="ltr" type="time" value={row.ends} onChange={(e) => change(row.id, { ends: e.target.value })} /></label>
      </div>
      <button type="button" className="btn sm ghost" onClick={() => { setDirty(true); setList(list.filter((d) => d.id !== row.id)); }}>{t('شيل الفسحة')}</button>
    </fieldset>)}
    <div className="row flex-wrap">
      <button type="button" className="btn sm ghost" disabled={!list || busy} onClick={() => {
        if (list) setList([...list, { id: serial, dow: 5, starts: '12:00', ends: '14:00', label: '' }]);
        setSerial((n) => n + 1);
        setDirty(true);
      }}><Icon name="plus" size={16} />{t('ضيف فسحة')}</button>
      <button type="button" className="btn sm" disabled={!dirty || busy} onClick={save}>{t('احفظ الفسحات')}</button>
    </div>
    {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.text}</p>}
  </section>;
}
