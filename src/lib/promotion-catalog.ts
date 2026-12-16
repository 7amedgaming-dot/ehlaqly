import type { Targets } from '@/components/barber/PayNow';

export type Offer = {code:string;price:number;badge_days:number;ad_days:number;scope:'none'|'governorate'|'egypt';included?:boolean};
export type Promotion = Offer & {id:string;ref:number;shop_name:string;identity_note:string;creative:string;gov_name:string;status:string;created_at:string;
  badge_end:string|null;ad_end:string|null;reason:string|null;served:number;ad_live:boolean;badge_live:boolean};
export type PromotionPanel = {eligible:boolean;can_request:boolean;targets:Targets;offers:Offer[];orders:Promotion[];social:string|null};

export function canPreviewPromotion(owner:boolean,plan:string,ios:boolean) {
  return owner && plan !== 'system' && !ios;
}
const labels:Record<string,[string,string]>={
  identity:['مراجعة الهوية','Identity review'], content:['مراجعة الإعلان والسعة','Ad and capacity review'],
  reserved:['جاهز للدفع','Ready for payment'], proof:['مراجعة التحويل','Transfer review'],
  live:['تم التفعيل','Activated'], ended:['انتهى','Ended'], rejected:['مرفوض','Rejected'], cancelled:['ملغي','Cancelled'],
};
export const promotionState=(key:string,en:boolean)=>labels[key]?.[en?1:0]??key;
export function scopeText(f:Offer,en:boolean){
  if(f.scope==='none') return en?'No ad':'بدون إعلان';
  const place=f.scope==='egypt'?(en?'Egypt':'كل مصر'):(en?'Shop governorate':'محافظة المحل');
  return place+' · '+f.ad_days+(en?' days':' يوم');
}
export function dateText(iso:string,en:boolean){
  const d=new Date(iso),days=Math.max(0,Math.ceil((+d-Date.now())/86400000));
  return d.toLocaleString(en?'en-EG':'ar-EG',{timeZone:'Africa/Cairo',dateStyle:'medium',timeStyle:'short'})+
    (days?' · '+days+(en?' days left':' يوم متبقي'):'');
}
