'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { askConfirm } from '@/components/Dialogs';
import StaffJoinRequests from './StaffJoinRequests';
import { softFail, loadFailed, ErrorNote, Loading, useDraft, UNDO_MS } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import Icon from '@/components/Icon';
import { CUSTOM_PERMS, PERM_LABEL, ROLE_LABEL, TEAM_ROLES } from '@/lib/shop-roles';
import { call } from '@/lib/sb';

import { SITE } from '@/lib/site';
import { onlyDigits } from '@/lib/format';
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });

/* ============================================================ offers to past customers */
export function OffersPanel({ shopId }: { shopId: string }) {
  const t = useT();
  const [aud, setAud] = useState<number | null>(null);
  const [list, setList] = useState<{ id: string; title: string; body: string; recipients: number; created_at: string }[]>([]);
  const [title, setTitle] = useDraft(`offer-title:${shopId}`, '');   // drafts survive leaving the page (R6.4)
  const [body, setBody] = useDraft(`offer-body:${shopId}`, '');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void call<number>('shop_offer_audience', { p_shop: shopId }).then(setAud).catch(softFail(setAud, 0));
    void call<typeof list>('shop_offers', { p_shop: shopId }).then(setList).catch(loadFailed());
  }, [shopId]);
  useEffect(() => { load(); }, [load]);
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const n = await call<number>('shop_offer_send', { p_shop: shopId, p_title: title, p_body: body });
      setMsg({ ok: true, t: t('العرض وصل لـ {v0} زبون.', { v0: n.toLocaleString(uiLocale()) }) }); setTitle(''); setBody(''); load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const ideas = ['خصم 20% الأسبوع ده', 'الحلاقة + الدقن بسعر خاص', 'عرض العيد', 'حلاقة الأطفال بنص السعر'];
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="bell" size={22} />{t('ابعت عرض لزباينك')}</h2>
      <p className="muted small" style={{ margin: 0 }}>{t('العرض بيوصل إشعار لكل زبون خلص عندك عن طريق احلقلي آخر 6 شهور')}{aud != null ? t(' ({v0} زبون)', { v0: aud.toLocaleString(uiLocale()) }) : ''}{t('. عرض واحد كل أسبوع.')}</p>
      <div className="chips">{ideas.map((x) => <button key={x} type="button" className="chip" onClick={() => setTitle(x)}>{x}</button>)}</div>
      <label className="field"><span className="small muted">{t('عنوان العرض')}</span><input className="input" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('مثلاً: خصم 20% الأسبوع ده')} /></label>
      <label className="field"><span className="small muted">{t('التفاصيل')}</span><textarea className="input" rows={2} maxLength={200} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('على القص والدقن، لحد يوم الخميس. احجز من احلقلي.')} /></label>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
      <button className="btn" disabled={busy || !aud} onClick={send}><Icon name="bell" size={18} />{busy ? t('بنبعت...') : t('ابعت العرض')}</button>
      {list.length > 0 && (
        <div className="grid gap-2">
          <b className="small">{t('العروض اللي اتبعتت')}</b>
          {list.map((o) => <div key={o.id} className="qitem"><div className="qmain"><b>{t(o.title)}</b>{t(o.body)}</div><span className="small muted">{fmtDay(o.created_at)} · {o.recipients.toLocaleString(uiLocale())}</span></div>)}
        </div>
      )}
    </section>
  );
}

