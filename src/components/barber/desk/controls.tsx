import { Loading } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { call, myProfile, sb } from '@/lib/sb';
import Icon from '@/components/Icon';
import { usePoll } from '@/lib/poll';
import { useIosApp, useNative } from '@/lib/useNative';
import { useT } from '@/lib/prefs-context';
import dynamic from 'next/dynamic';
import { useShopLogoUrl } from '@/components/barber/shop-logo';
import { type ShopIdentity } from '@/components/barber/ShopContact';
import { fixInShopData, hiddenMessage } from '@/components/barber/shop-approval';
import { subBanner, subBannerText, type HomeStatus } from '@/components/barber/home-lib';
import ShopReview from '@/components/barber/ShopReview';
import ShopFreeze from '@/components/barber/ShopFreeze';
import { askConfirm } from '@/components/Dialogs';
import { useLoyaltyText, type LoyaltyRule } from '@/components/LoyaltyCard';
import { type MyShop, type OpenItems } from './types';
import { type Act } from './useDesk';

const ExpensesPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.ExpensesPanel), { loading: () => <Loading inline /> });

const Usage = dynamic(() => import('@/components/barber/Usage'), { loading: () => <Loading inline /> });

/** Close and open with the working hours (R11.8); the owner can still switch by hand at any time. */
export function AutoCloseSetting({ shop, act }: { shop: MyShop; act: Act }) {
  const t = useT();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    void sb().from('shops').select('auto_close').eq('id', shop.id).maybeSingle()
      .then(({ data }) => setOn(Boolean((data as { auto_close?: boolean } | null)?.auto_close)));
  }, [shop.id]);
  if (on === null) return null;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="clock" size={22} />{t('القفل التلقائي')}</h2>
      <label className="opt-row"><input type="checkbox" checked={on} disabled={!shop.owner} onChange={async (e) => {
        const v = e.target.checked;
        if (await act('shop_auto_close_set', { p_shop: shop.id, p_on: v }, v ? t('المحل هيقفل ويفتح مع مواعيد الشغل.') : t('القفل والفتح بإيدك بس.'))) setOn(v);
      }} />
        <span><b>{t('اقفل وافتح مع مواعيد الشغل')}</b><span className="muted small">{t('الطلبات بتقفل لوحدها مع آخر الوقت وبتفتح مع أوله. تقدر تفتح أو تقفل بإيدك في أي وقت.')}</span></span></label>
    </section>
  );
}

/** Big on/off switch: is the shop taking requests now. */
function OpenSwitch({ shop, act }: { shop: MyShop; act: Act }) {
  const t = useT();
  const [open, setOpen] = useState(shop.is_open);
  if (!shop.owner || !shop.is_verified) return null;
  return (
    <button className={`open-switch${open ? ' on' : ''}`} role="switch" aria-checked={open}
      onClick={async () => {
        if (open) {   // R11.8: say what is still open before closing
          const i = await call<OpenItems>('shop_open_items', { p_shop: shop.id }).catch(() => null);
          if (i && (i.requests + i.waiting + i.serving + i.appointments > 0 || i.open_shift)
            && !(await askConfirm(t('لسه فيه {r} طلب، {w} في الدور، {s} بيحلق، {a} ميعاد النهارده{shift}. القفل بيوقف الطلبات الجديدة بس، والدور الحالي مكمّل. تقفل؟',
              { r: i.requests, w: i.waiting, s: i.serving, a: i.appointments, shift: i.open_shift ? t('، والوردية لسه مفتوحة') : '' }), { ok: t('اقفل') }))) return;
        }
        if (await act('shop_update', { p_shop: shop.id, p_is_open: !open }, open ? t('المحل اتقفل للطلبات.') : t('المحل مفتوح للطلبات.'))) setOpen(!open);
      }}>
      <span className="knob" /><span>{open ? t('مفتوح') : t('مقفول')}</span>
    </button>
  );
}

/** Minutes from now to midnight in Cairo (at least 1). */
function minutesToMidnight(): number {
  const c = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  return Math.max(1, Math.min(1440, 24 * 60 - (c.getHours() * 60 + c.getMinutes())));
}

/**
 * Pause app bookings without closing the shop (Ehlaqly 2.0 decision 34): the queue, walk-ins, the desk's own
 * bookings and every booking already made carry on; only new bookings from customers on احلقلي wait.
 */
