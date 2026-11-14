'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { estimate, myTicket, myTickets, shopById, travelMin } from '@/lib/queue';
import { cancel, checkIn, confirmPhone, dismissTicket, late, pay } from '@/lib/actions';
import { PAY_ICON, PAY_KEYS, PAY_METHODS, REVIEW_TAGS, ticketLabel } from '@/lib/catalog';
import { clock, egp, fmtMin, mmss, waitText } from '@/lib/format';
import type { PayMethod, Shop, Ticket } from '@/lib/types';
import Icon from '@/components/Icon';
import SpeakButton from '@/components/SpeakButton';

export default function TicketPage() {
  const { s } = useApp();
  const t = myTicket(s);
  const group = myTickets(s);
  if (!t) {
    return (
      <div className="c-pad">
        <h1 className="title">دوري</h1>
        <div className="empty">
          <b style={{ color: 'var(--ink)', fontSize: 16 }}>مفيش حجز دلوقتي</b>
          اختار حلاق قريب واحجز دورك وإنت في البيت.
          <Link className="btn sm" href="/">شوف الحلاقين حواليك</Link>
        </div>
      </div>
    );
  }
  const shop = shopById(s, t.shopId)!;
  return (
    <>
      {group.length > 1 && <GroupTicketPicker tickets={group} selectedId={t.id} />}
      {t.status === 'done' ? <PayView t={t} shop={shop} />
        : t.status === 'paid' ? <DoneView t={t} shop={shop} />
        : t.status === 'no_show' || t.status === 'cancelled' ? <ClosedView t={t} />
        : <LiveView t={t} shop={shop} />}
    </>
  );
}

