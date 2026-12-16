'use client';
import { useCallback, useEffect, useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { type PromotionPanel, type Offer, promotionState, scopeText, dateText } from '@/lib/promotion-catalog';
import { PayNow } from './PayNow';
import { askConfirm } from '@/components/Dialogs';

export default function PromotionCatalog({ shopId }: { shopId: string }) {
  const en = usePrefs().prefs.lang === 'en';
  const c = (ar:string, english:string) => en ? english : ar;
  const [panel,setPanel]=useState<PromotionPanel>();
  const [pick,setPick]=useState<Offer>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [wallet,setWallet]=useState(true);
  const load=useCallback(async()=>{
    try { setPanel(await call<PromotionPanel>('promotion_panel',{p_shop:shopId}));setError(''); }
    catch(e){ setError((e as Error).message); }
  },[shopId]);
  useEffect(()=>{ void load();window.addEventListener('focus',load);return ()=>window.removeEventListener('focus',load); },[load]);
  async function run(fn:()=>Promise<unknown>){
    setBusy(true);setError('');
    try{await fn();setPick(undefined);await load();}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const money=(n:number)=>new Intl.NumberFormat(en?'en-EG':'ar-EG',{style:'currency',currency:'EGP',maximumFractionDigits:0}).format(n);
  if(!panel) return <p role="status">{error || c('لحظة...','Loading…')}</p>;
  const offers=panel.social && panel.offers.length ? [{...panel.offers[0],price:0,included:true},...panel.offers] : panel.offers;
  const accounts=panel.targets?.accounts ?? [];
  const hasWallet=accounts.some(a=>a.vodafone), hasInsta=accounts.some(a=>a.instapay);
  const vf=hasWallet && (!hasInsta || wallet);
  const targets={...panel.targets, accounts:accounts.filter(a=>vf?a.vodafone:a.instapay).map(a=>({...a,vodafone:vf,instapay:!vf}))};
  return <div className="grid gap-3">
    <button className="btn sm ghost" disabled={busy} onClick={()=>void load()}>{c('حدّث البيانات','Refresh')}</button>
    {error && <p role="alert" className="err">{error}</p>}
    {panel.orders.map(o=><section className="card grid gap-2" key={o.id}>
      <b dir="ltr">{o.code} · V-{o.ref}</b>
      <span>{promotionState(o.status,en)} · {money(o.price)}</span>
      {o.reason && <p className="note warn">{o.reason}</p>}
      {o.badge_end && <span>{c('التوثيق','Badge')} · {o.badge_live?c('نشط','Active'):c('غير نشط','Inactive')} · {dateText(o.badge_end,en)}</span>}
      {o.ad_days>0 && <><span>{scopeText(o,en)} · {o.gov_name && o.scope==='governorate' ? o.gov_name : ''}</span>
        <p style={{overflowWrap:'anywhere'}}>{o.creative}</p>
        {o.ad_end && <span>{o.ad_live?c('الإعلان نشط','Ad active'):c('الإعلان غير نشط','Ad inactive')} · {dateText(o.ad_end,en)} · {c('مرات تقديم الإعلان','Ad deliveries')} {o.served}</span>}</>}
      {o.status==='reserved' && panel.eligible && (hasWallet || hasInsta ?
        <PayNow key={String(vf)} inv={{id:o.id,plan:o.code,plan_name:o.code,egp:o.price,provider:vf?'vodafone_cash':'instapay',cycle:'month',submitted_at:null,status:'pending',created_at:o.created_at}}
          targets={targets} item={o.code} period={o.badge_days+c(' يوم توثيق · ',' badge days · ')+scopeText(o,en)} onSent={()=>void load()} onSwitch={async()=>setWallet(!wallet)}
          hideSwitch={!hasWallet || !hasInsta} submitProof={async(phone,mime,image,to)=>{
            await call('promotion_transfer',{p_order:o.id,p_payer:phone,p_mime:mime,p_image:image,p_to:to,p_method:vf?'vodafone_cash':'instapay'});
          }}/> : <p>{c('مفيش حساب استلام متاح دلوقتي.','No receiving account available.')}</p>)}
      {['identity','content','reserved'].includes(o.status) && <button className="btn sm danger" disabled={busy} onClick={async()=>{
        if(await askConfirm(c('تلغي الطلب؟ لو حوّلت متلغيش وكلّم الدعم.','Cancel this request? If you paid, contact support instead.')))
          void run(()=>call('promotion_review',{p_order:o.id,p_action:'cancel'}));
      }}>{c('إلغاء الطلب','Cancel request')}</button>}
    </section>)}
    {!panel.eligible && <p className="note">{c('الترويج متاح للمحلات الجديدة المؤهلة للظهور على إحلقلي.','Only eligible new public shops can promote.')}</p>}
    <p className="small muted">{c('مراجعة الهوية والإعلان وحجز المكان قبل الدفع. مفيش استرداد للإعلانات أو تجديد تلقائي. التجديد والترقية بطلب جديد بعد انتهاء الحملة.','Identity and ad review and reservation precede payment. Ads are non-refundable. Renew or upgrade manually after expiry.')}</p>
    {offers.map(f=><section className="card grid gap-2" key={f.code+String(f.included)}>
      <h3 dir="ltr" className="h3">{f.code}</h3>
      <b>{f.included?c('ضمن إدارة الصفحات PRO','Included with social PRO'):money(f.price)}</b>
      <span>{c('شارة بعد التحقق من الهوية','Badge after identity review')} · {f.badge_days} {c('يوم','days')}</span>
      <span>{scopeText(f,en)}</span>
      {panel.can_request && <button className="btn sm" disabled={busy} onClick={()=>setPick(f)}>{c('طلب المراجعة','Request review')}</button>}
      {pick?.code===f.code && pick?.included===f.included && panel.can_request && <form className="grid gap-2" onSubmit={e=>{
        e.preventDefault();const data=new FormData(e.currentTarget);
        void run(()=>call('promotion_request',{p_shop:shopId,p_code:f.code,p_identity:String(data.get('identity')??''),
          p_creative:String(data.get('creative')??''),...(f.included && panel.social && panel.offers.length ? {p_social:panel.social}:{})}));
      }}>
        <label className="field">{c('اسم المسؤول وصفته بالمحل للتواصل والتحقق. بلاش أرقام بطاقات أو بيانات حساسة.','Contact name and role for review. Do not enter sensitive data or ID numbers.')}
          <input className="input" name="identity" maxLength={500} required/></label>
        {f.ad_days>0 && <label className="field">{c('نص الإعلان','Ad copy')}<textarea className="input" name="creative" maxLength={300} required/></label>}
        <button className="btn" disabled={busy}>{c('إرسال للمراجعة','Submit for review')}</button>
      </form>}
    </section>)}
    <p className="small muted">{c('التوثيق مش ضمان لجودة الخدمة، والإعلان مبيضمنش عدد حجوزات.','Verification does not guarantee service quality or a booking count.')}</p>
  </div>;
}
