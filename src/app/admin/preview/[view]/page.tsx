'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { usePrefs } from '@/lib/prefs-context';
import { call, sb, whoami } from '@/lib/sb';
import { setView } from '@/lib/auth';
import { deskAllows, deskNav, deskStart, hasMarketplace, shopTabsFor } from '@/lib/desk-access';
import type { PublicPlan } from '@/lib/plans';
import Icon from '@/components/Icon';
import HeaderTools from '@/components/HeaderTools';
import HomeLogo from '@/components/HomeLogo';
import { Loading } from '@/components/ui';
import BookingTicketDetails from '@/components/BookingTicketDetails';
import { BookingSteps, type BookingLook } from '@/components/shop/BookingSteps';
import { ShopPrices, ShopFacts, ShopBarbers } from '@/components/shop/ShopSections';
import { AccountSection, AccountDisclosure } from '@/components/AccountMenu';
import type { PublicShop } from '@/components/LiveShop';
import Assistant from '@/components/Assistant';
import ShopCard from '@/components/ShopCard';
import { canReach, type BookStep } from '@/lib/booking-steps';
import { HomeSummaryView } from '@/components/barber/HomeSummary';
import { RequestCard } from '@/components/barber/desk/requests';
import { QueueTab } from '@/components/barber/desk/QueueTab';
import QuickSaleView from '@/components/barber/QuickSaleView';
import { SummaryCard } from '@/components/barber/AccExtras';
import CatalogItemRow from '@/components/barber/CatalogItemRow';
import { SlipView } from '@/components/barber/PaySlips';
import { InvoiceView } from '@/components/barber/Invoice';
import { CustomerRow } from '@/components/barber/Customers';
import ServiceRow from '@/components/barber/ServiceRow';
import Customize from '@/components/barber/Customize';
import type { Service } from '@/components/barber/pos-lib';
import { DeskNav, type Tab } from '@/components/barber/desk/nav';
import { previewSections, type PreviewSection } from '@/lib/admin-preview';
import '../../../barber/barber.css';

const noop = () => {};
const neverAct = async () => false;
const date = '2027-01-15T16:30:00.000Z';
const demoServices: Service[] = [{key:'hair',name:'قص شعر',price:100,duration_min:30},{key:'beard',name:'دقن',price:50,duration_min:15}]
  .map(s=>({...s,custom:false,chair_id:null,listed:true,active:true,offered:true,description:'',photo_url:null}));
const totals = {sales:1250,cogs:100,gross:1150,expenses:150,expenses_pending:0,staff:250,net:750,received:1250,tips:0,debts:0};

/** Verify actual server identity and MFA before mounting any preview. Never impersonate a shop or customer. */
export default function AdminPreview() {
  const { view } = useParams<{ view: string }>();
  const { me, startupRole } = useSession();
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const say = (ar: string, english: string) => en ? english : ar;
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  const [planError, setPlanError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (startupRole !== 'admin' || !me.loggedIn || me.role !== 'admin') return;
    let active = true;
    const verify = async () => {
      try {
        const [identity, platform] = await Promise.all([whoami(), sb().rpc('platform_me')]);
        if (active) {
          const ok = !!identity?.is_admin && !platform.error && platform.data?.aal_ok === true;
          if (ok) setView('admin');
          setAuthorized(ok);
        }
      } catch { if (active) setAuthorized(false); }
    };
    void verify();
    const { data: listener } = sb().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setAuthorized(false);
      if (event === 'USER_UPDATED') { setAuthorized(null); setRetry(n => n + 1); }
    });
    window.addEventListener('focus', verify);
    return () => { active = false; listener.subscription.unsubscribe(); window.removeEventListener('focus', verify); };
  }, [startupRole, me.loggedIn, me.role, retry]);

  useEffect(() => {
    if (!authorized || startupRole !== 'admin' || !me.loggedIn || me.role !== 'admin' || view !== 'barber') return;
    let active = true;
    void call<PublicPlan[]>('plans_public').then(value => { if (active) { setPlans(value); setPlanError(false); } })
      .catch(() => { if (active) setPlanError(true); });
    return () => { active = false; };
  }, [authorized, startupRole, me.loggedIn, me.role, view, retry]);

  const valid = view === 'barber' || view === 'customer';
  const admin = me.loggedIn && me.role === 'admin' && startupRole === 'admin';
  return <div className="dash">
    <header className="dash-top"><div className="dash-inner dash-head" style={{flexWrap:'wrap'}}>
      <HomeLogo sub={say('معاينة الإدارة','Admin preview')} />
      {admin && authorized && <HeaderTools />}
      <Link className="btn sm ghost" href="/admin" onClick={() => setView('admin')}>{say('العودة للإدارة','Back to admin')}</Link>
    </div></header>
    <main id="main" tabIndex={-1} className="dash-inner dash-body grid gap-3">
      {valid && (startupRole === 'pending' || (admin && authorized === null)) ? <Loading /> :
      !valid || !admin || !authorized ? <div className="card grid gap-2" role="alert">
        <b>{say('المعاينة للإدارة فقط بعد التحقق','Preview is restricted to verified admins')}</b>
        {admin && <button className="btn ghost" onClick={() => {setAuthorized(null);setRetry(n=>n+1);}}>{say('تحقق مرة أخرى','Verify again')}</button>}
      </div> : <>
        <div className="note" role="status" data-testid="admin-preview-banner">
          <Icon name="eye" size={18} /> {say('وضع المعاينة — بيانات تجريبية للعرض فقط، لا توجد عمليات حقيقية','Preview mode — fictional data only, no real transactions')}
        </div>
        {view === 'customer' ? <CustomerPreview key="customer" /> : planError ? <div className="card grid gap-2" role="alert">
          {say('تعذر تحميل الباقات الحالية','Could not load current plans')}
          <button className="btn ghost" onClick={() => {setPlanError(false);setRetry(n=>n+1);}}>{say('حاول تاني','Try again')}</button>
        </div> : plans === null ? <Loading /> : <BarberPreview key="barber" plans={plans} />}
        <Assistant key={view} role={view as 'barber' | 'customer'} preview />
      </>}
    </main>
  </div>;
}

