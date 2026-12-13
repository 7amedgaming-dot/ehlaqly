'use client';
import { useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import BookingTicketDetails from '@/components/BookingTicketDetails';
import { HomeSummaryView } from '@/components/barber/HomeSummary';
import { RequestCard } from '@/components/barber/desk/requests';
import { QueueTab } from '@/components/barber/desk/QueueTab';
import QuickSaleView from '@/components/barber/QuickSaleView';
import { SummaryCard } from '@/components/barber/AccExtras';
import CatalogItemRow from '@/components/barber/CatalogItemRow';
import { SlipView } from '@/components/barber/PaySlips';

// Fictional fixtures only. No live query, session, shop identifier or mutation callback.
const TABS = [
 ['customer','تطبيق الزبائن','Customer app'], ['home','الرئيسية للحلاق','Barber home'],
 ['requests','الحجوزات','Bookings'], ['queue','الدور والكراسي','Queue & chairs'],
 ['pos','المبيعات','Sales'], ['accounts','الحسابات','Accounts'],
 ['stock','المخزون','Inventory'], ['staff','إدارة العمال','Staff'],
] as const;
const noop = () => {};
const neverAct = async () => false;
const date = '2027-01-15T16:30:00.000Z';
export default function SignatureDemo() {
 const { prefs } = usePrefs();
 const en = prefs.lang === 'en';
 const [active,setActive]=useState<typeof TABS[number][0]>('customer');
 const sample=en?'Demo customer':'زبون تجريبي', shop=en?'Demo shop':'محل تجريبي', worker=en?'Demo barber':'حلاق تجريبي';
 const current=TABS.find(([k])=>k===active)!;
 return <div className="signature-demo" data-testid="signature-product-demo">
  <div className="signature-demo-tabs" aria-label={en?'Choose a product screen':'اختار شاشة من المنتج'}>
   {TABS.map(([k,ar,english])=><button type="button" key={k} aria-pressed={active===k} onClick={()=>setActive(k)}>{en?english:ar}</button>)}
  </div>
  <div className="signature-demo-device">
   <div className="signature-demo-top"><span className="signature-dot"/><b>{en?current[2]:current[1]}</b><span>{en?'Demo data · read only':'بيانات تجريبية · للعرض فقط'}</span></div>
   <div className="signature-demo-content" data-demo-screen={active}>
    {active==='customer'&&<BookingTicketDetails reference="DEMO" bookingNo={24} customer={sample} people={1} shop={shop} lat={null} lng={null} appointment={date} turn={3}/>}
    {active==='home'&&<HomeSummaryView requests={3} queue={2} free={1} chairs={3} confirmed={8} showMoney show={()=>false} onGo={noop} d={{bookings:8,served:5,sales:{total:1250}}}/>}
    {active==='requests'&&<RequestCard preview shopId="demo" act={neverAct} r={{request_id:'demo',booking_no:24,name:sample,people:1,requested_at:date,scheduled_at:date,price:100,duration_min:30,members:[{services:['hair'],price:100}],no_shows:0,visits:0}}/>}
    {active==='queue'&&<QueueTab preview act={neverAct} st={{chairs:[{id:'demo-1',position:0,barber:worker,status:'free'},{id:'demo-2',position:1,barber:en?'Chair 2':'كرسي ٢',status:'busy'},{id:'demo-3',position:2,barber:en?'Chair 3':'كرسي ٣',status:'off'}],queue:[{id:'demo-q',no:3,start_min:15,name:sample,services:['hair'],checked_in:true}]}}/>}
    {active==='pos'&&<QuickSaleView preview quick={{amount:'150',pay:'cash',key:'demo',name:'',phone:''}} onChange={noop} onSell={noop} onDetailed={noop}/>}
    {active==='accounts'&&<SummaryCard d={0} s={{sales:1250,cogs:100,gross:1150,expenses:150,expenses_pending:0,staff:250,net:750,received:1250,tips:0,debts:0}}/>}
    {active==='stock'&&<div className="grid gap-2">{[{id:'demo-a',name:en?'Shampoo':'شامبو',stock:12,low:false},{id:'demo-b',name:en?'Hair wax':'شمع شعر',stock:1,low:true}].map(i=><CatalogItemRow key={i.id} preview owner kind="product" onOpen={noop} i={{...i,kind:'product',description:'',category:'',photo_url:null,cost:30,price:60,track_stock:true,low_stock:3,active:true}}/>)}</div>}
    {active==='staff'&&<SlipView preview s={{id:'demo',month:'2027-01',due:1800,final:false,approved_at:date,paid_at:null,snapshot:{barber:worker,salary:1500,commission:300,bonus:0,advances:0,deductions:0,paid:0,due:1800,sales:3000}}}/>}
   </div>
  </div>
 </div>;
}
