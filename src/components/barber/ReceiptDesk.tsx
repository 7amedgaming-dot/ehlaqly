'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loading, loadFailed } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { SERVICE_ICON } from '@/lib/catalog';
import { onlyDigits, onlyPhone } from '@/lib/format';

export type DeskInfo = {
  name: string; area: string; hours: string; offer: string | null; photos: string[];
  services: { key: string; name: string; duration_min: number; price: number; offered: boolean }[];
  barbers: string[];
};
export type Receipt = {
  id: string; no: number; barber: string; customer_name: string; customer_phone: string | null; source: Source;
  items: { key: string | null; name: string; price: number }[]; discount: number; total: number; pay_method: string;
  note: string; created_at: string; shop_name?: string; shop_area?: string;
};
type Source = 'street' | 'regular' | 'app' | 'phone' | 'home';

export const SOURCES: { key: Source; label: string; icon: string }[] = [
  { key: 'street', label: 'من الشارع', icon: 'walk' },
  { key: 'regular', label: 'زبون دايم', icon: 'heart' },
  { key: 'app', label: 'حجز احلقلي', icon: 'phone' },
  { key: 'phone', label: 'اتصل بالتليفون', icon: 'bell' },
  { key: 'home', label: 'في البيت', icon: 'home' },
];
const PAYS = [
  { key: 'cash', label: 'كاش', icon: 'cash' },
  { key: 'vodafone_cash', label: 'فودافون كاش', icon: 'wallet' },
  { key: 'instapay', label: 'إنستاباي', icon: 'bank' },
  { key: 'card', label: 'كارت', icon: 'card' },
];
/** The sources a barber can pick now: «في البيت» stays only as a label for old receipts (home visits were removed). */
export const PICK_SOURCES = SOURCES.filter((s) => s.key !== 'home');
export const sourceLabel = (k: string) => SOURCES.find((s) => s.key === k)?.label ?? k;
const payLabel = (k: string) => PAYS.find((p) => p.key === k)?.label ?? k;
const fmtTime = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** Shop desk info (prices, barbers), loaded once per shop. */
export function useDeskInfo(shopId: string) {
  const [info, setInfo] = useState<DeskInfo | null>(null);
  const load = useCallback(() => call<DeskInfo>('shop_desk_info', { p_shop: shopId }).then(setInfo).catch(loadFailed(() => { void load(); })), [shopId]);
  useEffect(() => { void load(); }, [load]);
  return { info, reload: load };
}

/**
 * فاتورة: the barber writes down any customer — off the street or from احلقلي — in a few taps:
 * tap the work done, where the customer came from, and save. Name and phone are optional.
 */
