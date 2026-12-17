'use client';
import {useCallback,useEffect,useState} from 'react';
import {usePrefs} from '@/lib/prefs-context';
import {call} from '@/lib/sb';
import {type PromotionPanel,promotionState,scopeText,dateText} from '@/lib/promotion-catalog';
import {askConfirm} from './Dialogs';

type Proof={payer:string;method:string;to:string;mime:string;image:string};

export default function AdminPromotions({payments=false}:{payments?:boolean}){
  const en=usePrefs().prefs.lang==='en';
  const c=(ar:string,english:string)=>en?english:ar;
  const [panel,setPanel]=useState<PromotionPanel>();
  const [proof,setProof]=useState<{id:string;data:Proof}>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const load=useCallback(async()=>{
    try{setError('');setProof(undefined);setPanel(await call<PromotionPanel>('promotion_panel',{p_payments:payments}));}
    catch(e){setError((e as Error).message);}
  },[payments]);
  useEffect(()=>{void load();},[load]);
  async function review(id:string,action:string,text:string,reason?:string){
    if(!await askConfirm(text))return;
    setBusy(true);setError('');
    try{await call('promotion_review',{p_order:id,p_action:action,p_reason:reason??''});await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <details className="card">
    <summary className="desk-h">{payments?c('تحويلات التوثيق والإعلانات','Promotion payments'):c('طلبات التوثيق والإعلانات','Verification and advertising')} ({panel?.orders?.length??0})</summary>
    <div className="grid gap-2">
      <button className="btn sm ghost" disabled={busy} onClick={()=>void load()}>{c('حدّث البيانات','Refresh')}</button>
      {error&&<p role="alert" className="err">{error}</p>}
      {!payments&&!!panel?.offers?.length&&<section className="card grid gap-2">
        <b>{c('أسعار التوثيق والإعلانات','Verification and advertising prices')}</b>
        <span className="small muted">{c('مضاعفات 50 جنيه. السعر الجديد بيسري على الطلبات الجديدة بس.','Multiples of 50 EGP. A new price applies to new orders only.')}</span>
        {panel.offers.map(f=><form key={f.code+f.price} className="row wrap" onSubmit={async e=>{
          e.preventDefault();setBusy(true);setError('');
          try{await call('admin_set_promotion_price',{p_code:f.code,p_price:Number(new FormData(e.currentTarget).get('price'))});await load();}
          catch(err){setError((err as Error).message);}finally{setBusy(false);}
        }}>
          <label className="field"><span className="small muted" dir="ltr">{f.code}</span>
            <input name="price" className="input num" dir="ltr" inputMode="numeric" defaultValue={f.price} required pattern="[0-9]+" style={{maxWidth:120}}/></label>
          <button className="btn sm" disabled={busy}>{c('حفظ','Save')}</button>
        </form>)}
      </section>}
      {panel?.orders?.map(o=><section key={o.id} className="card grid gap-2" style={{overflowWrap:'anywhere'}}>
        <b>{o.shop_name} · V-{o.ref} · <bdi dir="ltr">{o.code}</bdi> · {o.price} {c('جنيه','EGP')}</b>
        <span>{promotionState(o.status,en)} · {scopeText(o,en)} · {o.gov_name}</span>
        {!payments&&<p>{o.identity_note}</p>}
        {o.creative&&<blockquote>{o.creative}</blockquote>}
        {o.reason&&<p className="note warn">{o.reason}</p>}
        {o.badge_end&&<span>{c('نهاية الشارة','Badge ends')} · {dateText(o.badge_end,en)}</span>}
        {o.ad_end&&<span>{o.ad_live?c('الإعلان نشط','Ad live'):c('الإعلان غير نشط','Ad inactive')} · {dateText(o.ad_end,en)} · {c('مرات تقديم الإعلان','Ad deliveries')} {o.served}</span>}
        {!payments&&o.status==='identity'&&<button className="btn sm" disabled={busy} onClick={()=>void review(o.id,'identity',c('راجعت هوية المسؤول وملكية المحل؟','Have you checked the identity and ownership?'))}>{c('تأكيد الهوية بعد التحقق','Approve verified identity')}</button>}
        {!payments&&o.status==='content'&&<button className="btn sm" disabled={busy} onClick={()=>void review(o.id,'content',c('تعتمد الإعلان وتحجز مكان قبل الدفع؟','Approve the ad and reserve a slot?'))}>{c('اعتماد الإعلان وحجز السعة','Approve and reserve')}</button>}
        {payments&&o.status==='proof'&&(proof?.id===o.id?<>
          <span dir="ltr">{proof.data.method} · {proof.data.payer} → {proof.data.to}</span>
          <img src={'data:'+proof.data.mime+';base64,'+proof.data.image} alt={c('إثبات التحويل','Receipt')} style={{maxWidth:'100%',maxHeight:500,objectFit:'contain'}}/>
          <button className="btn" disabled={busy} onClick={()=>void review(o.id,'confirm',c('اتأكدت إن المبلغ كامل وصل للحساب؟ هيبدأ التفعيل فورًا.','Has the full amount arrived? Activation starts immediately.'))}>{c('تأكيد وصول المبلغ','Confirm funds received')}</button>
        </>:<button className="btn sm ghost" onClick={async()=>{
          try{const data=await call<Proof>('promotion_receipt',{p_order:o.id});if(data)setProof({id:o.id,data});}
          catch(e){setError((e as Error).message);}
        }}>{c('مراجعة الإثبات','Review proof')}</button>)}
        {((!payments&&['identity','content'].includes(o.status))||(payments&&o.status==='proof'))&&<form className="grid gap-2" onSubmit={e=>{
          e.preventDefault();void review(o.id,payments?'resubmit':'reject',c('تأكيد القرار وإبلاغ المالك؟','Confirm and notify owner?'),String(new FormData(e.currentTarget).get('reason')));
        }}>
          <label className="field">{c('سبب القرار','Reason')}<input name="reason" className="input" required maxLength={500}/></label>
          <button className="btn sm danger" disabled={busy}>{payments?c('طلب إثبات جديد','Request new proof'):c('رفض الطلب','Reject')}</button>
        </form>}
      </section>)}
    </div>
  </details>;
}