function BarberPreview({plans}: {plans: PublicPlan[]}) {
  const {prefs,t}=usePrefs();
  const en=prefs.lang==='en';
  const say=(ar:string,english:string)=>en?english:ar;
  const [key,setKey]=useState<string>('');
  const plan=plans.find(p=>p.key===key)??plans[0];
  if(!plan) return <div className="card">{say('لا توجد باقات متاحة للمعاينة','No plans available to preview')}</div>;
  return <>
    <label className="field"><span>{say('اختار باقة الحلاق للمعاينة','Choose barber plan to preview')}</span>
      <select className="input" value={plan.key} onChange={e=>setKey(e.target.value)}>
        {plans.map(p=><option key={p.key} value={p.key}>{en?(p.name_en??p.name):t(p.name)}</option>)}
      </select>
    </label>
    <BarberScreens key={plan.key} plan={plan}/>
  </>;
}

function BarberScreens({plan}: {plan:PublicPlan}) {
  const {prefs,t}=usePrefs();
  const en=prefs.lang==='en';
  const say=(ar:string,english:string)=>en?english:ar;
  const sample=say('زبون تجريبي','Demo customer'), worker=say('حلاق تجريبي','Demo barber');
  const sections=previewSections(plan);
  const allowed=(k:PreviewSection)=>sections.some(s=>s.k===k);
  const items=deskNav(plan.key,plan.mode,deskAllows(plan.mode,plan.tier,'queue',plan.features)).filter(i=>i.k==='more'||sections.some(s=>s.k===i.k));
  const [tab,setTab]=useState<Tab>(()=>{
    const start=deskStart(plan.key,plan.mode,null,k=>sections.some(s=>s.k===k));
    return sections.some(s=>s.k===start)?start as Tab:'dash';
  });
  const section=sections.find(s=>s.k===tab);
  const visible=tab==='more'||!!section;
  const go=(k:Tab)=>{if(k==='more'||sections.some(s=>s.k===k))setTab(k);};
  return <div className="desk" data-testid="barber-role-preview">
    <DeskNav tab={tab} setTab={go} items={items} badge={allowed('requests')?1:0}
      sections={sections.filter(s=>!items.some(i=>i.k===s.k))} favorites={[]} sub={[]} section="" setSection={noop}/>
    <div className="grid gap-3" style={{minWidth:0}}>
      <div className="card between"><b>{say('محل تجريبي','Demo shop')}</b><span className="pill">{en?(plan.name_en??plan.name):t(plan.name)}</span></div>
      {tab==='more'||!visible ? <div className="card grid gap-2">{sections.map(s=><button key={s.k} className="btn ghost" onClick={()=>go(s.k)}><Icon name={s.icon}/>{t(s.label)}</button>)}</div> :
      tab==='dash'||tab==='stats' ? (allowed('requests')?
        <HomeSummaryView requests={1} queue={allowed('queue')?2:null} free={1} chairs={3} confirmed={8} showMoney={allowed('report')} show={k=>sections.some(s=>s.k===k)} onGo={go} d={{bookings:8,served:5,sales:{total:1250}}}/>:
        <SummaryCard d={0} s={totals}/>) :
      tab==='requests'||tab==='log' ? <RequestCard preview shopId="demo" act={neverAct} big={plan.mode==='simple'} r={{request_id:'demo',booking_no:24,name:sample,people:1,requested_at:date,scheduled_at:date,price:100,duration_min:30,members:[{services:['hair'],price:100}],no_shows:0,visits:0}}/> :
      tab==='queue' ? <QueueTab preview act={neverAct} st={{chairs:[{id:'demo-1',position:0,barber:worker,status:'free'},{id:'demo-2',position:1,barber:say('كرسي ٢','Chair 2'),status:'busy'}],queue:[{id:'demo-q',no:3,start_min:15,name:sample,services:['hair'],checked_in:true}]}}/> :
      tab==='pos' ? <QuickSaleView preview quick={{amount:'150',pay:'cash',key:'demo',name:'',phone:''}} onChange={noop} onSell={noop} onDetailed={noop}/> :
      tab==='accounts'||tab==='report' ? <SummaryCard d={0} s={totals}/> :
      tab==='products'||tab==='drinks' ? <CatalogItemRow preview owner kind={tab==='drinks'?'drink':'product'} onOpen={noop} i={{id:'demo-a',name:say('شامبو','Shampoo'),stock:12,low:false,kind:tab==='drinks'?'drink':'product',description:'',category:'',photo_url:null,cost:30,price:60,track_stock:true,low_stock:3,active:true}}/> :
      tab==='invoices' ? <InvoiceView preview onClose={noop} r={{id:'demo',no:24,barber:worker,customer_name:sample,customer_phone:null,customer_id:null,source:'street',items:demoServices.map(s=>({kind:'service',key:s.key,name:s.name,price:s.price,qty:1})),discount:0,total:150,pay_method:'cash',note:'',created_at:date,ticket_id:null,voided_at:null,void_reason:'',shop_name:say('محل تجريبي','Demo shop')}}/> :
      tab==='customers' ? <div className="grid gap-2">{[{id:'demo-c1',name:sample,phone:null,visits:6,spent:900,auto_tag:'regular',tags:['vip']},{id:'demo-c2',name:say('زبون جديد','New customer'),phone:null,visits:1,spent:100,auto_tag:'new'}].map(c=><CustomerRow key={c.id} preview c={c} onOpen={noop}/>)}</div> :
      tab==='services' ? <div className="grid gap-2">{demoServices.map(s=><ServiceRow key={s.key} preview owner s={s} cost={null} onOpen={noop}/>)}</div> :
      tab==='custom' ? <Customize shopId="demo" owner custom={{tier:plan.tier,hide:[],receipt_note:''}} onSaved={noop} preview={[{barber:worker,invoices:18,total:2700,commission_pct:20,commission:540}]}/> :
      tab==='shop' ? <div className="grid gap-2">
        {shopTabsFor(plan.mode==='simple',true,hasMarketplace(plan.key,plan.features),true).map(([k,label,icon])=><button key={k} className="mg-row" disabled><span className="mg-thumb"><Icon name={icon} size={20}/></span><span className="mg-main"><b>{t(label)}</b></span></button>)}
        {plan.features?.includes('staff') && <SlipView preview s={{id:'demo',month:'2027-01',due:1800,final:false,approved_at:date,paid_at:null,snapshot:{barber:worker,salary:1500,commission:300,bonus:0,advances:0,deductions:0,paid:0,due:1800,sales:3000}}}/>}
      </div> :
      <section className="card grid gap-2"><b>{section?t(section.label):say('القسم','Section')}</b><p className="muted">{say('معاينة تفاصيل هذا القسم لم تكتمل بعد.','Detailed preview for this section is not available yet.')}</p></section>}
    </div>
  </div>;
}

