'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

type Ad = { shop: string; slug: string; creative: string; scope: string; end: string };
export default function PromotionSlot() {
  const {location}=useSession();
  const en=usePrefs().prefs.lang==='en';
  const lat=location?.lat, lng=location?.lng;
  const [ad,setAd]=useState<Ad|null>(null);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    setAd(null);
    void call<Ad|null>('promotion_slot',lat!=null && lng!=null?{p_lat:lat,p_lng:lng}:{}).then(row=>{
      if(!active || !row?.slug)return;
      const left=Date.parse(row.end)-Date.now();
      if(left>0){
        setAd(row);
        timer=setTimeout(()=>setAd(null),Math.min(left,2147483647));
      }
    }).catch(()=>undefined);
    return ()=>{active=false;clearTimeout(timer);};
  },[lat,lng]);
  if(!ad)return null;
  return <aside className="card grid gap-2" style={{borderInlineStart:'4px solid var(--accent)',overflowWrap:'anywhere'}}>
    <strong className="small">{en?'Paid ad':'إعلان مدفوع'} · {ad.scope==='egypt'?(en?'Egypt':'مصر'):(en?'Your governorate':'محافظتك')}</strong>
    <Link href={'/s/'+encodeURIComponent(ad.slug)} className="grid gap-1"><b>{ad.shop}</b><span>{ad.creative}</span></Link>
  </aside>;
}
