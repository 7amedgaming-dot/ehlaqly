'use client';

import { onlyDigits } from '@/lib/format';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';

import { usePrefs, useT } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import type { DeskInfo } from './ReceiptDesk';
import { DAY_NAME, WEEK, hoursText, type DayHours } from './HoursEditor';
import { shopShareUrl } from './share-shop';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';

import { SITE } from '@/lib/site';
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });

/* ============================================================ offers to past customers */
export function OffersPanel({ shopId }: { shopId: string }) {
  const translate = useT();
  const [aud, setAud] = useState<number | null>(null);
  const [list, setList] = useState<{ id: string; title: string; body: string; recipients: number; created_at: string }[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void call<number>('shop_offer_audience', { p_shop: shopId }).then(setAud).catch(() => setAud(0));
    void call<typeof list>('shop_offers', { p_shop: shopId }).then(setList).catch(() => {});
  }, [shopId]);
  useEffect(() => { load(); }, [load]);
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const n = await call<number>('shop_offer_send', { p_shop: shopId, p_title: title, p_body: body });
      setMsg({ ok: true, t: `العرض وصل لـ ${n.toLocaleString('ar-EG')} زبون.` }); setTitle(''); setBody(''); load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const ideas = ['خصم 20% الأسبوع ده', 'الحلاقة + الدقن بسعر خاص', 'عرض العيد', 'حلاقة الأطفال بنص السعر'];
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="bell" size={22} />{translate('ابعت عرض لزباينك')}</h2>
      <p className="muted small" style={{ margin: 0 }}>{translate('العرض بيوصل إشعار لكل زبون خلص عندك عن طريق احلقلي آخر 6 شهور')}{aud != null ? ` (${aud.toLocaleString('ar-EG')} زبون)` : ''}{translate('. عرض واحد كل أسبوع.')}</p>
      <div className="chips">{ideas.map((x) => <button key={x} type="button" className="chip" onClick={() => setTitle(x)}>{x}</button>)}</div>
      <label className="field"><span className="small muted">{translate('عنوان العرض')}</span><input className="input" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً: خصم 20% الأسبوع ده" /></label>
      <label className="field"><span className="small muted">{translate('التفاصيل')}</span><textarea className="input" rows={2} maxLength={200} value={body} onChange={(e) => setBody(e.target.value)} placeholder="على القص والدقن، لحد يوم الخميس. احجز من احلقلي." /></label>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
      <button className="btn" disabled={busy || !aud} onClick={send}><Icon name="bell" size={18} />{busy ? 'بنبعت...' : translate('ابعت العرض')}</button>
      {list.length > 0 && (
        <div className="grid gap-2">
          <b className="small">{translate('العروض اللي اتبعتت')}</b>
          {list.map((o) => <div key={o.id} className="qitem"><div className="qmain"><b>{o.title}</b>{o.body}</div><span className="small muted">{fmtDay(o.created_at)} · {o.recipients.toLocaleString('ar-EG')}</span></div>)}
        </div>
      )}
    </section>
  );
}