export default function ReceiptDesk({ shopId, info, prefill, onSaved }: {
  shopId: string; info: DeskInfo | null;
  prefill?: { name?: string; phone?: string; services?: string[]; source?: Source; ticketId?: string } | null;
  onSaved?: () => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState<string[]>(prefill?.services ?? []);
  const [extra, setExtra] = useState<{ name: string; price: string }[]>([]);
  const [source, setSource] = useState<Source>(prefill?.source ?? 'street');
  const [name, setName] = useState(prefill?.name ?? '');
  const [phone, setPhone] = useState(prefill?.phone ?? '');
  const [barber, setBarber] = useState('');
  const [pay, setPay] = useState('cash');
  const [discount, setDiscount] = useState('');
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Receipt | null>(null);
  const [today, setToday] = useState<Receipt[]>([]);

  const loadToday = useCallback(() => call<Receipt[]>('shop_receipts', { p_shop: shopId }).then(setToday).catch(loadFailed()), [shopId]);
  useEffect(() => { void loadToday(); }, [loadToday]);
  useEffect(() => {
    if (!prefill) return;
    setPicked(prefill.services ?? []); setSource(prefill.source ?? 'street'); setName(prefill.name ?? ''); setPhone(prefill.phone ?? '');
  }, [prefill]);

  const offered = useMemo(() => (info?.services ?? []).filter((s) => s.offered), [info]);
  const priceOf = (k: string) => offered.find((s) => s.key === k)?.price ?? 0;
  const sub = picked.reduce((a, k) => a + priceOf(k), 0) + extra.reduce((a, x) => a + (Number(x.price) || 0), 0);
  const disc = Math.min(Number(discount) || 0, sub);
  const total = sub - disc;
  const toggle = (k: string) => setPicked((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]));

  const reset = () => { setPicked([]); setExtra([]); setName(''); setPhone(''); setDiscount(''); setSource('street'); setPay('cash'); setMore(false); };
  const save = async () => {
    setErr(null);
    const items = [
      ...picked.map((k) => ({ key: k })),
      ...extra.filter((x) => x.name.trim() && Number(x.price) >= 0 && x.price !== '').map((x) => ({ name: x.name.trim(), price: Number(x.price) })),
    ];
    if (!items.length) return setErr(t('دوس على الشغل اللي اتعمل.'));
    setBusy(true);
    try {
      const r = await call<Receipt>('shop_receipt_create', {
        p_shop: shopId, p_items: items, p_source: source, p_name: name, p_phone: phone || null, p_discount: disc,
        p_pay: pay, p_barber: barber, p_note: '', p_ticket: prefill?.ticketId ?? null,
      });
      setDone(r); reset(); void loadToday(); onSaved?.();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  if (done) return <ReceiptView r={done} onClose={() => setDone(null)} />;
  const sumToday = today.reduce((a, r) => a + r.total, 0);

  return (
    <div className="grid gap-3">
      <div className="kpi-row">
        <div className="kpi"><Icon name="users" size={20} /><b className="num">{today.length.toLocaleString(uiLocale())}</b><span>{t('زبون النهارده')}</span></div>
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{sumToday.toLocaleString(uiLocale())}</b><span>{t('جنيه النهارده')}</span></div>
      </div>

      <section className="card grid gap-3">
        <h2 className="desk-h"><Icon name="scissors" size={22} />{t('اتعمل إيه؟')}</h2>
        {!info ? <Loading label={t('بنحمّل الأسعار...')} /> : (
          <div className="svc-tiles">
            {offered.map((s) => (
              <button key={s.key} type="button" className={`svc-tile${picked.includes(s.key) ? ' on' : ''}`} onClick={() => toggle(s.key)} aria-pressed={picked.includes(s.key)}>
                <Icon name={SERVICE_ICON[s.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={28} />
                <b>{t(s.name)}</b><span className="num">{s.price} {t('ج')}</span>
                {picked.includes(s.key) && <span className="tick"><Icon name="check" size={14} /></span>}
              </button>
            ))}
          </div>
        )}
        {extra.map((x, i) => (
          <div key={i} className="extra-row">
            <input className="input" placeholder={t('شغل تاني (مثلاً: زيت)')} aria-label={t('شغل تاني (مثلاً: زيت)')} value={x.name} maxLength={40} onChange={(e) => setExtra((a) => a.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
            <input className="input num" dir="ltr" inputMode="numeric" placeholder={t('السعر')} aria-label={t('السعر')} value={x.price} onChange={(e) => setExtra((a) => a.map((y, j) => (j === i ? { ...y, price: onlyDigits(e.target.value, 5) } : y)))} />
            <button type="button" className="icon-btn" aria-label={t('شيل')} onClick={() => setExtra((a) => a.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button>
          </div>
        ))}
        <button type="button" className="btn ghost sm" onClick={() => setExtra((a) => [...a, { name: '', price: '' }])}><Icon name="plus" size={16} />{t('شغل تاني بسعر')}</button>
      </section>

      <section className="card grid gap-3">
        <h2 className="desk-h"><Icon name="pin" size={22} />{t('الزبون جه منين؟')}</h2>
        <div className="src-tiles">
          {PICK_SOURCES.map((s) => (
            <button key={s.key} type="button" className={`src-tile${source === s.key ? ' on' : ''}`} onClick={() => setSource(s.key)} aria-pressed={source === s.key}>
              <Icon name={s.icon} size={24} /><span>{t(s.label)}</span>
            </button>
          ))}
        </div>
        <div className="two-inputs">
          <label className="field"><span className="small muted">{t('اسم الزبون (اختياري)')}</span>
            <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t('مثلاً: أحمد')} /></label>
          <label className="field"><span className="small muted">{t('رقم الموبايل (اختياري)')}</span>
            <input className="input num" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(onlyPhone(e.target.value, 16))} placeholder="01xxxxxxxxx" /></label>
        </div>
        <button type="button" className="link-btn small" onClick={() => setMore((v) => !v)}>{more ? t('أقل') : t('الحلاق وطريقة الدفع والخصم')}</button>
        {more && (
          <div className="grid gap-3">
            {(info?.barbers.length ?? 0) > 1 && (
              <div className="chips">{info!.barbers.map((b) => <button key={b} type="button" className={`chip${barber === b ? ' on' : ''}`} onClick={() => setBarber(barber === b ? '' : b)}>{b}</button>)}</div>
            )}
            <div className="chips">{PAYS.map((p) => <button key={p.key} type="button" className={`chip${pay === p.key ? ' on' : ''}`} onClick={() => setPay(p.key)}><Icon name={p.icon} size={16} />{t(p.label)}</button>)}</div>
            <label className="field"><span className="small muted">{t('خصم (جنيه)')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={discount} onChange={(e) => setDiscount(onlyDigits(e.target.value, 5))} placeholder="0" /></label>
          </div>
        )}
      </section>

      {err && <p className="err" role="alert">{err}</p>}
      <div className="save-bar">
        <span className="save-total"><span className="small muted">{t('الحساب')}</span><b className="num">{total.toLocaleString(uiLocale())} {t('جنيه')}</b></span>
        <button className="btn lg" disabled={busy || !info} onClick={save}><Icon name="receipt" size={22} />{busy ? t('بنسجّل...') : t('سجّل الفاتورة')}</button>
      </div>

      {today.length > 0 && (
        <section className="grid gap-2">
          <h2 className="desk-h"><Icon name="receipt" size={20} />{t('فواتير النهارده')}</h2>
          {today.map((r) => <ReceiptRow key={r.id} r={r} onOpen={() => setDone(r)} />)}
        </section>
      )}
    </div>
  );
}

function ReceiptRow({ r, onOpen }: { r: Receipt; onOpen: () => void }) {
  const t = useT();
  return (
    <button className="qitem receipt-row" onClick={onOpen}>
      <span className="qno num">#{r.no}</span>
      <div className="qmain"><b>{r.customer_name || t('زبون')}</b>{r.items.map((i) => i.name).join(' + ')} · {sourceLabel(r.source)}</div>
      <b className="num">{r.total} {t('ج')}</b>
    </button>
  );
}

/** The receipt itself: print it, send it on WhatsApp, or start a new one. */
export function ReceiptView({ r, onClose }: { r: Receipt; onClose: () => void }) {
  const t = useT();
  const lines = r.items.map((i) => `${i.name}: ${i.price} ج`).join('\n');
  const text = `فاتورة ${r.shop_name ? r.shop_name + ' ' : ''}#${r.no}\n${lines}${r.discount ? `\nخصم: ${r.discount} ج` : ''}\nالإجمالي: ${r.total} جنيه\nشكرًا لزيارتك 🙏 · احلقلي`;
  const wa = r.customer_phone
    ? `https://wa.me/${r.customer_phone.startsWith('+') ? r.customer_phone.slice(1) : '2' + r.customer_phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  return (
    <div className="grid gap-3">
      <p className="note ok"><Icon name="check" size={18} /><span>{t('الفاتورة اتسجلت.')}</span></p>
      <article className="receipt" id="print-receipt">
        <header><b>{r.shop_name ?? t('فاتورة')}</b>{r.shop_area && <span className="small muted">{r.shop_area}</span>}</header>
        <div className="between small"><span>{t('فاتورة رقم')} <b className="num">#{r.no}</b></span><span className="muted">{fmtTime(r.created_at)}</span></div>
        {(r.customer_name || r.customer_phone) && <div className="small">{t('الزبون:')} {r.customer_name || '—'} {r.customer_phone && <span className="num" dir="ltr">{r.customer_phone}</span>}</div>}
        <div className="small muted">{sourceLabel(r.source)}{r.barber ? t(' · الحلاق: {barber}', { barber: r.barber }) : ''} · {payLabel(r.pay_method)}</div>
        <hr />
        {r.items.map((i, k) => <div key={k} className="between"><span>{t(i.name)}</span><span className="num">{i.price} {t('ج')}</span></div>)}
        {r.discount > 0 && <div className="between muted"><span>{t('خصم')}</span><span className="num">- {r.discount} {t('ج')}</span></div>}
        <hr />
        <div className="between receipt-total"><b>{t('الإجمالي')}</b><b className="num">{r.total} {t('جنيه')}</b></div>
        <footer className="small muted">{t('شكرًا لزيارتك · احلقلي')}</footer>
      </article>
      <div className="actions two">
        <a className="btn ghost" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={20} />{t('ابعتها واتساب')}</a>
        <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={20} />{t('اطبع')}</button>
      </div>
      <button className="btn lg" onClick={onClose}><Icon name="plus" size={22} />{t('فاتورة جديدة')}</button>
    </div>
  );
}