function PauseBookings({ shop, act }: { shop: MyShop; act: Act }) {
  const t = useT();
  const [until, setUntil] = useState<string | null | undefined>(undefined);
  const [pick, setPick] = useState(false);
  useEffect(() => {
    sb().from('shops').select('bookings_paused_until').eq('id', shop.id).maybeSingle()
      .then(({ data }) => setUntil((data as { bookings_paused_until: string | null } | null)?.bookings_paused_until ?? null), () => setUntil(null));
  }, [shop.id]);
  if (!shop.owner || !shop.is_verified || until === undefined) return null;
  const paused = until !== null && (until === 'infinity' || new Date(until).getTime() > Date.now());
  const set = async (minutes: number) => {
    const ok = await act('shop_bookings_pause', { p_shop: shop.id, p_minutes: minutes },
      minutes === 0 ? t('الحجز من احلقلي رجع.') : t('الحجز من احلقلي واقف. المحل لسه مفتوح والدور مكمّل.'));
    if (ok) {
      setPick(false);
      setUntil(minutes === 0 ? null : minutes === -1 ? 'infinity' : new Date(Date.now() + minutes * 60000).toISOString());
    }
  };
  if (paused) {
    const end = until === 'infinity' ? t('لحد ما ترجّعه') : t('لحد {v0}', { v0: new Date(until!).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) });
    return (
      <div className="note warn between" role="status">
        <span><Icon name="clock" size={18} /> {t('الحجز من احلقلي واقف')} · {end}</span>
        <button type="button" className="btn sm" style={{ width: 'auto' }} onClick={() => void set(0)}>{t('رجّع الحجز')}</button>
      </div>
    );
  }
  return pick ? (
    <div className="grid gap-1">
      <span className="small muted">{t('وقّف الحجز من احلقلي لمدة:')}</span>
      <div className="chips">
        <button type="button" className="chip" onClick={() => void set(60)}>{t('ساعة')}</button>
        <button type="button" className="chip" onClick={() => void set(180)}>{t('3 ساعات')}</button>
        <button type="button" className="chip" onClick={() => void set(minutesToMidnight())}>{t('لآخر النهارده')}</button>
        <button type="button" className="chip" onClick={() => void set(-1)}>{t('لحد ما أرجّعه')}</button>
        <button type="button" className="chip" onClick={() => setPick(false)}>{t('إلغاء')}</button>
      </div>
    </div>
  ) : (
    <button type="button" className="btn sm ghost" style={{ width: 'auto', justifySelf: 'start' }} onClick={() => setPick(true)}>
      <Icon name="clock" size={18} />{t('وقّف الحجز من احلقلي شوية')}
    </button>
  );
}

/** «صباح الخير يا (الاسم)» / «مساء الخير يا (الاسم)» by the hour in Cairo (Ehlaqly 2.0 barber home). */
function useHello() {
  const t = useT();
  const [first, setFirst] = useState<string | null>(null);
  useEffect(() => { void myProfile().then((p) => setFirst((p?.full_name || '').trim().split(/\s+/)[0] || null)).catch(() => {}); }, []);
  if (!first) return null;
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' }));
  return hour >= 4 && hour < 12 ? t('صباح الخير يا {v0}', { v0: first }) : t('مساء الخير يا {v0}', { v0: first });
}