const services = [{key:'hair',name:'قص شعر',price:100,duration_min:30},{key:'beard',name:'دقن',price:50,duration_min:15}];
function CustomerPreview() {
  const {prefs,t}=usePrefs();
  const en=prefs.lang==='en';
  const say=(ar:string,english:string)=>en?english:ar;
  const [tab,setTab]=useState<'home'|'bookings'|'account'|'shop'|'booking'>('home');
  const [search,setSearch]=useState('');
  const [appointment,setAppointment]=useState<string|null>(date);
  const [booked,setBooked]=useState(false);
  const shopName=say('محل تجريبي','Demo shop'), customer=say('زبون تجريبي','Demo customer');
  const shop:PublicShop={id:'demo',slug:'demo',name:shopName,area:say('منطقة تجريبية','Demo area'),lat:0,lng:0,hours:'10:00 – 22:00',offer:null,photos:[],rating_avg:4.8,rating_count:24,is_open:true,bookable:true,services,chairs:[{id:'demo-chair',barber:say('حلاق تجريبي','Demo barber'),status:'free'}],queue_len:2,free_chairs:1,google_place_id:null};
  const tabs=[{k:'home',label:t('الرئيسية'),icon:'home'},{k:'bookings',label:t('حجوزاتي'),icon:'ticket'},{k:'account',label:t('حسابي'),icon:'user'}] as const;
  const selected=tab==='shop'||tab==='booking'?'home':tab;
  return <div className="c-pad grid gap-3" data-testid="customer-role-preview">
    <nav className="seg-tabs sm" aria-label={t('القائمة')}>{tabs.map(s=><button key={s.k} type="button" className={selected===s.k?'on':''} aria-current={selected===s.k?'page':undefined} onClick={()=>setTab(s.k)}><Icon name={s.icon} size={20}/>{s.label}</button>)}</nav>
    {tab==='home'?<>
      <h1 className="h3">{t('هتحلق فين النهارده؟')}</h1>
      <input aria-label={say('دوّر على محل','Search for a shop')} className="input" value={search} onChange={e=>setSearch(e.target.value)} placeholder={say('دوّر على محل','Search for a shop')}/>
      {(!search.trim()||shopName.toLowerCase().includes(search.trim().toLowerCase()))&&<div className="shop-cards nearby-cards">
        <ShopCard sh={{id:'demo',slug:'demo',name:shopName,area:shop.area,lat:0,lng:0,distanceKm:null,isOpen:true,queueLen:2,freeChairs:1,chairs:2,offer:null,hours:shop.hours,minPrice:50,photo:null,rating:4.8,ratingCount:24,google:null}}
          distance={say('١٫٢ كم','1.2 km')} place="" preview={{open:()=>setTab('shop'),book:()=>setTab('booking')}}/>
      </div>}
    </>:tab==='shop'?<div className="customer-shop grid gap-3"><h1 className="h3">{shopName}</h1><ShopFacts shop={shop} week={[]} loyaltyLine=""/><ShopPrices services={services}/><ShopBarbers shop={shop} barbers={[]}/><button className="btn xl" onClick={()=>setTab('booking')}>{say('معاينة الحجز','Preview booking')}</button></div>:
    tab==='booking'?<DemoBooking shop={shop} onDone={at=>{setAppointment(at);setBooked(true);setTab('bookings');}}/>:
    tab==='bookings'?<>{booked ? <><BookingTicketDetails reference="DEMO" bookingNo={24} customer={customer} people={1} shop={shopName} lat={null} lng={null} appointment={appointment} turn={3}/><div className="note" role="status">{say('تم تأكيد حجز تجريبي فقط','Demo booking confirmed locally only')}</div></> : <div className="card grid gap-2" data-testid="preview-empty-bookings"><b>{say('مفيش حجوزات تجريبية لسه','No demo bookings yet')}</b><p className="muted">{say('اعمل حجز تجريبي من الرئيسية عشان يظهر هنا.','Create a demo booking from Home to see it here.')}</p><button className="btn" onClick={()=>setTab('booking')}>{say('اعمل حجز تجريبي','Create demo booking')}</button></div>}<button className="btn ghost" onClick={()=>setTab('home')}>{t('رجوع')}</button></>:
    <div className="account-page w-full grid gap-3" data-testid="preview-account">
      <section className="card acc-hello"><span className="who-ico"><Icon name="user" size={28}/></span>
        <div className="acc-hello-text"><b className="acc-hi">{t('أهلاً يا {v0}',{v0:customer})}</b><span className="muted small">{say('حساب تجريبي للمعاينة فقط','Demo account for preview only')}</span></div></section>
      <AccountSection title={t('حسابي')}>
        <AccountDisclosure icon="user" label={t('بياناتي الشخصية')}>
          <div className="between small"><span className="muted">{t('الاسم')}</span><b>{customer}</b></div>
          <div className="between small"><span className="muted">{t('الموبايل')}</span><b>—</b></div>
        </AccountDisclosure>
        {[['heart','الحلاقين المفضلين'],['star','الولاء'],['monitor','الأجهزة المسجلة']].map(([icon,label])=><AccountDisclosure key={label} icon={icon} label={t(label)}><span className="muted">{say('بيانات تجريبية للعرض فقط','Demo data for display only')}</span></AccountDisclosure>)}
      </AccountSection>
      <AccountSection title={t('الإعدادات')}>{['الإشعارات','اللغة','المظهر','الخصوصية والأمان'].map((label,i)=><AccountDisclosure key={label} icon={['bell','map','sun','shield'][i]} label={t(label)}><span className="muted">{say('إعدادات تجريبية، لا يتم تغيير الحساب الحقيقي','Demo settings; the real account is unchanged')}</span></AccountDisclosure>)}</AccountSection>
      <AccountSection><button type="button" className="set-row account-row danger" disabled><span className="row account-label"><Icon name="logout" size={20}/>{t('تسجيل الخروج')}</span></button></AccountSection>
    </div>}
  </div>;
}

