'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { latinDigits } from '@/lib/format';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Campaign = {
  id: string; name: string; budget_egp: number; discount_egp: number; expires_at: string; active: boolean;
  issued: number; pending: number; paid: number; allocated_egp: number; redeemed_face_egp: number;
};
type Codes = { items: string[]; hasMore: boolean };
const EMPTY = { name: '', budget: '', discount: '', until: '' };
const number = (value: number) => value.toLocaleString(uiLocale());
const digits = (value: string) => latinDigits(value).replace(/[^0-9]/g, '');

export default function AdminCampaigns() {
  const t = useT();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const batch = useRef<{ campaign: string; quantity: string; key: string } | null>(null);
  const [codes, setCodes] = useState<{ campaign: string; page: Codes } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => call<Campaign[]>('admin_campaigns').then(setCampaigns), []);
  useEffect(() => { void load().catch((err: Error) => setError(err.message)); }, [load]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setError('');
    try { await action(); await load(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function listCodes(campaign: string, after?: string) {
    const page = await call<Codes>('admin_campaign_codes', { p_campaign: campaign, p_after: after ?? null });
    setCodes({ campaign, page });
  }

  return (
    <section className="card grid gap-3">
      <div className="between"><h2 className="h3 row"><Icon name="gift" size={22} />{t('حملات الكوبونات')}</h2>
        <button className="btn sm ghost" onClick={() => setShowForm(!showForm)} aria-expanded={showForm}>{t('حملة جديدة')}</button>
      </div>
      {showForm && <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        void run(async () => {
          const id = await call<string>('admin_campaign_create', { p_name: form.name, p_budget: Number(form.budget), p_discount: Number(form.discount), p_until: form.until });
          setForm(EMPTY); setShowForm(false); setSelected(id); setQuantity('');
        });
      }}>
        <label className="field"><span>{t('اسم الحملة')}</span>
          <input className="input" value={form.name} maxLength={80} required onChange={(event) => setForm({ ...form, name: event.target.value })} />
        </label>
        <div className="two-inputs">
          <label className="field"><span>{t('الميزانية بالجنيه')}</span>
            <input className="input" value={form.budget} inputMode="numeric" dir="ltr" maxLength={10} required onChange={(event) => setForm({ ...form, budget: digits(event.target.value) })} />
          </label>
          <label className="field"><span>{t('قيمة الكوبون بالجنيه')}</span>
            <input className="input" value={form.discount} inputMode="numeric" dir="ltr" maxLength={7} required onChange={(event) => setForm({ ...form, discount: digits(event.target.value) })} />
          </label>
        </div>
        <label className="field"><span>{t('آخر يوم للحملة')}</span>
          <input className="input" type="date" value={form.until} required onChange={(event) => setForm({ ...form, until: event.target.value })} />
        </label>
        <button className="btn sm" type="submit" disabled={busy}>{t('احفظ')}</button>
      </form>}
      {error && <p className="err" role="alert">{t(error)}</p>}
      {message && <p className="note ok" role="status">{message}</p>}
      {campaigns.map((campaign) => {
        const current = codes?.campaign === campaign.id ? codes.page : null;
        const running = campaign.active && Date.parse(campaign.expires_at) > Date.now();
        const left = campaign.budget_egp - campaign.allocated_egp;
        return (
          <article className="admin-shop" key={campaign.id}>
            <div className="between"><b>{campaign.name}</b><span className="pill">{t(running ? 'شغّالة' : 'متوقفة')}</span></div>
            <div className="between small"><span>{t('الميزانية بالجنيه')}</span><b>{number(campaign.budget_egp)}</b></div>
            <div className="between small"><span>{t('قيمة الكوبون بالجنيه')}</span><b>{number(campaign.discount_egp)}</b></div>
            <div className="between small"><span>{t('آخر يوم للحملة')}</span>
              <time dateTime={campaign.expires_at}>{new Date(Date.parse(campaign.expires_at) - 1000).toLocaleDateString(uiLocale(), { timeZone: 'Africa/Cairo' })}</time>
            </div>
            <div className="between small"><span>{t('المتبقي لإصدار كوبونات')}</span><b>{number(left)}</b></div>
            <div className="between small"><span>{t('قيمة الكوبونات المستخدمة')}</span><b>{number(campaign.redeemed_face_egp)}</b></div>
            <span className="small muted">{t('{issued} كوبون · {paid} مستخدم · {pending} في انتظار الدفع',
              { issued: number(campaign.issued), paid: number(campaign.paid), pending: number(campaign.pending) })}</span>
            <div className="chips">
              {Date.parse(campaign.expires_at) > Date.now() && <button className="btn sm ghost" disabled={busy}
                onClick={() => void run(() => call<void>('admin_campaign_set_active', { p_campaign: campaign.id, p_active: !campaign.active }))}>
                {t(campaign.active ? 'وقّف الحملة' : 'شغّل الحملة')}
              </button>}
              {running && left >= campaign.discount_egp && <button className="btn sm ghost" disabled={busy}
                onClick={() => { setSelected(selected === campaign.id ? null : campaign.id); setQuantity(''); }}>{t('إصدار كوبونات')}</button>}
              {campaign.issued > 0 && <button className="btn sm ghost" disabled={busy}
                onClick={() => { if (current) setCodes(null); else void run(() => listCodes(campaign.id)); }}>{t('أكواد الحملة')}</button>}
            </div>
            {selected === campaign.id && running && left >= campaign.discount_egp && (
              <form className="grid gap-1" onSubmit={(event) => {
                event.preventDefault();
                if (busy) return;
                void run(async () => {
                  if (!batch.current || batch.current.campaign !== campaign.id || batch.current.quantity !== quantity) {
                    batch.current = { campaign: campaign.id, quantity, key: crypto.randomUUID() };
                  }
                  const items = await call<string[]>('admin_campaign_issue', { p_campaign: campaign.id, p_quantity: Number(quantity), p_batch: batch.current.key });
                  batch.current = null;
                  setSelected(null); setCodes({ campaign: campaign.id, page: { items, hasMore: false } });
                });
              }}>
                <label className="field"><span>{t('عدد الكوبونات')}</span>
                  <input className="input" value={quantity} inputMode="numeric" maxLength={3} dir="ltr" required onChange={(event) => setQuantity(digits(event.target.value))} />
                </label>
                <button className="btn sm" type="submit" disabled={busy || !quantity}>{t('أصدر الكوبونات')}</button>
              </form>
            )}
            {current && <div className="grid gap-1">
              <textarea className="input" rows={4} dir="ltr" readOnly aria-label={t('أكواد الحملة')} value={current.items.join('\n')} />
              <div className="chips">
                <button className="btn sm ghost" onClick={async () => {
                  try { await navigator.clipboard.writeText(current.items.join('\n')); setMessage(t('اتنسخت الأكواد.')); }
                  catch { setError(t('اختار الأكواد وانسخها.')); }
                }}>{t('انسخ الأكواد')}</button>
                {current.hasMore && <button className="btn sm ghost" disabled={busy}
                  onClick={() => void run(() => listCodes(campaign.id, current.items.at(-1)))}>{t('أكواد تانية')}</button>}
              </div>
            </div>}
          </article>
        );
      })}
    </section>
  );
}