/* ============================================================ the team */
type Member = { chair_id: string; barber: string; role: 'barber' | 'manager'; commission_pct: number; status: string; linked: boolean; phone: string | null; in_since: string | null; today_min: number };
export function TeamPanel({ shopId, shopName }: { shopId: string; shopName: string }) {
  const translate = useT();
  const [team, setTeam] = useState<{ invite_code: string; members: Member[] } | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<typeof team>('shop_team', { p_shop: shopId }).then(setTeam).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } };
  if (!team) return <div className="empty">{err ?? 'بنحمّل الفريق...'}</div>;
  const invite = `اشتغل معايا على احلقلي في ${shopName}.\n1. افتح ${SITE}/login?as=barber واعمل حساب حلاق.\n2. اختار «انضم لمحل بكود» واكتب الكود: ${team.invite_code}`;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="users" size={22} />{translate('فريق المحل')}</h2>
      <div className="copy-row"><span className="small">{translate('كود الانضمام')}</span><b dir="ltr" className="num">{team.invite_code}</b></div>
      <div className="actions two">
        <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{translate('ابعته واتساب')}</a>
        <button className="btn ghost" onClick={() => run(() => call('shop_invite_reset', { p_shop: shopId }))}>{translate('كود جديد')}</button>
      </div>
      <span className="muted small">{translate('الحلاق بيعمل حساب ويدخل الكود، فيشوف طلبات المحل والدور. خلّي الكود معاك، ولو اتسرّب اعمل كود جديد.')}</span>
      {team.members.map((m) => (
        <div key={m.chair_id} className="team-row">
          <div className="between">
            <b>{m.barber}</b>
            {m.in_since ? <span className="pill ok"><i className="live-dot" />{translate('موجود من')}{' '}{new Date(m.in_since).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span>
              : m.linked ? <span className="pill off">{translate('مش موجود')}</span> : <span className="pill warn">{translate('من غير حساب')}</span>}
          </div>
          <span className="small muted">{m.phone ? <span dir="ltr" className="num">{m.phone}</span> : 'لسه ما دخلش بالكود'}{m.today_min ? ` · النهارده ${Math.floor(m.today_min / 60)}س ${m.today_min % 60}د` : ''}</span>
          <div className="row flex-wrap">
            <div className="chips">
              {(['barber', 'manager'] as const).map((r) => (
                <button key={r} className={`chip${m.role === r ? ' on' : ''}`} onClick={() => run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: r, p_commission: m.commission_pct }))}>{r === 'barber' ? 'حلاق' : 'مدير'}</button>
              ))}
            </div>
            <label className="row small">{translate('نسبته')}<input className="input num" style={{ width: 70 }} dir="ltr" inputMode="numeric" defaultValue={m.commission_pct}
                onBlur={(e) => { const v = Math.max(0, Math.min(100, Number(e.target.value) || 0)); if (v !== m.commission_pct) void run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: m.role, p_commission: v })); }} />%</label>
            {m.linked && <button className="btn sm ghost danger" onClick={() => run(() => call('shop_team_unlink', { p_chair: m.chair_id }))}>{translate('شيل حسابه')}</button>}
          </div>
        </div>
      ))}
      <div className="row"><input className="input" placeholder={translate('اسم حلاق جديد')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button className="btn sm" style={{ flex: 'none' }} disabled={name.trim().length < 2} onClick={() => run(async () => { await call('shop_team_add', { p_shop: shopId, p_name: name }); setName(''); })}><Icon name="plus" size={16} />{translate('ضيف')}</button></div>
      {err && <p className="err">{err}</p>}
    </section>
  );
}

/* ============================================================ reviews and replies */
type Rev = { ticket_id: string; stars: number; comment: string; tags: string[]; at: string; reply: string | null; hidden: boolean; name: string };
export function ReviewsPanel({ shopId, owner }: { shopId: string; owner: boolean }) {
  const translate = useT();
  const [list, setList] = useState<Rev[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<Rev[]>('shop_review_list', { p_shop: shopId }).then(setList).catch(() => setList([])), [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (!list) return null;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="star" size={22} />{translate('تقييمات الزباين (')}{list.length.toLocaleString('ar-EG')})</h2>
      {!list.length && <span className="muted small">{translate('لسه مفيش تقييمات. كل زبون بيخلص بيقدر يقيّم.')}</span>}
      {list.map((r) => (
        <article key={r.ticket_id} className="review">
          <div className="between"><b>{r.name}</b><span className="stars-row">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= r.stars ? 'on' : ''}>★</i>)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          {r.hidden && <span className="pill off">{translate('مخفي بقرار الإدارة')}</span>}
          {r.reply ? <p className="reply"><b>{translate('ردك:')}</b> {r.reply}</p> : owner && (
            <div className="row">
              <input className="input" maxLength={300} placeholder={translate('رد على الزبون (بيظهر للكل)')} value={draft[r.ticket_id] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [r.ticket_id]: e.target.value }))} />
              <button className="btn sm" style={{ flex: 'none' }} disabled={!(draft[r.ticket_id] ?? '').trim()}
                onClick={() => call('shop_review_reply', { p_ticket: r.ticket_id, p_reply: draft[r.ticket_id] }).then(load).catch((e) => setErr((e as Error).message))}>{translate('رد')}</button>
            </div>
          )}
        </article>
      ))}
      {err && <p className="err">{err}</p>}
    </section>
  );
}

