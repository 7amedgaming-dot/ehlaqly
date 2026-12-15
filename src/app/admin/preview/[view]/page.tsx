'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { usePrefs } from '@/lib/prefs-context';
import { call, sb, whoami } from '@/lib/sb';
import { setView } from '@/lib/auth';
import { deskAllows, deskNav, deskStart } from '@/lib/desk-access';
import type { PublicPlan } from '@/lib/plans';
import Icon from '@/components/Icon';
import HeaderTools from '@/components/HeaderTools';
import HomeLogo from '@/components/HomeLogo';
import { Loading } from '@/components/ui';
import BookingTicketDetails from '@/components/BookingTicketDetails';
import { HomeSummaryView } from '@/components/barber/HomeSummary';
import { RequestCard } from '@/components/barber/desk/requests';
import { QueueTab } from '@/components/barber/desk/QueueTab';
import QuickSaleView from '@/components/barber/QuickSaleView';
import { SummaryCard } from '@/components/barber/AccExtras';
import CatalogItemRow from '@/components/barber/CatalogItemRow';
import { SlipView } from '@/components/barber/PaySlips';
import { DeskNav, type Tab } from '@/components/barber/desk/nav';
import { previewSections, type PreviewSection } from '@/lib/admin-preview';
import '../../../barber/barber.css';

const noop = () => {};
const neverAct = async () => false;
const date = '2027-01-15T16:30:00.000Z';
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
      tab==='products'||tab==='drinks' ? <CatalogItemRow preview owner kind="product" onOpen={noop} i={{id:'demo-a',name:say('شامبو','Shampoo'),stock:12,low:false,kind:'product',description:'',category:'',photo_url:null,cost:30,price:60,track_stock:true,low_stock:3,active:true}}/> :
      tab==='shop' && plan.features?.includes('staff') ? <SlipView preview s={{id:'demo',month:'2027-01',due:1800,final:false,approved_at:date,paid_at:null,snapshot:{barber:worker,salary:1500,commission:300,bonus:0,advances:0,deductions:0,paid:0,due:1800,sales:3000}}}/> :
      <section className="card grid gap-2"><b>{section?t(section.label):say('القسم','Section')}</b><p className="muted">{say('معاينة تفاصيل هذا القسم لم تكتمل بعد.','Detailed preview for this section is not available yet.')}</p></section>}
    </div>
  </div>;
}

function CustomerPreview() {
  const {prefs}=usePrefs();
  const en=prefs.lang==='en';
  const say=(ar:string,english:string)=>en?english:ar;
  const [tab,setTab]=useState<'home'|'bookings'|'account'>('home');
  const [search,setSearch]=useState('');
  const shop=say('محل تجريبي','Demo shop'), customer=say('زبون تجريبي','Demo customer');
  const tabs=[{k:'home',label:say('الرئيسية','Home'),icon:'home'},{k:'bookings',label:say('حجوزاتي','My bookings'),icon:'ticket'},{k:'account',label:say('حسابي','My account'),icon:'user'}] as const;
  return <div className="grid gap-3" data-testid="customer-role-preview">
    <nav className="seg-tabs" aria-label={say('القائمة','Menu')}>{tabs.map(s=><button key={s.k} type="button" className={tab===s.k?'on':''} aria-current={tab===s.k?'page':undefined} onClick={()=>setTab(s.k)}><Icon name={s.icon} size={20}/>{s.label}</button>)}</nav>
    {tab==='home'?<>
      <h1 className="h3">{say('هتحلق فين النهارده؟','Where are you getting a haircut today?')}</h1>
      <input className="input" value={search} onChange={e=>setSearch(e.target.value)} placeholder={say('دوّر على محل','Search for a shop')}/>
      {(!search.trim()||shop.toLowerCase().includes(search.trim().toLowerCase()))&&<div className="card grid gap-2"><b>{shop}</b><span className="pill ok">{say('متاح الآن','Available now')}</span><button className="btn" onClick={()=>setTab('bookings')}>{say('معاينة الحجز','Preview booking')}</button></div>}
    </>:tab==='bookings'?<BookingTicketDetails reference="DEMO" bookingNo={24} customer={customer} people={1} shop={shop} lat={null} lng={null} appointment={date} turn={3}/>:
    <div className="card grid gap-2"><Icon name="user" size={32}/><b>{customer}</b><span className="muted">{say('حساب تجريبي للمعاينة فقط','Demo account for preview only')}</span></div>}
  </div>;
}