/* ============================================================ the team */
type CustomRole = { id: string; name: string; perms: string[]; members: number };
type Member = { chair_id: string; barber: string; role: (typeof TEAM_ROLES)[number] | 'custom'; custom_role_id: string | null; commission_pct: number; status: string; linked: boolean; phone: string | null; in_since: string | null; today_min: number };
export function TeamPanel({ shopId, shopName }: { shopId: string; shopName: string }) {
  const t = useT();
  const [team, setTeam] = useState<{ invite_code: string; members: Member[]; custom_roles?: CustomRole[] } | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<typeof team>('shop_team', { p_shop: shopId }).then(setTeam).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } };
  if (!team) return err ? <ErrorNote error={err} retry={() => { setErr(null); void load(); }} /> : <Loading label={t('بنحمّل الفريق...')} />;
  const invite = `اشتغل معايا على احلقلي في ${shopName}.\n1. افتح ${SITE}/login?as=barber واعمل حساب حلاق.\n2. اختار «انضم لمحل بكود» واكتب الكود: ${team.invite_code}`;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="users" size={22} />{t('فريق المحل')}</h2>
      <div className="copy-row"><span className="small">{t('كود الانضمام')}</span><b dir="ltr" className="num">{team.invite_code}</b></div>
      <div className="actions two">
        <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{t('ابعته واتساب')}</a>
        <button className="btn ghost" onClick={() => run(() => call('shop_invite_reset', { p_shop: shopId }))}>{t('كود جديد')}</button>
      </div>
      <span className="muted small">{t('الحلاق بيدخل الكود ويبعت طلب انضمام. حسابه بياخد صلاحية فريق المحل لما توافق على الطلب.')}</span>
      <span className="muted small">{t('مدير: الدور والكاشير والزباين والتقارير والسجل. كاشير: الدور والكاشير والزباين والوردية. محاسب: الحسابات والتقارير والسجل. حلاق: الدور والكاشير وأرقامه هو بس.')}</span>
      <CustomRoles shopId={shopId} roles={team.custom_roles ?? []} run={run} />
      <StaffJoinRequests shop={shopId} unlinked={team.members.filter((m) => !m.linked)} onChange={load} />
      {team.members.map((m) => (
        <div key={m.chair_id} className="team-row">
          <div className="between">
            <b>{m.barber}</b>
            {m.in_since ? <span className="pill ok"><i className="live-dot" />{t('موجود من')} {new Date(m.in_since).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span>
              : m.linked ? <span className="pill off">{t('مش موجود')}</span> : <span className="pill warn">{t('من غير حساب')}</span>}
          </div>
          <span className="small muted">{m.phone ? <span dir="ltr" className="num">{m.phone}</span> : t('لسه ما دخلش بالكود')}{m.today_min ? t(' · النهارده {v0}س {v1}د', { v0: Math.floor(m.today_min / 60), v1: m.today_min % 60 }) : ''}</span>
          <div className="row flex-wrap">
            <div className="chips">
              {TEAM_ROLES.map((r) => (
                <button key={r} className={`chip${m.role === r ? ' on' : ''}`} onClick={() => run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: r, p_commission: m.commission_pct }))}>{t(ROLE_LABEL[r])}</button>
              ))}
              {(team.custom_roles ?? []).map((r) => (
                <button key={r.id} className={`chip${m.role === 'custom' && m.custom_role_id === r.id ? ' on' : ''}`}
                  onClick={() => run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: 'custom', p_commission: m.commission_pct, p_custom_role: r.id }))}>{r.name}</button>
              ))}
            </div>
            <label className="row small">{t('نسبته')}
              <input className="input num" style={{ width: 70 }} dir="ltr" inputMode="numeric" defaultValue={m.commission_pct}
                onBlur={(e) => { const v = Math.max(0, Math.min(100, Number(e.target.value) || 0)); if (v !== m.commission_pct) void run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: m.role, p_commission: v, p_custom_role: m.custom_role_id })); }} />%</label>
            {m.linked && <button className="btn sm ghost danger" onClick={async () => { if (await askConfirm(t('تشيل حساب {name} من المحل؟ مش هيقدر يدخل الديسك تاني لحد ما ينضم من جديد.', { name: m.barber }), { danger: true, ok: t('شيل حسابه') })) void run(() => call('shop_team_unlink', { p_chair: m.chair_id })); }}>{t('شيل حسابه')}</button>}
          </div>
        </div>
      ))}
      <div className="row"><input className="input" placeholder={t('اسم حلاق جديد')} aria-label={t('اسم حلاق جديد')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button className="btn sm" style={{ flex: 'none' }} disabled={name.trim().length < 2} onClick={() => run(async () => { await call('shop_team_add', { p_shop: shopId, p_name: name }); setName(''); })}><Icon name="plus" size={16} />{t('ضيف')}</button></div>
      {err && <p className="err">{err}</p>}
    </section>
  );
}