/* ============================================================ door QR poster and the shop screen */
export function QrPanel({ slug, name, shopId, info, showScreen = true }: {
  slug: string; name: string; shopId: string; info: DeskInfo | null; showScreen?: boolean;
}) {
  const translate = useT();
  const { t, prefs: { lang } } = usePrefs();
  const [week, setWeek] = useState<DayHours[]>([]);
  useEffect(() => {
    let active = true;
    void call<DayHours[]>('shop_hours_get', { p_shop: shopId }).then((hours) => { if (active) setWeek(hours); }).catch(() => {});
    return () => { active = false; };
  }, [shopId]);
  const prices = (info?.services ?? []).filter((service) => service.offered);
  const priceLine = (s: (typeof prices)[number]) => t('{service} · {price} جنيه', { service: s.name, price: fmtNum(s.price, lang) });
  const schedule = week.length === 7
    ? WEEK.flatMap((dow) => week.filter((day) => day.dow === dow).map((day) => t(DAY_NAME[dow]) + ' ' + hoursText(day)))
    : info?.hours ? [info.hours] : [];
  const [svg, setSvg] = useState('');
  const url = SITE + '/s/' + encodeURIComponent(slug);
  const share = shopShareUrl([name, ...prices.slice(0, 3).map(priceLine), ...schedule, url]);
  useEffect(() => { void QRCode.toString(url, { type: 'svg', margin: 1, width: 240, color: { dark: '#1D1B18', light: '#FFFFFF' } }).then(setSvg); }, [url]);
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="ticket" size={22} />{translate('QR على باب المحل')}</h2>
      <div className="qr-poster" id="print-receipt">
        <b className="qr-title">{name}</b>
        <span>{t('احجز دورك من موبايلك ومتستناش')}</span>
        {prices.length > 0 && <div className="grid gap-1 text-start">
          <b>{t('قائمة الأسعار')}</b>
          {prices.map((service) => <span key={service.key}>{priceLine(service)}</span>)}
        </div>}
        {schedule.length > 0 && <div className="grid small text-start">
          {schedule.map((line, i) => <span key={i}>{line}</span>)}
        </div>}
        <div className="qr-img" dangerouslySetInnerHTML={{ __html: svg }} />
        <span className="small">{translate('صوّر الكود بكاميرا الموبايل')}</span>
        <b className="qr-brand">{translate('احلقلي')}</b>
      </div>
      <div className="actions two">
        <button className="btn ghost" onClick={() => window.print()} disabled={!svg}><Icon name="print" size={18} />{t('اطبع الأسعار والـ QR')}</button>
        <a className="btn ghost" href={share} target="_blank" rel="noreferrer"><Icon name="share" size={18} />{t('ابعت لينك محلي')}</a>
      </div>
      {showScreen && <>
        <h2 className="desk-h"><Icon name="tv" size={22} />{translate('شاشة الدور في المحل')}</h2>
        <span className="muted small">{translate('افتح اللينك ده على تلفزيون أو تابلت في المحل: بيعرض الكراسي والدور والـ QR طول اليوم.')}</span>
        <a className="btn ghost" href={'/screen/' + slug} target="_blank" rel="noreferrer"><Icon name="external" size={18} />{translate('افتح شاشة الدور')}</a>
      </>}
    </section>
  );
}

/* ============================================================ shop referrals */
export function ReferralPanel({ shopId }: { shopId: string }) {
  const translate = useT();
  const [code, setCode] = useState('');
  const [other, setOther] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => { void call<string>('shop_referral_code', { p_shop: shopId }).then(setCode).catch(() => {}); }, [shopId]);
  const text = `سجّل محلك على احلقلي (${SITE}/barbers) واكتب كود الدعوة ${code}، وكل واحد فينا ياخد شهر ببلاش.`;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />{translate('ادعي محل تاني وخد شهر ببلاش')}</h2>
      <span className="muted small">{translate('لما محل تاني يسجّل بكودك ويدفع أول اشتراك، إنتو الاتنين بتاخدوا شهر ببلاش.')}</span>
      <div className="copy-row"><span className="small">{translate('كودك')}</span><b dir="ltr" className="num">{code || '...'}</b></div>
      <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{translate('ابعت الدعوة واتساب')}</a>
      <div className="row"><input className="input" dir="ltr" placeholder={translate('عندك كود دعوة من محل تاني؟')} value={other} maxLength={12} onChange={(e) => setOther(e.target.value.toUpperCase())} />
        <button className="btn sm" style={{ flex: 'none' }} disabled={other.length < 6}
          onClick={() => call<string>('shop_apply_referral', { p_shop: shopId, p_code: other }).then((n) => setMsg({ ok: true, t: `اتسجل إنك جاي من «${n}». الشهر الببلاش بيتضاف مع أول دفعة.` })).catch((e) => setMsg({ ok: false, t: (e as Error).message }))}>{translate('ضيف')}</button></div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
    </section>
  );
}