function GroupTicketPicker({ tickets, selectedId }: { tickets: Ticket[]; selectedId: string }) {
  const { dispatch } = useApp();
  const status = (t: Ticket) => t.status === 'paid' ? 'خلص' : t.status === 'done' ? 'مستني الدفع' : t.status === 'no_show' || t.status === 'cancelled' ? 'اتقفل' : t.status === 'called' ? 'دورك جه' : t.status === 'serving' ? 'بيحلق' : 'في الدور';
  return (
    <section className="group-tickets c-pad" aria-label="أدوار المجموعة">
      <h2 className="h4">أدوار المجموعة</h2>
      <div className="group-ticket-list">
        {tickets.map((ticket) => (
          <button key={ticket.id} className={`group-ticket${selectedId === ticket.id ? ' on' : ''}`} aria-pressed={selectedId === ticket.id} onClick={() => dispatch((st) => { st.myTicketId = ticket.id; })}>
            <b>{ticket.groupSize ? `الفرد ${ticket.groupIndex} · رقم ${ticket.no}` : `رقم ${ticket.no}`}</b>
            <span>{ticketLabel(ticket)}</span>
            <small>{status(ticket)}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

function LiveView({ t, shop }: { t: Ticket; shop: Shop }) {
  const { s, now, dispatch } = useApp();
  const [askCancel, setAskCancel] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const tr = travelMin(s, shop, t.travelMode);
  const run = (fn: Parameters<typeof dispatch>[0]) => setMsg((dispatch(fn) as string | null) ?? null);

  const cancelBox = askCancel ? (
    <div className="note busy grid gap-2" style={{ display: 'grid' }}>
      <span>متأكد إنك عايز تلغي الحجز؟</span>
      <div className="actions two">
        <button className="btn danger" onClick={() => run((st, r) => cancel(st, r))}>أيوه الغي</button>
        <button className="btn ghost" onClick={() => setAskCancel(false)}>لا، خليه</button>
      </div>
    </div>
  ) : <button className="btn ghost" onClick={() => setAskCancel(true)}><Icon name="x" size={20} />الغي الحجز</button>;

  let body: React.ReactNode = null;
  if (t.status === 'queued') {
    const e = estimate(s, shop, now);
    const st = e.starts[t.id] ?? 0;
    const ahead = shop.queue.indexOf(t.id);
    const pct = Math.max(4, Math.min(100, (1 - st / Math.max(1, t.initialWaitMin)) * 100));
    const likely = shop.chairs[e.assign[t.id]]?.barber;
    let note: React.ReactNode;
    if (t.checkedIn) note = <div className="note ok"><span>إنت في المحل. استنى والحلاق هيناديك برقمك.</span></div>;
    else if (t.graceUsed) note = <div className="note warn"><Icon name="bell" size={18} /><span>فاتك دورك مرة. لو المهلة عدّت تاني الحجز هيتلغي. دوس «وصلت المحل» أول ما توصل.</span></div>;
    else if (t.notifiedLeaveAt != null) note = <div className="note busy"><Icon name="bell" size={18} /><span><b>اتحرك دلوقتي!</b> المشوار {tr} دقيقة {t.travelMode === 'walk' ? 'مشي' : 'بالعربية'}.</span></div>;
    else note = <div className="note"><Icon name="bell" size={18} /><span>خليك مكانك. هنبعتلك إشعار تتحرك لما يفضل {tr + 5} دقيقة.</span></div>;
    const say = `رقمك ${t.no} في ${shop.name}. ${ahead ? `قدامك ${ahead}` : 'إنت اللي عليك الدور'}. هتقعد على الكرسي الساعة ${clock(now + st * 60000)}. ${t.notifiedLeaveAt != null && !t.checkedIn ? 'اتحرك دلوقتي.' : t.checkedIn ? '' : 'خليك مكانك وهنقولك تتحرك امتى.'}`;
    body = (
      <>
        <div className="tk">
          <div className="between"><div><span className="eyebrow">دورك في</span><b style={{ fontSize: 17 }}>{shop.name}</b></div><SpeakButton text={say} /></div>
          <div className="tk-num num" aria-label={`رقمك ${t.no}`}>#{t.no}</div>
          <div className="people" aria-label={`قدامك ${ahead}`}>
            {Array.from({ length: Math.min(ahead, 6) }, (_, i) => <Icon key={i} name="user" size={26} />)}
            <Icon name="user" size={30} className="me" />
            <b>{ahead ? `قدامك ${ahead}` : 'إنت اللي عليك الدور'}</b>
          </div>
          <div className="tk-grid two">
            <div><span><Icon name="clock" size={15} />فاضل</span><b className="num">{waitText(st)}</b></div>
            <div><span><Icon name="chair" size={15} />الكرسي الساعة</span><b className="num">{clock(now + st * 60000)}</b></div>
          </div>
          <div className="bar"><i style={{ width: `${pct.toFixed(0)}%` }} /></div>
          <div className="muted small">
            {ticketLabel(t)} · {t.preferredChair != null ? `مع ${shop.chairs[t.preferredChair].barber}` : `أي حد فاضي${likely ? ` (غالبًا ${likely})` : ''}`}          </div>
          {note}
        </div>
        <div className="actions">
          {!t.checkedIn && <button className="btn xl ok" onClick={() => run((st2, r) => checkIn(st2, r))}><Icon name="pin" size={22} />وصلت المحل</button>}
          {!t.checkedIn && <button className="btn ghost" onClick={() => run((st2, r) => late(st2, r))}><Icon name="clock" size={20} />هتأخر شوية، أخّرني دور</button>}
          {cancelBox}
        </div>
      </>
    );
  } else if (t.status === 'called') {
    const c = t.chairIndex != null ? shop.chairs[t.chairIndex] : null;
    body = (
      <>
        <div className="tk text-center" style={{ justifyItems: 'center' }}>
          <div className="big-alert"><Icon name="bell" size={34} />دورك جه!</div>
          <SpeakButton text={`دورك جه. الكرسي مستنيك عند ${c?.barber ?? 'الحلاق'} في ${shop.name}. تعالى بسرعة.`} />
          <div>الكرسي مستنيك عند <b>{c?.barber}</b> في {shop.name}</div>
          <div className="muted">لازم توصل خلال</div>
          <div className="count num">{mmss((c?.graceUntil ?? now) - now)}</div>
          <div className="muted small">لو المهلة خلصت هترجع آخر الدور، والمرة التانية الحجز بيتلغي.</div>
        </div>
        <div className="actions">
          <button className="btn xl ok" onClick={() => run((st2, r) => checkIn(st2, r))}><Icon name="pin" size={22} />وصلت المحل</button>
          {cancelBox}
        </div>
      </>
    );
  } else if (t.status === 'serving') {
    const c = t.chairIndex != null ? shop.chairs[t.chairIndex] : null;
    const total = c?.endsAt && t.startedAt ? c.endsAt - t.startedAt : 1;
    const left = c?.endsAt ? c.endsAt - now : 0;
    body = (
      <div className="tk">
        <span className="eyebrow">بتحلق دلوقتي</span>
        <b style={{ fontSize: 20 }}>مع {t.barber} · {ticketLabel(t)}</b>
        <div className="bar"><i style={{ width: `${Math.min(100, (1 - left / total) * 100).toFixed(0)}%` }} /></div>
        <div className="muted">باقي تقريبًا {fmtMin(left / 60000)}. لما الحلاق يدوس «خلص» هتقدر تدفع وتقيّم من هنا.</div>
      </div>
    );
  }
  return (
    <div className="c-pad">
      <h1 className="title">دوري</h1>
      {msg && <p className="note warn" role="alert">{msg}</p>}
      {s.me.loggedIn && !s.me.phoneVerified && t.source === 'app' && (
        <div className="note" style={{ display: 'grid', gap: 8 }}>
          <span>بعتنالك رسالة واتساب على <b dir="ltr" className="num">{s.me.phone}</b>. دوس «تأكيد» فيها عشان نتأكد إن الرقم بتاعك. ده بيحصل مرة واحدة بس.</span>
          <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => dispatch((st) => confirmPhone(st))}>أكّدت من واتساب (تجربة)</button>
        </div>
      )}
      {body}
    </div>
  );
}

function PayView({ t, shop }: { t: Ticket; shop: Shop }) {
  const { s, dispatch } = useApp();
  const [method, setMethod] = useState<PayMethod>('app_wallet');
  const [tip, setTip] = useState(0);
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const total = t.price + tip;
  const submit = () => setErr(dispatch((st, r) => pay(st, r, { method, tip, stars, tags, comment })));
  return (
    <div className="c-pad">
      <div><span className="eyebrow">نعيمًا!</span><h1 className="title">خلصت مع {t.barber}</h1><span className="muted">{shop.name}</span></div>
      <div className="bill">
        <div><span>{ticketLabel(t)}</span><b className="num">{egp(t.price)}</b></div>
        <div><span>بقشيش</span><b className="num">{egp(tip)}</b></div>
        <div className="tot"><span>المطلوب</span><b className="num">{egp(total)}</b></div>
      </div>
      <h2 className="h4">طريقة الدفع</h2>
      <div className="pay-grid" role="radiogroup" aria-label="طريقة الدفع">
        {PAY_KEYS.map((k) => (
          <button key={k} role="radio" aria-checked={method === k} className={`pay-tile${method === k ? ' on' : ''}`} onClick={() => setMethod(k)}>
            <span className="pay-ico" aria-hidden="true"><Icon name={PAY_ICON[k]} size={24} /></span>
            <b>{PAY_METHODS[k].name}</b>
            <span>{k === 'app_wallet' ? `رصيدك ${s.me.wallet} ج.م` : PAY_METHODS[k].sub}</span>
          </button>
        ))}
      </div>
      <h2 className="h4">بقشيش للحلاق</h2>
      <div className="chips">
        {[0, 10, 20, 30].map((v) => <button key={v} className={`chip${tip === v ? ' on' : ''}`} onClick={() => setTip(v)}>{v ? egp(v) : 'من غير'}</button>)}
      </div>
      <div className="between">
        <h2 className="h4">قيّم {t.barber}</h2>
        <div className="stars">
          {[1, 2, 3, 4, 5].map((v) => <button key={v} className={stars >= v ? 'on' : ''} onClick={() => setStars(v)} aria-label={`${v} نجوم`}>★</button>)}
        </div>
      </div>
      <div className="chips">
        {REVIEW_TAGS.map((tg) => (
          <button key={tg} className={`chip${tags.includes(tg) ? ' on' : ''}`} onClick={() => setTags((c) => (c.includes(tg) ? c.filter((x) => x !== tg) : [...c, tg]))}>{tg}</button>
        ))}
      </div>
      <textarea id="feedback" className="input" placeholder="اكتب رأيك (اختياري)" value={comment} onChange={(e) => setComment(e.target.value)} />
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn xl" onClick={submit}>
        {method === 'cash' ? `أكّد إنك دفعت ${egp(total)} كاش` : `ادفع ${egp(total)}`}{stars ? ' وابعت التقييم' : ''}
      </button>
      <p className="muted small text-center">الدفع هنا تجريبي ومفيش فلوس بتتحول.</p>
    </div>
  );
}

function DoneView({ t, shop }: { t: Ticket; shop: Shop }) {
  const { s, dispatch } = useApp();
  const [reminded, setReminded] = useState(false);
  const v = s.me.visits % 10;
  const pts = Math.round((t.price + (t.payment?.tip ?? 0)) / 10);
  return (
    <div className="c-pad text-center">
      <div className="done-mark"><Icon name="check" size={38} /></div>
      <h1 className="title">اتدفع {egp(t.payment?.total ?? 0)}</h1>
      <span className="muted">{t.payment ? PAY_METHODS[t.payment.method].name : ''} · {shop.name}</span>
      <div className="acc-card" style={{ textAlign: 'start' }}>
        <span>كسبت <b>+{pts} نقطة</b></span>
        <span>{v} من 10 حلاقات · الحلاقة العاشرة ببلاش</span>
        <div className="bar"><i style={{ width: `${v * 10}%` }} /></div>
      </div>
      <div className="actions">
        {reminded
          ? <div className="note ok"><span>تمام، هنفكرك تحلق تاني بعد 3 أسابيع.</span></div>
          : <button className="btn ghost" onClick={() => setReminded(true)}>فكّرني أحلق تاني بعد 3 أسابيع</button>}
        <Link href={`/s/${shop.slug}`} className="btn ghost" onClick={() => dispatch((st) => dismissTicket(st))}>احجز تاني في {shop.name}</Link>
        <Link href="/" className="btn" onClick={() => dispatch((st) => dismissTicket(st))}>رجوع للرئيسية</Link>
      </div>
    </div>
  );
}

function ClosedView({ t }: { t: Ticket }) {
  const { dispatch } = useApp();
  return (
    <div className="c-pad">
      <h1 className="title">دوري</h1>
      <div className="empty">
        <b style={{ color: 'var(--ink)', fontSize: 16 }}>{t.status === 'no_show' ? 'اتسجل غياب على الحجز ده' : 'الحجز ده اتلغى'}</b>
        {t.status === 'no_show' ? 'مجتش في المهلة، فالحجز اتلغى.' : 'تقدر تحجز دور جديد في أي وقت.'}
        <Link className="btn sm" href="/" onClick={() => dispatch((st) => dismissTicket(st))}>احجز دور جديد</Link>
      </div>
    </div>
  );
}