/** R26.1: the owner names a role and picks what it opens (owner-only rights are never on the list). */
function CustomRoles({ shopId, roles, run }: { shopId: string; roles: CustomRole[]; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const t = useT();
  const [edit, setEdit] = useState<{ id: string | null; name: string; perms: string[] } | null>(null);
  const toggle = (p: string) => setEdit((e) => e && { ...e, perms: e.perms.includes(p) ? e.perms.filter((x) => x !== p) : [...e.perms, p] });
  const save = () => edit && run(async () => {
    await call('shop_custom_role_save', { p_shop: shopId, p_id: edit.id, p_name: edit.name, p_perms: edit.perms }); setEdit(null);
  });
  return (
    <div className="grid gap-2">
      <div className="between"><b className="small">{t('أدوار مخصصة')}</b>
        {!edit && <button className="btn sm ghost" style={{ flex: 'none' }} onClick={() => setEdit({ id: null, name: '', perms: [] })}><Icon name="plus" size={16} />{t('دور جديد')}</button>}</div>
      {!roles.length && !edit && <span className="muted small">{t('اعمل دور باسم من عندك واختار هو يفتح إيه. الفريق وإعدادات المحل بتفضل لصاحب المحل بس.')}</span>}
      {roles.map((r) => (
        <div key={r.id} className="between small">
          <span><b>{r.name}</b> · {r.perms.map((p) => t(PERM_LABEL[p as keyof typeof PERM_LABEL] ?? p)).join('، ')}{r.members ? t(' · {v0} في الفريق', { v0: r.members.toLocaleString(uiLocale()) }) : ''}</span>
          <span className="row" style={{ flex: 'none' }}>
            <button className="btn sm ghost" onClick={() => setEdit({ id: r.id, name: r.name, perms: r.perms })}>{t('تعديل')}</button>
            {!r.members && <button className="btn sm ghost danger" onClick={async () => { if (await askConfirm(t('تمسح الدور «{name}»؟', { name: r.name }), { danger: true, ok: t('امسح') })) void run(() => call('shop_custom_role_delete', { p_id: r.id })); }}>{t('امسح')}</button>}
          </span>
        </div>
      ))}
      {edit && (
        <div className="grid gap-2">
          <input className="input" maxLength={30} placeholder={t('اسم الدور (مثلاً: مساعد)')} aria-label={t('اسم الدور')} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <div className="chips">{CUSTOM_PERMS.map((p) => (
            <button key={p} type="button" aria-pressed={edit.perms.includes(p)} className={`chip${edit.perms.includes(p) ? ' on' : ''}`} onClick={() => toggle(p)}>{t(PERM_LABEL[p])}</button>
          ))}</div>
          <div className="actions two">
            <button className="btn sm" disabled={edit.name.trim().length < 2 || !edit.perms.length} onClick={() => void save()}>{t('احفظ الدور')}</button>
            <button className="btn sm ghost" onClick={() => setEdit(null)}>{t('إلغاء')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================ reviews (the shop can't reply in public: master plan R23.2) */
type Rev = { ticket_id: string; stars: number; comment: string; tags: string[]; at: string; reply: string | null; hidden: boolean; name: string };
export function ReviewsPanel({ shopId }: { shopId: string; owner?: boolean }) {
  const t = useT();
  const [list, setList] = useState<Rev[] | null>(null);
  const load = useCallback(() => call<Rev[]>('shop_review_list', { p_shop: shopId }).then(setList).catch(softFail(setList, [])), [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (!list) return null;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="star" size={22} />{t('تقييمات الزباين (')}{list.length.toLocaleString(uiLocale())})</h2>
      {!list.length && <span className="muted small">{t('لسه مفيش تقييمات. كل زبون بيخلص بيقدر يقيّم.')}</span>}
      {list.map((r) => (
        <article key={r.ticket_id} className="review">
          <div className="between"><b>{t(r.name)}</b><span className="stars-row">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= r.stars ? 'on' : ''}>★</i>)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          {r.hidden && <span className="pill off">{t('مخفي بقرار الإدارة')}</span>}
        </article>
      ))}
    </section>
  );
}

/* ============================================================ door QR poster */
export function QrPanel({ slug, name }: { slug: string; name: string }) {
  const t = useT();
  const [svg, setSvg] = useState('');
  const url = `${SITE}/s/${slug}?r=1`;   // ?r=1: customers it brings count for the shop (QR referrals)
  useEffect(() => { void QRCode.toString(url, { type: 'svg', margin: 1, width: 240, color: { dark: '#1D1B18', light: '#FFFFFF' } }).then(setSvg); }, [url]);
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="ticket" size={22} />{t('QR على باب المحل')}</h2>
      <div className="qr-poster" id="print-receipt">
        <b className="qr-title">{name}</b>
        <span>{t('احجز دورك من موبايلك ومتستناش')}</span>
        <div className="qr-img" dangerouslySetInnerHTML={{ __html: svg }} />
        <span className="small">{t('صوّر الكود بكاميرا الموبايل')}</span>
        <b className="qr-brand">{t('احلقلي')}</b>
      </div>
      <div className="actions two">
        <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={18} />{t('اطبعه')}</button>
        <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(`احجز دورك في ${name} من غير انتظار: ${url}`)}`} target="_blank" rel="noreferrer"><Icon name="share" size={18} />{t('شارك اللينك')}</a>
      </div>
    </section>
  );
}

/* ============================================================ shop referrals */
type InviteInfo = { code: string; rewards_on: boolean; invitee_months: number; referred_by: string | null; my_months: number | null;
  rewarded: boolean; invited: number; invited_paid: number };
const monthsText = (m: number) => (m === 1 ? 'شهر' : m === 2 ? 'شهرين' : `${m} شهور`);
export function ReferralPanel({ shopId }: { shopId: string }) {
  const t = useT();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [other, setOther] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<InviteInfo>('shop_invite_info', { p_shop: shopId }).then(setInfo).catch(loadFailed(() => { void load(); })), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const gift = info && info.invitee_months > 0 ? ` وتاخد ${monthsText(info.invitee_months)} ببلاش` : '';
  const text = `سجّل محلك على احلقلي (${SITE}/barbers) واكتب كود الدعوة ${info?.code ?? ''}${gift}.`;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />{t('ادعي محل تاني وخد شهر ببلاش')}</h2>
      <span className="muted small">
        {info?.rewards_on === false ? t('باقة سيستم مالهاش مكافآت دعوة.') : t('لما محل تاني يسجّل بكودك ويدفع أول اشتراك، إنت بتاخد شهر ببلاش.')}
        {info && info.invitee_months > 0 ? t(' والمحل الجديد بياخد {v0} ببلاش.', { v0: monthsText(info.invitee_months) }) : ''}
      </span>
      <div className="copy-row"><span className="small">{t('كودك')}</span><b dir="ltr" className="num">{info?.code || '...'}</b></div>
      {info && info.invited > 0 && <span className="small">{t('دعيت')} {info.invited.toLocaleString(uiLocale())} {t('محل · دفع منهم')} {info.invited_paid.toLocaleString(uiLocale())}</span>}
      <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{t('ابعت الدعوة واتساب')}</a>
      {info?.referred_by ? (
        <span className="small">{t('إنت جاي من «')}{info.referred_by}».{info.my_months ? (info.rewarded ? t(' اتضافلك {v0} ببلاش.', { v0: monthsText(info.my_months) }) : t(' هيتضافلك {v0} ببلاش مع أول دفعة.', { v0: monthsText(info.my_months) })) : ''}</span>
      ) : (
        <div className="row"><input className="input" dir="ltr" placeholder={t('عندك كود دعوة من محل تاني؟')} aria-label={t('عندك كود دعوة من محل تاني؟')} value={other} maxLength={12} onChange={(e) => setOther(e.target.value.toUpperCase())} />
          <button className="btn sm" style={{ flex: 'none' }} disabled={other.length < 6}
            onClick={() => call<string>('shop_apply_referral', { p_shop: shopId, p_code: other })
              .then((n) => { setMsg({ ok: true, t: t('اتسجل إنك جاي من «{n}».', { n }) }); void load(); })
              .catch((e) => setMsg({ ok: false, t: (e as Error).message }))}>{t('ضيف')}</button></div>
      )}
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
  const t = useT();
  const [list, setList] = useState<{ id: string; day: string; category: string; amount: number; note: string }[]>([]);
  const [cat, setCat] = useState('rent');
  const [amount, setAmount] = useDraft(`expense-amount:${shopId}`, '');   // R6.4
  const [note, setNote] = useDraft(`expense-note:${shopId}`, '');
  const [err, setErr] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);   // the expense waiting for «متأكد؟»
  const [editing, setEditing] = useState<string | null>(null);  // the expense being edited (the form above fills with it)
  const [gone, setGone] = useState<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);   // deleted, «تراجع» for 5 s
  const load = useCallback(() => call<typeof list>('shop_expenses_list', { p_shop: shopId, p_from: from, p_to: to }).then(setList).catch(loadFailed(() => { void load(); })), [shopId, from, to]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    setErr(null);
    try {
      if (editing) await call('shop_expense_update', { p_expense: editing, p_category: cat, p_amount: Number(amount), p_note: note });
      else await call('shop_expense_add', { p_shop: shopId, p_category: cat, p_amount: Number(amount), p_note: note });
      setAmount(''); setNote(''); setEditing(null); await load(); onChange();
    } catch (e) { setErr((e as Error).message); }
  };
  const startEdit = (e: { id: string; category: string; amount: number; note: string }) => {
    setEditing(e.id); setCat(e.category); setAmount(String(e.amount)); setNote(e.note); setAsking(null); window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // delete waits the undo window so «تراجع» can bring it back without a round trip
  const remove = (id: string) => {
    setAsking(null);
    if (gone) { clearTimeout(gone.timer); void call('shop_expense_delete', { p_expense: gone.id }).then(() => { void load(); onChange(); }).catch((x) => setErr((x as Error).message)); }
    const timer = setTimeout(() => { setGone(null); void call('shop_expense_delete', { p_expense: id }).then(() => { void load(); onChange(); }).catch((x) => setErr((x as Error).message)); }, UNDO_MS);
    setGone({ id, timer });
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />{t('المصاريف')}</h2>
      <div className="src-tiles">{CATS.map((c) => <button key={c.k} type="button" className={`src-tile${cat === c.k ? ' on' : ''}`} onClick={() => setCat(c.k)}><Icon name={c.i} size={22} /><span>{c.l}</span></button>)}</div>
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="numeric" placeholder={t('المبلغ بالجنيه')} aria-label={t('المبلغ بالجنيه')} value={amount} onFocus={(e) => e.target.select()} onChange={(e) => setAmount(onlyDigits(e.target.value, 7))} />
        <input className="input" placeholder={t('ملاحظة (اختياري)')} aria-label={t('ملاحظة (اختياري)')} maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row">
        <button className="btn" disabled={!Number(amount)} onClick={add}><Icon name={editing ? 'check' : 'plus'} size={18} />{editing ? t('احفظ التعديل') : t('سجّل المصروف')}</button>
        {editing && <button className="btn ghost" onClick={() => { setEditing(null); setAmount(''); setNote(''); }}>{t('إلغاء')}</button>}
      </div>
      {gone && <p className="note" role="status"><span className="flex-1">{t('اتمسح المصروف.')}</span><button className="btn sm ghost" onClick={() => { clearTimeout(gone.timer); setGone(null); }}>{t('تراجع')}</button></p>}
      {err && <p className="err">{err}</p>}
      {list.filter((e) => e.id !== gone?.id).map((e) => (
        <div key={e.id} className="qitem">
          <div className="qmain"><b>{catLabel(e.category)} · <span className="num">{e.amount.toLocaleString(uiLocale())} {t('ج')}</span></b>{e.note || '—'} · {fmtDay(e.day)}</div>
          {asking === e.id ? (
            <span className="row small">{t('متأكد؟')}
              <button className="btn sm danger" onClick={() => remove(e.id)}>{t('امسح')}</button>
              <button className="btn sm ghost" onClick={() => setAsking(null)}>{t('لأ')}</button></span>
          ) : <span className="row">
              <button className="icon-btn" aria-label={t('عدّل مصروف {v0}', { v0: catLabel(e.category) })} onClick={() => startEdit(e)}><Icon name="edit" size={16} /></button>
              <button className="icon-btn" aria-label={t('امسح مصروف {v0}', { v0: catLabel(e.category) })} onClick={() => setAsking(e.id)}><Icon name="trash" size={16} /></button></span>}
        </div>
      ))}
    </section>
  );
}

/* ============================================================ check in / out (staff) */
export function CheckIn({ shopId }: { shopId: string }) {
  const t = useT();
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const load = useCallback(() => call<{ in_since: string | null }>('staff_me', { p_shop: shopId }).then((m) => setSince(m.in_since)).catch(() => setSince(undefined)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (since === undefined) return null;
  return (
    <button className={`btn sm ${since ? 'ghost' : ''}`} onClick={() => call('staff_check', { p_shop: shopId, p_in: !since }).then(load)}>
      <Icon name="clock" size={16} />{since ? t('سجّل انصراف (موجود من {v0})', { v0: new Date(since).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) }) : t('سجّل حضور')}
    </button>
  );
}