/** The same three-step form as LiveShop; all choices and confirmation are local state. Auth/OTP sheets never mount. */
function DemoBooking({shop,onDone}:{shop:PublicShop;onDone:(at:string|null)=>void}) {
  const [step,setStep]=useState<BookStep>(1);
  const [orders,setMembers]=useState<string[][]>([[]]);
  const [looks,setLooks]=useState<BookingLook[]>([{style:'',note:''}]);
  const [active,setActive]=useState(0);
  const [when,setWhenState]=useState<'now'|'later'>('now');
  const [day,setDay]=useState(0);
  const [at,setAt]=useState<string|null>(null);
  const [days]=useState(()=>Array.from({length:7},(_,i)=>new Date(Date.now()+i*86400000)));
  const [name,setName]=useState('');
  const [phone,setPhone]=useState('');
  const slots=Array.from({length:4},(_,i)=>{const d=new Date(days[day]);d.setUTCHours(14+i,0,0,0);return {at:d.toISOString(),state:'available'};});
  const bySvc=new Map(shop.services.map(s=>[s.key,s]));
  const prices=orders.map(row=>row.reduce((n,k)=>n+(bySvc.get(k)?.price??0),0));
  const minutes=orders.reduce((n,row)=>n+(row.reduce((m,k)=>m+(bySvc.get(k)?.duration_min??0),0)||30),0);
  const slotOk=!!at&&slots.some(s=>s.at===at);
  const resize=(n:number)=>{setMembers(rows=>Array.from({length:n},(_,i)=>rows[i]??[]));setLooks(rows=>Array.from({length:n},(_,i)=>rows[i]??{style:'',note:''}));setActive(i=>Math.min(i,n-1));};
  return <div className="customer-shop grid gap-3"><BookingSteps step={step} goStep={s=>{if(canReach(s,{when,slotOk}))setStep(s);}} when={when} setWhen={w=>{setWhenState(w);setAt(null);}}
    chosenSlotAvailable={slotOk} people={orders.length} resize={resize} active={active} setActive={setActive} orders={orders} setMembers={setMembers} looks={looks} setLooks={setLooks}
    extras={{bundles:[],options:[]}} bySvc={bySvc} bundleFor={()=>undefined} svcGroups={[{name:null,items:shop.services}]}
    toggle={k=>setMembers(rows=>rows.map((row,i)=>i===active?(row.includes(k)?row.filter(s=>s!==k):[...row,k]):row))}
    barbers={[]} chosen={undefined} tied={undefined} fits={()=>true} visitDow={0} chooseBarber={noop} qs={{now_open:true,wait_min:15}} shop={shop} opens={null}
    days={days} day={day} setDay={setDay} at={at} setAt={setAt} currentSlots={{slots}} slots={slots} nextSlot={null} setSlotRetry={noop}
    minutes={minutes} selectedDay={days[day]} choices={orders.map(()=>({linked:[],chairId:null,barber:undefined}))} prices={prices} visitMin={minutes} endsAt={null} total={prices.reduce((a,b)=>a+b,0)}
    signedIn setSignedIn={noop} needPhone={false} setNeedPhone={noop} name={name} setName={setName} phone={phone} setPhone={setPhone} agree setAgree={noop}
    setSignIn={noop} signIn={false} codeFor={null} setCodeFor={noop} err={null} setErr={noop} busy={false} send={async()=>{onDone(when==='now'?null:at);}}/>
  </div>;
}