export function ShopHead({ shop, act, onPlan, identity, home, onEdit, onReview }: { shop: MyShop; act: Act; onPlan: () => void; identity: ShopIdentity | null; home: HomeStatus | null; onEdit: () => void; onReview: () => void }) {
  const native = useNative();
  const ios = useIosApp();
  const t = useT();
  const logo = useShopLogoUrl();
  const banner = shop.owner ? subBanner(home?.sub ?? null) : null;
  const reasons = home?.hidden_reasons ?? [];
  // held or refused by the team with a reason: the owner sees it and sends the shop back (R9.12)
  const review = !shop.is_verified && shop.owner && !!identity?.status;
  const hello = useHello();
  return (
    <div className="desk-head">
      {hello && <p className="desk-hello">{hello}</p>}
      <div className="between">
        <div className="row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo && <img src={logo} alt={t('لوجو المحل')} className="shop-logo" />}
          <div className="grid">
          <h1 className="h3">{t(shop.name)}</h1>
          <span className="small muted">{shop.plan_name}{shop.state === 'trial' ? ' · ' + t('الفترة المجانية') : ''}</span>
          </div>
        </div>
        {shop.is_verified && <OpenSwitch shop={shop} act={act} />}
      </div>
      <PauseBookings shop={shop} act={act} />
      <Usage used={shop.used} limit={shop.limit} owner={shop.owner} onPlan={onPlan} />
      {review && <ShopReview shop={shop.id} identity={identity!} onEdit={onEdit} onSent={onReview} />}
      {/* why customers can't find the shop, each reason on its own line; the subscription is only one of them (R7.9) */}
      {!review && home && !home.visible && (
        <div className="note warn" role="status"><Icon name="eyeOff" size={18} />
          <span className="grid gap-1"><b>{t('المحل مش ظاهر للزباين دلوقتي:')}</b>
            {reasons.map((r) => <span key={r}>• {t(hiddenMessage(r))}</span>)}
            {home.freeze && <ShopFreeze shop={shop.id} freeze={home.freeze} act={act} onDone={onReview} />}</span>
          {shop.owner && reasons.some(fixInShopData) && <button type="button" className="link-btn" onClick={onEdit}>{t('بيانات المحل')}</button>}
        </div>
      )}
      {/* a small banner 7 / 3 / 1 days before the plan or the free month ends (R7.8) */}
      {banner && (
        <div className={`note sub-banner ${banner.level}`} role="status"><Icon name={banner.level === 'soon' ? 'clock' : 'alert'} size={18} />
          <span>{t(...subBannerText(banner))}</span>
          {ios === false && !native && <button type="button" className="link-btn" onClick={onPlan}>{t('جدّد')}</button>}
        </div>
      )}
      {shop.owner && shop.state !== 'active' && <button className="btn" onClick={onPlan}><Icon name="gift" size={20} />{t(ios !== false || native ? 'الباقة' : shop.state === 'trial' ? 'اشترك (الفترة المجانية شغّالة)' : 'اشترك')}</button>}
    </div>
  );
}