/* ============================================================ expenses (owner, in the report tab) */
const CATS = [
  { k: 'rent', l: 'إيجار', i: 'home' }, { k: 'salaries', l: 'مرتبات', i: 'users' }, { k: 'bills', l: 'كهربا وميه', i: 'alert' },
  { k: 'supplies', l: 'أدوات وخامات', i: 'scissors' }, { k: 'maintenance', l: 'صيانة', i: 'gear' }, { k: 'other', l: 'حاجة تانية', i: 'receipt' },
];
export const catLabel = (k: string) => CATS.find((c) => c.k === k)?.l ?? k;
export function ExpensesPanel({ shopId, from, to, onChange }: { shopId: string; from: string; to: string; onChange: () => void }) {
  const translate = useT();
  const t = useT();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [confirmAmount, setConfirmAmount] = useState(false);
  const [list, setList] = useState<{ id: string; day: string; category: string; amount: number; note: string }[]>([]);
  const [cat, setCat] = useState('rent');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<typeof list>('shop_expenses_list', { p_shop: shopId, p_from: from, p_to: to }).then(setList).catch(() => {}), [shopId, from, to]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(timer);
  }, [undo]);

  const reset = () => { setEditing(null); setAmount(''); setNote(''); setConfirmAmount(false); };
  const perform = async (operation: () => Promise<unknown>) => {
    setErr(null); setWorking(true);
    try { await operation(); await load(); onChange(); }
    catch (e) { setErr((e as Error).message); }
    finally { setWorking(false); }
  };
  const save = () => {
    if (Number(amount) > 10000 && !confirmAmount) { setConfirmAmount(true); return; }
    void perform(async () => {
      if (editing) await call('shop_expense_update', { p_expense: editing, p_amount: Number(amount), p_note: note });
      else await call('shop_expense_add', { p_shop: shopId, p_category: cat, p_amount: Number(amount), p_note: note });
      reset();
    });
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />{translate('المصاريف')}</h2>
      {!editing && <div className="src-tiles">{CATS.map((c) => <button key={c.k} type="button" className={`src-tile${cat === c.k ? ' on' : ''}`} onClick={() => setCat(c.k)}><Icon name={c.i} size={22} /><span>{c.l}</span></button>)}</div>}
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="numeric" placeholder={translate('المبلغ بالجنيه')} value={amount} onFocus={(e) => e.target.select()} onChange={(e) => { setConfirmAmount(false); setAmount(onlyDigits(e.target.value).slice(0, 7)); }} />
        <input className="input" placeholder={translate('ملاحظة (اختياري)')} maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row flex-wrap">
        {confirmAmount && <span role="alert">{t('متأكد إن المبلغ ده صح؟')}</span>}
        <button className="btn" disabled={working || !Number(amount)} onClick={save}><Icon name={editing ? 'check' : 'plus'} size={18} />{t(editing ? 'احفظ المصروف' : 'سجّل المصروف')}</button>
        {(editing || confirmAmount) && <button className="btn ghost" disabled={working} onClick={() => confirmAmount ? setConfirmAmount(false) : reset()}>{t('إلغاء')}</button>}
      </div>
      {undo && <div className="note row" role="status">
        <span>{t('المصروف اتلغى.')}</span>
        <button type="button" className="btn sm ghost" disabled={working} onClick={() => void perform(async () => { await call('shop_expense_restore', { p_expense: undo }); setUndo(null); })}>{t('تراجع')}</button>
      </div>}
      {err && <p className="err">{err}</p>}
      {list.map((e) => (
        <div key={e.id} className="qitem">
          <div className="qmain"><b>{catLabel(e.category)} · <span className="num">{e.amount.toLocaleString('ar-EG')}{' '}{translate('ج')}</span></b>{e.note || '—'} · {fmtDay(e.day)}</div>
          <div className="row flex-wrap">
            {confirmDelete === e.id ? <>
              <span>{t('متأكد؟')}</span>
              <button type="button" className="btn sm ghost" disabled={working} onClick={() => setConfirmDelete(null)}>{t('إلغاء')}</button>
              <button type="button" className="btn sm" disabled={working} onClick={() => void perform(async () => {
                await call('shop_expense_delete', { p_expense: e.id });
                setConfirmDelete(null);
                if (editing === e.id) reset();
                setUndo(e.id);
              })}>{t('امسح')}</button>
            </> : <>
              <button type="button" className="btn sm ghost" disabled={working} onClick={() => {
                setEditing(e.id); setAmount(String(e.amount)); setNote(e.note ?? ''); setConfirmAmount(false);
              }}>{t('عدّل')}</button>
              <button type="button" className="icon-btn" aria-label={t('امسح المصروف')} disabled={working} onClick={() => setConfirmDelete(e.id)}><Icon name="trash" size={16} /></button>
            </>}
          </div>
        </div>
      ))}
    </section>
  );
}

/* ============================================================ check in / out (staff) */
export function CheckIn({ shopId }: { shopId: string }) {
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const load = useCallback(() => call<{ in_since: string | null }>('staff_me', { p_shop: shopId }).then((m) => setSince(m.in_since)).catch(() => setSince(undefined)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (since === undefined) return null;
  return (
    <button className={`btn sm ${since ? 'ghost' : ''}`} onClick={() => call('staff_check', { p_shop: shopId, p_in: !since }).then(load)}>
      <Icon name="clock" size={16} />{since ? `سجّل انصراف (موجود من ${new Date(since).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })})` : 'سجّل حضور'}
    </button>
  );
}
