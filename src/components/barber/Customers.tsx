'use client';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { InvoiceView } from './Invoice';
import { fmtTime, money, n, payLabel, type Customer, type Invoice } from './pos-lib';

type Detail = { id: string; name: string; phone: string | null; notes: string; created_at: string; visits: number; spent: number;
  top: { name: string; kind: string; n: number }[]; invoices: Invoice[] };

/** دفتر الزباين: add, search by name or phone, visit history, what they had, total spent, private notes. */
export default function Customers({ shopId }: { shopId: string }) {
  const translate = useT();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Customer[] | null>(null);
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const load = useCallback(() => call<Customer[]>('shop_customer_search', { p_shop: shopId, p_q: q }).then(setList).catch(() => setList([])), [shopId, q]);
  useEffect(() => { const t = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  if (open) return <CustomerCard shopId={shopId} id={open === 'new' ? null : open} onBack={() => { setOpen(null); void load(); }} onSaved={(id) => setOpen(id)} />;
  return (
    <div className="grid gap-3">
      <div className="between"><h2 className="desk-h"><Icon name="users" size={22} />{translate('الزباين')}</h2>
        <button className="btn sm" onClick={() => setOpen('new')}><Icon name="plus" size={16} />{translate('زبون جديد')}</button></div>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={translate('دوّر بالاسم أو رقم الموبايل')} aria-label={translate('دوّر')} />
      {!list ? <div className="empty">{translate('بنحمّل...')}</div> : !list.length ? (
        <div className="empty-ico"><Icon name="users" size={40} /><span>{q ? 'مفيش زبون كده.' : 'كل زبون بتكتب رقمه في الفاتورة بيتسجل هنا لوحده.'}</span></div>
      ) : list.map((c) => (
        <button key={c.id} className="mg-row" onClick={() => setOpen(c.id)}>
          <span className="mg-thumb"><Icon name="user" size={20} /></span>
          <span className="mg-main"><b>{c.name || 'زبون'}</b><span className="small muted num" dir="ltr" style={{ textAlign: 'end' }}>{c.phone ?? ''}</span></span>
          <span className="mg-end"><b className="num">{money(c.spent ?? 0)}</b><span className="small muted">{n(c.visits ?? 0)}{' '}{translate('زيارة')}</span></span>
        </button>
      ))}
    </div>
  );
}

function CustomerCard({ shopId, id, onBack, onSaved }: { shopId: string; id: string | null; onBack: () => void; onSaved: (id: string) => void }) {
  const translate = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [f, setF] = useState({ name: '', phone: '', notes: '' });
  const [edit, setEdit] = useState(!id);
  const [inv, setInv] = useState<Invoice | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    if (!id) return;
    const x = await call<Detail>('shop_customer_get', { p_customer: id });
    setD(x); setF({ name: x.name, phone: x.phone ?? '', notes: x.notes });
  }, [id]);
  useEffect(() => { void load().catch((e) => setMsg({ ok: false, t: (e as Error).message })); }, [load]);
  const save = async () => {
    setMsg(null);
    try {
      const c = await call<{ id: string }>('shop_customer_save', { p_shop: shopId, p_id: id, p_name: f.name, p_phone: f.phone || null, p_notes: f.notes });
      setEdit(false); setMsg({ ok: true, t: 'اتحفظ.' });
      if (!id) onSaved(c.id); else void load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  if (inv) return <InvoiceView r={{ ...inv }} closeLabel="رجوع للزبون" onClose={() => { setInv(null); void load(); }} />;
  return (
    <div className="grid gap-3">
      <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={onBack}><Icon name="arrowBack" size={16} />{translate('الزباين')}</button>
      {edit ? (
        <section className="card grid gap-3">
          <b>{id ? 'عدّل بيانات الزبون' : translate('زبون جديد')}</b>
          <input className="input" placeholder={translate('الاسم')} maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className="input num" dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+]/g, '').slice(0, 16) })} />
          <label className="field"><span className="small muted">{translate('ملاحظات خاصة (محدش يشوفها غير المحل)')}</span>
            <textarea className="input" rows={3} maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={translate('مثلاً: بيحب الدقن قصيرة، حساس من الصبغة')} /></label>
          {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
          <div className="actions two"><button className="btn" onClick={save}>{translate('احفظ')}</button><button className="btn ghost" onClick={() => (id ? setEdit(false) : onBack())}>{translate('رجوع')}</button></div>
        </section>
      ) : d && (
        <>
          <section className="card grid gap-2">
            <div className="between"><h2 className="h3">{d.name || 'زبون'}</h2><button className="btn sm ghost" onClick={() => setEdit(true)}><Icon name="edit" size={16} />{translate('عدّل')}</button></div>
            {d.phone && <div className="row"><a className="btn sm ghost" href={`tel:${d.phone}`}><Icon name="phone" size={16} /><span className="num" dir="ltr">{d.phone}</span></a></div>}
            {d.notes && <p className="note"><Icon name="edit" size={16} /><span>{d.notes}</span></p>}
            {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
          </section>
          <div className="kpi-row">
            <div className="kpi"><Icon name="ticket" size={20} /><b className="num">{n(d.visits)}</b><span>{translate('زيارة')}</span></div>
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(d.spent)}</b><span>{translate('جنيه صرفهم')}</span></div>
          </div>
          {d.top.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="star" size={20} />{translate('بياخد إيه')}</h2>
              {d.top.map((t) => <div key={t.name + t.kind} className="between"><span>{t.name}</span><b className="num">{n(t.n)}{' '}{translate('مرة')}</b></div>)}
            </section>
          )}
          <h2 className="desk-h"><Icon name="receipt" size={20} />{translate('الزيارات')}</h2>
          {!d.invoices.length ? <div className="empty">{translate('لسه مفيش فواتير للزبون ده.')}</div> : d.invoices.map((r) => (
            <button key={r.id} className={`qitem receipt-row${r.voided_at ? ' voided' : ''}`} onClick={() => setInv(r)}>
              <span className="qno num">#{r.no}</span>
              <div className="qmain"><b>{fmtTime(r.created_at)}</b>{r.items.map((i) => i.name).join(' + ')} · {payLabel(r.pay_method)}</div>
              <b className="num">{r.voided_at ? 'ملغية' : money(r.total)}</b>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
