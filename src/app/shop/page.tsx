'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useApp } from '@/lib/store';
import { estimate } from '@/lib/queue';
import {
  logout, shopAddWalkIn, shopConfirmPayment, shopArrived, shopFinish, shopNoShow, shopRemove, shopStart, shopToggleBreak, shopUpdate,
} from '@/lib/actions';
import { PAY_KEYS, PAY_METHODS, SERVICES, isConfirmed, offered, saleTotal, ticketLabel } from '@/lib/catalog';
import { clock, egp, fmtMin, mmss, waitText } from '@/lib/format';
import type { PayMethod, Sale, ServiceKey, Shop, State } from '@/lib/types';
import Toasts from '@/components/Toasts';
import PhotosCard from '@/components/PhotosCard';
import Icon from '@/components/Icon';
import PlanTab from '@/components/PlanTab';
import RoleGate from '@/components/RoleGate';

type Tab = 'chairs' | 'queue' | 'sales' | 'settings' | 'plan';

export default function ShopPage() {
  return <RoleGate role="barber"><ShopDashboard /></RoleGate>;
}

function ShopDashboard() {
  const { s, now, dispatch } = useApp();
  const [tab, setTab] = useState<Tab>('chairs');
  const [msg, setMsg] = useState<string | null>(null);

  const router = useRouter();
  const me = s.me;
  // RoleGate already made sure this is a barber linked to an existing shop.
  const staff = me;
  const isWorker = staff.staffRole === 'worker';
  const shop = s.shops.find((x) => x.id === staff.shopId)!;
  const toConfirm = s.sales.filter((x) => x.shopId === shop.id && now - x.at < 86400000 && !isConfirmed(x)).length;
  const tabs = ([['chairs', 'الكراسي'], ['queue', `الدور (${shop.queue.length})`], ['sales', toConfirm ? `المبيعات (${toConfirm})` : 'المبيعات'], ['settings', 'الإعدادات'], ['plan', 'الاشتراك']] as [Tab, string][])
    .filter(([k]) => !isWorker || k === 'chairs' || k === 'queue');
  const signOut = () => { dispatch((st) => logout(st)); router.push('/'); };
  const sales = s.sales.filter((x) => x.shopId === shop.id && now - x.at < 86400000);
  const revenue = sales.reduce((a, x) => a + (isConfirmed(x) ? saleTotal(x) : 0), 0);
  const active = shop.chairs.filter((c) => c.status !== 'off').length;
  const free = shop.chairs.filter((c) => c.status === 'free').length;
  const run = (fn: (st: State, r: number) => string | null) => setMsg(dispatch(fn));

  return (
    <div className="dash">
      <Toasts audience="shop" shopId={shop.id} />
      <header className="dash-top">
        <div className="dash-inner">
          <div className="dash-head">
            <div className="brand">
              <span className="pole" aria-hidden="true" style={{ height: 32 }} />
              <div><div className="logo" style={{ color: 'var(--accent)' }}>احلقلي</div><span className="muted small">سيستم المحل</span></div>
            </div>
            <div className="row flex-wrap">
              <span className="small"><b>{shop.name}</b> · {staff.name} ({isWorker ? 'حلاق' : 'صاحب المحل'})</span>
              {!isWorker && (
                <button className="switch" role="switch" aria-checked={shop.isOpen} onClick={() => run((st, r) => shopUpdate(st, r, shop.id, { isOpen: !shop.isOpen }))}>
                  <i />{shop.isOpen ? 'مفتوح' : 'مقفول'}
                </button>
              )}
              <button className="btn sm ghost" onClick={signOut}>خروج</button>
            </div>
          </div>
          <div className="kpis">
            <div><span>إيراد النهاردة</span><b className="num">{egp(revenue)}</b></div>
            <div><span>زباين النهاردة</span><b className="num">{sales.length}</b></div>
            <div><span>في الدور</span><b className="num">{shop.queue.length}</b></div>
            <div><span>كراسي فاضية</span><b className="num">{free} / {active}</b></div>
          </div>
          <nav className="tabs" aria-label="أقسام لوحة المحل">
            {tabs.map(([k, label]) => (
              <button key={k} className={`tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)} aria-current={tab === k ? 'page' : undefined}>{label}</button>
            ))}
            <button className="switch" style={{ marginInlineStart: 'auto' }} role="switch" aria-checked={shop.autoAdvance}
              onClick={() => run((st, r) => shopUpdate(st, r, shop.id, { autoAdvance: !shop.autoAdvance }))}>
              <i />يدخّل اللي بعده تلقائي
            </button>
          </nav>
        </div>
      </header>

      <main className="dash-inner dash-body">
        {!shop.verified && <p className="note warn"><span><b>محلك تحت المراجعة.</b> هيظهر للزباين أول ما فريق احلقلي يراجعه. تقدر من دلوقتي تضيف زباين المحل وتجرب السيستم.</span></p>}
        {msg && <p className="note warn" role="alert">{msg}</p>}
        {tab === 'chairs' && <ChairsTab shop={shop} run={run} onlyChair={isWorker ? staff.chairIndex : null} />}
        {tab === 'queue' && <QueueTab shop={shop} run={run} />}
        {tab === 'sales' && !isWorker && <SalesTab shop={shop} />}
        {tab === 'settings' && !isWorker && <SettingsTab shop={shop} run={run} />}
        {tab === 'plan' && !isWorker && <PlanTab shop={shop} run={run} />}
      </main>
    </div>
  );
}

type Run = (fn: (st: State, r: number) => string | null) => void;

function ChairsTab({ shop, run, onlyChair }: { shop: Shop; run: Run; onlyChair: number | null }) {
    const { s, now } = useApp();
    const locked = (i: number) => onlyChair != null && i !== onlyChair;
    const mine = onlyChair != null ? shop.chairs[onlyChair] : null;
    const myPaid = mine ? s.sales.filter((x) => x.shopId === shop.id && now - x.at < 86400000 && x.barber === mine.barber && isConfirmed(x)) : [];
    const myRevenue = myPaid.reduce((a, x) => a + x.price + x.tip, 0);
    const myTips = myPaid.reduce((a, x) => a + x.tip, 0);
    return (
      <>
        {mine && (
          <div className="kpis mine" aria-label="شغلك النهاردة">
            <div><span>زباينك النهاردة</span><b className="num">{myPaid.length}</b></div>
            <div><span>نسبتك ({mine.commissionPct}%)</span><b className="num">{egp(Math.round(((myRevenue - myTips) * mine.commissionPct) / 100))}</b></div>
            <div><span>البقشيش</span><b className="num">{egp(myTips)}</b></div>
            <div><span>اللي دخل على كرسيك</span><b className="num">{egp(myRevenue)}</b></div>
          </div>
        )}
        <div className="bchairs">
          {shop.chairs.map((c, i) => {
            const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
            const hasNext = shop.queue.some((id) => { const q = s.tickets[id]; return q?.status === 'queued' && (q.preferredChair == null || q.preferredChair === i); });
            return (
              <div key={i} className={`bchair ${c.status}`}>
                <div className="row">
                  <span className="av" style={{ width: 34, height: 34, fontSize: 16, borderRadius: 10 }}>{c.barber.replace('عم ', '').charAt(0)}</span>
                  <b className="flex-1">{c.barber}</b>
                  <span className={`pill ${c.status === 'busy' ? 'busy' : c.status === 'free' ? 'ok' : c.status === 'waiting' ? 'warn' : 'off'}`}>
                    {c.status === 'busy' ? 'بيحلق' : c.status === 'free' ? 'فاضي' : c.status === 'waiting' ? 'مستني زبون' : 'استراحة'}
                  </span>
                </div>
                <div className="bc-body">
                  {c.status === 'busy' && t && (
                    <>
                      <b>{t.name}</b>
                      <span className="muted">{ticketLabel(t)} · {egp(t.price)}</span>
                      <div className="bar"><i style={{ width: `${Math.min(100, (1 - ((c.endsAt ?? now) - now) / Math.max(1, (c.endsAt ?? now) - (t.startedAt ?? now))) * 100).toFixed(0)}%` }} /></div>
                      <span className="muted num">باقي {fmtMin(((c.endsAt ?? now) - now) / 60000)}</span>
                    </>
                  )}
                  {c.status === 'free' && <span className="muted">{hasNext ? 'فيه زبون مستني' : 'مفيش حد في الدور ليه'}</span>}
                  {c.status === 'waiting' && t && (
                    <>
                      <b>#{t.no} {t.name}</b>
                      <span className="pill app" style={{ justifySelf: 'start' }}>حجز أبليكيشن</span>
                      <span className="muted num">مهلة الوصول {mmss((c.graceUntil ?? now) - now)}</span>
                    </>
                  )}
                  {c.status === 'off' && <span className="muted">مش بيستقبل زباين دلوقتي</span>}
                </div>
                <div className="bc-actions">
                  {locked(i) ? <span className="muted small">كرسي زميلك</span> : <>
                  {c.status === 'busy' && <button className="btn sm" onClick={() => run((st, r) => shopFinish(st, r, shop.id, i))}><Icon name="check" size={20} />خلص</button>}
                  {c.status === 'free' && <>
                    <button className="btn sm" disabled={!hasNext} onClick={() => run((st, r) => shopStart(st, r, shop.id, i))}>ابدأ اللي عليه الدور</button>
                    <button className="btn sm ghost" onClick={() => run((st, r) => shopToggleBreak(st, r, shop.id, i))}>استراحة</button>
                  </>}
                  {c.status === 'waiting' && <>
                    <button className="btn sm" onClick={() => run((st, r) => shopArrived(st, r, shop.id, i))}>وصل، ابدأ</button>
                    <button className="btn sm danger" onClick={() => run((st, r) => shopNoShow(st, r, shop.id, i))}>مجاش</button>
                  </>}
                  {c.status === 'off' && <button className="btn sm ghost" onClick={() => run((st, r) => shopToggleBreak(st, r, shop.id, i))}>رجع للشغل</button>}
                  </>}
                </div>
              </div>
            );
          })}
        </div>
        <p className="note"><span>دوس «خلص» أول ما الحلاقة تخلص. السيستم بيحدّث الدور ووقت الانتظار عند كل الزباين في نفس اللحظة.</span></p>
      </>
    );
  }

function QueueTab({ shop, run }: { shop: Shop; run: Run }) {
    const { s, now } = useApp();
    const [svc, setSvc] = useState<ServiceKey>('hair');
    const [pref, setPref] = useState<number | null>(null);
    const [name, setName] = useState('');
    const e = estimate(s, shop, now);
    return (
      <div className="grid gap-3">
        <form className="card grid gap-2.5" onSubmit={(ev) => { ev.preventDefault(); run((st, r) => shopAddWalkIn(st, r, shop.id, svc, pref, name)); setName(''); }}>
          <h2 className="h4">زبون داخل من الشارع</h2>
          <input className="input" placeholder="اسمه (اختياري)" value={name} onChange={(ev) => setName(ev.target.value)} aria-label="اسم الزبون" />
          <div className="chips">{offered(shop).map((k) => <button type="button" key={k} className={`chip${svc === k ? ' on' : ''}`} onClick={() => setSvc(k)}>{SERVICES[k].name}</button>)}</div>
          <div className="chips">
            <button type="button" className={`chip${pref == null ? ' on' : ''}`} onClick={() => setPref(null)}>أي حد</button>
            {shop.chairs.map((c, i) => <button type="button" key={i} className={`chip${pref === i ? ' on' : ''}`} onClick={() => setPref(i)}>{c.barber}</button>)}
          </div>
          <button className="btn" type="submit">+ ضيفه للدور</button>
          <span className="muted small">أو الزبون يعمل Scan للـ QR اللي على باب المحل (من الإعدادات) ويدخل الدور بنفسه.</span>
        </form>
        {shop.queue.length ? shop.queue.map((id) => {
          const q = s.tickets[id];
          if (!q) return null;
          const ch = shop.chairs[e.assign[id]];
          return (
            <div key={id} className="qitem">
              <span className="qno num">#{q.no}</span>
              <div className="qmain"><b>{q.name}</b>{ticketLabel(q)} · {q.preferredChair != null ? `طالب ${shop.chairs[q.preferredChair].barber}` : 'أي حد'} · يبدأ {waitText(e.starts[id] ?? 0)}{ch ? ` مع ${ch.barber}` : ''}</div>
              {q.source === 'app' ? <span className="pill app">أبليكيشن</span> : q.source === 'qr' ? <span className="pill app">QR</span> : <span className="pill off">من المحل</span>}
              {!q.checkedIn && <span className="pill warn">لسه موصلش</span>}
              {q.graceUsed && <span className="pill busy">فاته الدور مرة</span>}
              <button className="btn sm danger" onClick={() => run((st, r) => shopRemove(st, r, shop.id, id))}>شيل</button>
            </div>
          );
        }) : <div className="empty">الدور فاضي. أي حد يدخل هيقعد على طول.</div>}
      </div>
    );
  }

/** Money the customer says they paid, or a walk-in who just finished: the shop confirms what it received. */
function ConfirmPayments({ shop, sales }: { shop: Shop; sales: Sale[] }) {
  const { dispatch } = useApp();
  return (
    <div className="card grid gap-2 confirm-pay">
      <h2 className="h4">أكّد إنك استلمت الفلوس</h2>
      <span className="muted small">التحويل بيتأكد لما تشوفه في حسابك أو محفظتك، مش من صورة الإيصال بس.</span>
      {sales.slice(0, 8).map((x) => <ConfirmRow key={x.id} shop={shop} sale={x} onConfirm={(m, a) => dispatch((st, r) => shopConfirmPayment(st, r, shop.id, x.id, m, a))} />)}
    </div>
  );
}

function ConfirmRow({ sale, onConfirm }: { shop: Shop; sale: Sale; onConfirm: (m: PayMethod, amount: number) => void }) {
  const [method, setMethod] = useState<PayMethod>(sale.method && sale.method !== 'app_wallet' ? sale.method : 'cash');
  const [amount, setAmount] = useState(String(saleTotal(sale)));
  return (
    <div className="confirm-row">
      <div><b>{sale.name}</b><span className="muted small"> · {sale.label ?? SERVICES[sale.service].name}{sale.method ? ` · قال إنه دفع ${PAY_METHODS[sale.method].name}` : ''}</span></div>
      <div className="row flex-wrap">
        <select className="input" style={{ width: 'auto', minHeight: 40, padding: '6px 10px' }} value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} aria-label="طريقة الدفع">
          {PAY_KEYS.map((k) => <option key={k} value={k}>{PAY_METHODS[k].name}</option>)}
        </select>
        <input className="input num" dir="ltr" inputMode="numeric" style={{ width: 90, minHeight: 40 }} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 5))} aria-label="المبلغ" />
        <button className="btn sm" onClick={() => onConfirm(method, Number(amount) || 0)}>استلمت</button>
      </div>
    </div>
  );
}

function SalesTab({ shop }: { shop: Shop }) {
    const { s, now } = useApp();
    const sales = s.sales.filter((x) => x.shopId === shop.id && now - x.at < 86400000);
    const revenue = sales.reduce((a, x) => a + (isConfirmed(x) ? saleTotal(x) : 0), 0);
    const byM: Record<string, number> = {};
    sales.forEach((x) => { if (isConfirmed(x)) byM[x.method!] = (byM[x.method!] ?? 0) + saleTotal(x); });
    const maxM = Math.max(1, ...Object.values(byM));
    const paid = sales.filter(isConfirmed);
    const pending = sales.filter((x) => !isConfirmed(x)).reverse();
    const byB = shop.chairs.map((c) => {
      const l = paid.filter((x) => x.barber === c.barber);
      const r = l.reduce((a, x) => a + saleTotal(x), 0);
      return { barber: c.barber, n: l.length, r, share: Math.round((r * c.commissionPct) / 100), pct: c.commissionPct };
    });
    const onApp = sales.filter((x) => x.source !== 'walk_in').length;
    const fromUs = paid.reduce((a, x) => a + (x.discount ?? 0), 0);
    const report = [
      `تقرير ${shop.name} النهاردة (احلقلي)`,
      `الإيراد: ${revenue} ج.م من ${paid.length} زبون`,
      `من الأبليكيشن: ${onApp} · من المحل: ${sales.length - onApp}`,
      ...(fromUs ? [`خصم الحلاقة العاشرة: ${fromUs} ج.م`] : []),
      ...byB.filter((r) => r.n).map((r) => `${r.barber}: ${r.n} زبون · ${r.r} ج.م · نسبته ${r.share} ج.م`),
    ].join('\n');
    return (
      <div className="grid2">
        {pending.length > 0 && <ConfirmPayments shop={shop} sales={pending} />}
        <div className="card grid gap-1.5">
          <div className="sum-row"><span>متوسط الفاتورة</span><b className="num">{egp(paid.length ? Math.round(revenue / paid.length) : 0)}</b></div>
          <div className="sum-row"><span>زباين من الأبليكيشن</span><b className="num">{sales.filter((x) => x.source !== 'walk_in').length} من {sales.length}</b></div>
          <div className="sum-row"><span>مستني تأكيدك</span><b className="num">{pending.length}</b></div>
          {fromUs > 0 && <div className="sum-row"><span>خصم الحلاقة العاشرة</span><b className="num">{egp(fromUs)}</b></div>}
          <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(report)}`} target="_blank" rel="noreferrer"><Icon name="share" size={18} />ابعت تقرير النهاردة على واتساب</a>
        </div>
        <div className="card grid gap-2">
          <h2 className="h4">الإيراد حسب طريقة الدفع</h2>
          {PAY_KEYS.map((k) => (
            <div key={k} className="mbar"><span>{PAY_METHODS[k].name}</span><div className="bar"><i style={{ width: `${(((byM[k] ?? 0) / maxM) * 100).toFixed(0)}%` }} /></div><b className="num">{egp(byM[k] ?? 0)}</b></div>
          ))}
        </div>
        <div className="card">
          <h2 className="h4 mb-1.5">الصنايعية النهاردة</h2>
          <div className="tbl-wrap"><table>
            <thead><tr><th>الحلاق</th><th>زباين</th><th>إيراد</th><th>نسبته</th></tr></thead>
            <tbody>{byB.map((r) => <tr key={r.barber}><td>{r.barber}</td><td className="num">{r.n}</td><td className="num">{egp(r.r)}</td><td className="num">{egp(r.share)} ({r.pct}%)</td></tr>)}</tbody>
          </table></div>
        </div>
        <div className="card">
          <h2 className="h4 mb-1.5">آخر العمليات</h2>
          <div className="tbl-wrap"><table>
            <thead><tr><th>الساعة</th><th>الزبون</th><th>الخدمة</th><th>الحلاق</th><th>المبلغ</th><th>الدفع</th></tr></thead>
            <tbody>{sales.slice(-10).reverse().map((x) => (
              <tr key={x.id}><td className="num">{clock(x.at)}</td><td>{x.name}</td><td>{x.label ?? SERVICES[x.service].name}</td><td>{x.barber}</td><td className="num">{egp(saleTotal(x))}</td>
                <td>{isConfirmed(x) ? PAY_METHODS[x.method!].name : <span className="pill warn">{x.method ? `${PAY_METHODS[x.method].name} · مستني تأكيدك` : 'مستني الدفع'}</span>}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      </div>
    );
  }

const OFFER_PICKS = ['خصم 20% من 12 لـ 3 الضهر', 'الطفل التاني ببلاش', 'سشوار ببلاش مع الحلاقة', 'خصم 10% للطلبة'];

function OfferCard({ shop, run }: { shop: Shop; run: Run }) {
  const [text, setText] = useState(shop.offer ?? '');
  const save = (v: string) => { setText(v); run((st, r) => shopUpdate(st, r, shop.id, { offer: v.trim() || undefined })); };
  return (
    <div className="card grid gap-2.5">
      <h2 className="h4">عرض المحل</h2>
      <span className="muted small">بيظهر للزباين تحت اسم المحل. استخدمه في الأوقات الهادية عشان المحل يتملى.</span>
      <div className="chips">{OFFER_PICKS.map((o) => <button key={o} className={`chip${shop.offer === o ? ' on' : ''}`} onClick={() => save(o)}>{o}</button>)}</div>
      <input className="input" value={text} maxLength={60} placeholder="أو اكتب عرضك" aria-label="العرض" onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <button className="btn sm" onClick={() => save(text)}>احفظ العرض</button>
        {shop.offer && <button className="btn sm ghost" onClick={() => save('')}>وقّف العرض</button>}
      </div>
    </div>
  );
}

/** The shop's own numbers. Customers transfer straight to the shop; احلقلي never holds the money. */
function PayToCard({ shop, run }: { shop: Shop; run: Run }) {
  const [vf, setVf] = useState(shop.payTo?.vodafone ?? '');
  const [ip, setIp] = useState(shop.payTo?.instapay ?? '');
  const [saved, setSaved] = useState(false);
  const bad = vf !== '' && !/^01[0125]\d{8}$/.test(vf);
  const save = (card = !!shop.payTo?.card) => {
    if (bad) return;
    run((st, r) => shopUpdate(st, r, shop.id, { payTo: { vodafone: vf.trim() || undefined, instapay: ip.trim() || undefined, card } }));
    setSaved(true); setTimeout(() => setSaved(false), 2000);
  };
  return (
    <div className="card grid gap-2.5">
      <h2 className="h4">الزباين يدفعولك إزاي؟</h2>
      <span className="muted small">الفلوس بتروحلك على طول. الكاش متاح دايمًا، وضيف أرقامك عشان الزبون يقدر يحوّل.</span>
      <div className="field">
        <label htmlFor="vf">رقم فودافون كاش (أو أي محفظة)</label>
        <input id="vf" className="input num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={vf} onChange={(e) => setVf(e.target.value.replace(/\D/g, '').slice(0, 11))} />
        {bad && <span className="err">الرقم لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.</span>}
      </div>
      <div className="field">
        <label htmlFor="ip">عنوان إنستاباي</label>
        <input id="ip" className="input num" dir="ltr" placeholder="name@instapay" value={ip} onChange={(e) => setIp(e.target.value.trim().slice(0, 40))} />
      </div>
      <button className="switch" role="switch" aria-checked={!!shop.payTo?.card} onClick={() => save(!shop.payTo?.card)}>
        <i />عندي ماكينة فيزا في المحل
      </button>
      <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => save()} disabled={bad}>{saved ? 'اتحفظ ✓' : 'احفظ'}</button>
    </div>
  );
}

function SettingsTab({ shop, run }: { shop: Shop; run: Run }) {
  const [qr, setQr] = useState<string>('');
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const u = `${window.location.origin}/q/${shop.slug}`;
    setUrl(u);
    QRCode.toDataURL(u, { width: 400, margin: 1 }).then(setQr).catch(() => setQr(''));
  }, [shop.slug]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };
  return (
    <div className="grid2">
      <PhotosCard shop={shop} run={run} />
      <PayToCard shop={shop} run={run} />
      <OfferCard shop={shop} run={run} />
      <div className="card grid gap-2">
        <h2 className="h4">شاشة المحل</h2>
        <span className="muted small">افتحها على تابلت أو تليفزيون في المحل. الزباين بيشوفوا عليها الدور والكراسي الفاضية، والـ QR عشان يدخلوا الدور.</span>
        <Link className="btn ghost" href={`/tv/${shop.slug}`} target="_blank"><Icon name="tv" size={20} />افتح شاشة المحل</Link>
        <span className="muted small">لينك المحل القصير: <span className="num" dir="ltr">{typeof window !== 'undefined' ? window.location.host : ''}/{shop.slug}</span></span>
      </div>
      <div className="card grid gap-3">
        <div className="note ok" style={{ display: 'grid', gap: 4 }}>
          <b>كود الصنايعية: <span className="num" dir="ltr">{shop.inviteCode}</span></b>
          <span className="small">ابعته للحلاقين اللي شغالين معاك. كل واحد يسجّل كـ «حلاق شغال في محل» ويكتب الكود ده.</span>
        </div>
        <h2 className="h4">قواعد الحجز</h2>
        <div className="field">
          <label htmlFor="grace">مهلة الوصول بعد ما دوره ييجي (دقايق)</label>
          <input id="grace" type="number" min={2} max={20} className="input num" value={shop.graceMin}
            onChange={(e) => run((st, r) => shopUpdate(st, r, shop.id, { graceMin: Math.max(2, Math.min(20, Number(e.target.value) || 5)) }))} />
        </div>
        <span className="muted small">الزبون اللي مجاش في المهلة بيرجع آخر الدور، والمرة التانية الحجز بيتلغي.</span>
        <button className="switch" role="switch" aria-checked={!!shop.loyalty10} onClick={() => run((st, r) => shopUpdate(st, r, shop.id, { loyalty10: !shop.loyalty10 }))}>
          <i />الحلاقة العاشرة ببلاش لزباين المحل
        </button>
        <span className="muted small">بتشجع الزبون يرجعلك. أول خدمة في الحلاقة العاشرة بتبقى ببلاش، والخصم بيظهر في المبيعات.</span>
      </div>
      <div className="card qr-box print-area">
        <h2 className="h4">QR باب المحل</h2>
        {qr ? <img src={qr} alt={`كود QR لدخول الدور في ${shop.name}`} /> : <div style={{ width: 200, height: 200 }} />}
        <b className="display" style={{ fontSize: 22 }}>{shop.name}</b>
        <span className="muted small">صوّر الكود وادخل الدور من غير ما تستنى واقف</span>
        <code className="small num" dir="ltr" style={{ wordBreak: 'break-all' }}>{url}</code>
        <div className="row">
          <button className="btn sm ghost" onClick={copy}>{copied ? 'اتنسخ' : 'انسخ اللينك'}</button>
          <button className="btn sm" onClick={() => window.print()}>اطبع البوستر</button>
          <Link className="btn sm ghost" href={`/q/${shop.slug}`}>جرّب الصفحة</Link>
        </div>
      </div>
    </div>
  );
}