export function AcceptSetting({ shop, act, reload }: { shop: MyShop; act: Act; reload: () => void }) {
  const t = useT();
  const [auto, setAuto] = useState(shop.auto_accept);
  const pick = async (on: boolean) => {
    if (await act('shop_set_auto_accept', { p_shop: shop.id, p_on: on }, on ? t('القبول التلقائي اشتغل.') : t('كل حجز هيستنى تأكيدك.'))) { setAuto(on); reload(); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="check" size={22} />{t('إزاي الحجوزات تدخل؟')}</h2>
      <label className="opt-row"><input type="radio" name="accept" checked={!auto} onChange={() => pick(false)} disabled={!shop.owner} />
        <span><b>{t('أأكد الأول')}</b><span className="muted small">{t('كل طلب بيرن عندك وإنت تقبل أو ترفض.')}</span></span></label>
      <label className="opt-row"><input type="radio" name="accept" checked={auto} onChange={() => pick(true)} disabled={!shop.owner} />
        <span><b>{t('اقبل تلقائي')}</b><span className="muted small">{t('الحجز يدخل الدور على طول ويوصلك إشعار. لو الباقة اتملت بيستنى تأكيدك.')}</span></span></label>
      {!shop.owner && <span className="muted small">{t('صاحب المحل بس اللي يغيّر الإعدادات.')}</span>}
    </section>
  );
}

/** Owner turns the loyalty card on/off: every 10th finished visit is free (the first service). */
export function LoyaltySetting({ shopId }: { shopId: string }) {
  const t = useT();
  const text = useLoyaltyText();
  const [on, setOn] = useState<boolean | null>(null);
  const [rule, setRule] = useState<{ every: string; reward: 'free_service' | 'percent' | 'amount'; value: string }>({ every: '10', reward: 'free_service', value: '' });
  const [saved, setSaved] = useState<LoyaltyRule>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    void sb().from('shops').select('loyalty10, loyalty_every, loyalty_reward, loyalty_value').eq('id', shopId).maybeSingle().then(({ data }) => {
      setOn(!!data?.loyalty10);
      if (data) {
        const r = { every: data.loyalty_every ?? 10, reward: data.loyalty_reward ?? 'free_service', value: data.loyalty_value ?? 0 };
        setSaved(r); setRule({ every: String(r.every), reward: r.reward, value: r.value ? String(r.value) : '' });
      }
    });
  }, [shopId]);
  if (on === null) return null;
  const flip = async () => {
    setMsg(null);
    try { await call('shop_set_loyalty', { p_shop: shopId, p_on: !on }); setOn(!on); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const save = async () => {
    setMsg(null);
    try {
      const r = await call<LoyaltyRule>('shop_loyalty_config', { p_shop: shopId, p_every: Number(rule.every), p_reward: rule.reward, p_value: Number(rule.value || 0) });
      setSaved(r); setMsg({ ok: true, t: t('اتحفظ ✓') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const rewards: [LoyaltyRule['reward'] & string, string][] = [['free_service', 'أول خدمة ببلاش'], ['percent', 'خصم نسبة'], ['amount', 'خصم مبلغ']];
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="gift" size={22} />{t('كارت الولاء')}</h2>
      <label className="opt-row"><input type="checkbox" checked={on} onChange={flip} />
        <span><b>{text(saved)}</b><span className="muted small">{t('الزبون بياخد ختم مع كل زيارة بتخلص. في الزيارة اللي بتختارها بياخد الهدية على أول خدمة، والطلب بيظهرلك عليه «هدية الولاء». ده بيرجّع الزباين ليك.')}</span></span></label>
      {on && (
        <>
          <label className="field"><span className="small muted">{t('الهدية في الزيارة رقم (من 3 لـ 30)')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" value={rule.every} onChange={(e) => setRule({ ...rule, every: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
          <div className="chips" role="radiogroup" aria-label={t('نوع الهدية')}>
            {rewards.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={rule.reward === k} className={`chip${rule.reward === k ? ' on' : ''}`} onClick={() => setRule({ ...rule, reward: k })}>{t(l)}</button>)}
          </div>
          {rule.reward !== 'free_service' && (
            <label className="field"><span className="small muted">{rule.reward === 'percent' ? t('نسبة الخصم ٪ (من 5 لـ 100)') : t('مبلغ الخصم بالجنيه')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={rule.value} onChange={(e) => setRule({ ...rule, value: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></label>
          )}
          <button className="btn sm" style={{ justifySelf: 'start' }} onClick={save}>{t('احفظ')}</button>
        </>
      )}
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
    </section>
  );
}

/** «محل بسيط»: write down expenses (rent, bills...) and see the month's income minus expenses. */
export function StartExpenses({ shopId }: { shopId: string }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [r, setR] = useState<{ income: number; expenses: number | null; profit: number | null } | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const to = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const from = to.slice(0, 8) + '01';
  useEffect(() => { void call<{ income: number; expenses: number | null; profit: number | null }>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then((x) => { setR(x); setLoadErr(false); }).catch(() => setLoadErr(true)); }, [shopId, from, to, tick]);
  return (
    <div className="grid gap-3">
      {loadErr && <p className="err small" role="alert">{t('ماقدرناش نحمّل صافي الشهر. حدّث الصفحة.')}</p>}
      {r && r.profit != null && (
        <div className="kpi acc-net"><Icon name="chart" size={22} /><b className="num">{r.profit.toLocaleString(uiLocale())}</b>
          <span>{t('صافي الشهر =')} {r.income.toLocaleString(uiLocale())} {t('دخل −')} {(r.expenses ?? 0).toLocaleString(uiLocale())} {t('مصاريف')}</span></div>
      )}
      <ExpensesPanel shopId={shopId} from={from} to={to} onChange={() => setTick((x) => x + 1)} />
    </div>
  );
}

/** Admin 2.0 §22: tells the shop's team while احلقلي support is looking at the shop; the owner can end it at once. */
export function SupportSessionBanner({ shopId, owner }: { shopId: string; owner: boolean }) {
  const t = useT();
  const [s, setS] = useState<{ reason: string; expires_at: string } | null>(null);
  // every minute while the desk is visible (refactor PR 9: no polling from a hidden tab)
  usePoll(() => call<{ reason: string; expires_at: string } | null>('shop_support_active', { p_shop: shopId })
    .then((x) => setS(x && typeof x === 'object' && 'reason' in x ? x : null)), 60000);
  if (!s) return null;
  return (
    <div className="note sub-banner soon" role="status"><Icon name="alert" size={18} />
      <span>{t('فريق احلقلي فاتح جلسة دعم لمحلك (للاطلاع بس) لحد {time}. السبب: {reason}', {
        time: new Date(s.expires_at).toLocaleTimeString(uiLocale(), { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }), reason: s.reason })}</span>
      {owner && <button type="button" className="link-btn" onClick={() => void call('shop_support_end_mine', { p_shop: shopId }).then(() => setS(null)).catch(() => {})}>{t('انهِ الجلسة')}</button>}
    </div>
  );
}
