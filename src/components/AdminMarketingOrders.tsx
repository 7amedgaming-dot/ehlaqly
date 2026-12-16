'use client';

import { useCallback, useEffect, useState } from 'react';
import { askConfirm } from '@/components/Dialogs';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import type { MarketingOrder } from '@/lib/marketing-catalog';

type Row = MarketingOrder & { admin_note: string | null; shop_name: string; shop_code: string | null; owner_name: string | null; owner_phone: string | null };
type Offer = { key: string; kind: string; tier: string; price_egp: number; orderable: boolean; ad_value_egp: number | null };
const STATUSES = ['new', 'awaiting_payment', 'in_progress', 'done', 'cancelled'] as const;
const PAYMENTS = ['unpaid', 'paid', 'refunded'] as const;
const STATUS_LABEL: Record<string, string> = { new: 'جديد', awaiting_payment: 'مستني الدفع', in_progress: 'شغالين عليه', done: 'خلص', cancelled: 'اتلغى' };
const PAYMENT_LABEL: Record<string, string> = { unpaid: 'لسه', paid: 'اتسجل', refunded: 'اترجع' };

/** Marketing orders (MEDIA ZONE) for the platform team, and the package prices for those who may edit plan prices. */
export default function AdminMarketingOrders({ canPrices }: { canPrices: boolean }) {
  const t = useT();
  const [filter, setFilter] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setRows(await call<Row[]>('admin_marketing_orders', filter ? { p_status: filter } : {}));
      setOffers(await call<Offer[]>('admin_marketing_offers'));
    } catch (e) { setError(e instanceof Error ? e.message : t('حصلت مشكلة')); }
  }, [filter, t]);
  useEffect(() => { void load(); }, [load]);

  async function save(r: Row, form: HTMLFormElement) {
    const f = new FormData(form);
    if (f.get('payment') === 'refunded' && r.payment_status === 'paid') {
      if (f.get('status') !== 'cancelled' || !String(f.get('note') ?? '').trim()) {
        setError(t('اختار إلغاء الطلب وسجل تفاصيل رد المبلغ في ملاحظة الفريق.')); return;
      }
      if (!await askConfirm(t('هل رددت المبلغ فعلاً خارج التطبيق؟ الحفظ يسجل الاسترداد والإلغاء فقط.') + ' ' + r.ref, { danger: true, ok: t('تأكيد') })) return;
    }
    setBusy(true); setError('');
    try {
      const n = await call<MarketingOrder>('admin_marketing_order_update', {
        p_order: r.id, p_status: f.get('status'), p_payment_status: f.get('payment'), p_admin_note: f.get('note') || null,
        p_starts_on: f.get('starts') || null, p_ends_on: f.get('ends') || null,
      });
      setRows(list => list && list.filter(x => x.id !== n.id || !filter || n.status === filter).map(x => x.id === n.id ? { ...x, ...n, admin_note: (f.get('note') as string) || null } : x));
    } catch (e) { setError(e instanceof Error ? e.message : t('حصلت مشكلة')); }
    finally { setBusy(false); }
  }
  async function savePrice(o: Offer, form: HTMLFormElement) {
    const f = new FormData(form);
    setBusy(true); setError('');
    try {
      await call('admin_set_marketing_offer', { p_key: o.key, p_price_egp: Number(f.get('price')), p_orderable: f.get('orderable') === 'on',
        p_ad_value_egp: o.kind === 'bundle' ? Number(f.get('ad')) : null });
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : t('حصلت مشكلة')); }
    finally { setBusy(false); }
  }

  return <section className="card grid gap-2" aria-label={t('طلبات التسويق')}>
    <div className="between"><b>{t('طلبات التسويق')}</b>
      <select className="input" style={{ maxWidth: 180 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('الحالة')}>
        <option value="">{t('كل الطلبات')}</option>
        {STATUSES.map(s => <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>)}
      </select>
    </div>
    <p className="small muted">{t('الدفع بيتم مع الفريق على واتساب. سجّل الدفع هنا بعد ما الفلوس توصل فعلًا؛ التنفيذ مايبدأش قبل الدفع.')}</p>
    {error && <p className="err small" role="alert">{error}</p>}
    {rows === null && !error && <p className="muted small" role="status">{t('بنحمّل...')}</p>}
    {rows?.length === 0 && <p className="muted small">{t('مفيش طلبات.')}</p>}
    {rows?.map(r => <form key={r.id + r.status + r.payment_status} className="grid gap-1" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}
      onSubmit={(e) => { e.preventDefault(); void save(r, e.currentTarget); }}>
      <div className="between"><b dir="ltr">{r.ref}</b><span className="small num">{r.price_egp} {t('جنيه')}</span></div>
      <span className="small">{r.shop_name}{r.shop_code ? ` · ${r.shop_code}` : ''} · {r.owner_name ?? '—'} <span dir="ltr">{r.owner_phone ?? ''}</span></span>
      <span className="small">{r.kind === 'bundle' ? t('تسويق شامل') : t('إدارة صفحات')} <span dir="ltr">{r.tier}</span> · {r.duration_days} {t('يوم')} · {new Date(r.created_at).toLocaleDateString()}</span>
      <div className="row wrap">
        <select className="input" name="status" defaultValue={r.status} aria-label={t('الحالة')}>{STATUSES.map(s => <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>)}</select>
        <select className="input" name="payment" defaultValue={r.payment_status} aria-label={t('الدفع')}>{PAYMENTS.filter(s => r.status === 'done' || r.status === 'cancelled' ? s === r.payment_status : r.payment_status === 'paid' ? s !== 'unpaid' : s !== 'refunded').map(s => <option key={s} value={s}>{t(PAYMENT_LABEL[s])}</option>)}</select>
        <input className="input" type="date" name="starts" defaultValue={r.starts_on ?? ''} aria-label={t('يبدأ')} />
        <input className="input" type="date" name="ends" defaultValue={r.ends_on ?? ''} aria-label={t('ينتهي')} />
      </div>
      <input className="input" name="note" maxLength={1000} defaultValue={r.admin_note ?? ''} placeholder={t('ملاحظة للفريق')} aria-label={t('ملاحظة للفريق')} />
      <button className="btn sm" type="submit" disabled={busy}>{t('حفظ')}</button>
    </form>)}
    {canPrices && offers.length > 0 && <details>
      <summary>{t('أسعار باقات التسويق')}</summary>
      <p className="small muted">{t('تغيير السعر يسري على الطلبات الجديدة بس؛ الطلبات القديمة بسعرها.')}</p>
      {offers.map(o => <form key={o.key + o.price_egp + o.orderable + o.ad_value_egp} className="row wrap" onSubmit={(e) => { e.preventDefault(); void savePrice(o, e.currentTarget); }}>
        <span className="small" dir="ltr">{o.key}</span>
        <input className="input" type="number" name="price" min={1} max={1000000} defaultValue={o.price_egp} aria-label={t('السعر')} style={{ maxWidth: 120 }} />
        {o.kind === 'bundle' && <input className="input" type="number" name="ad" min={1} max={1000000} defaultValue={o.ad_value_egp ?? ''}
          aria-label={t('منها إعلانات')} title={t('منها إعلانات')} style={{ maxWidth: 120 }} />}
        <label className="small"><input type="checkbox" name="orderable" defaultChecked={o.orderable} /> {t('متاحة للطلب')}</label>
        <button className="btn sm ghost" type="submit" disabled={busy}>{t('حفظ')}</button>
      </form>)}
    </details>}
  </section>;
}
