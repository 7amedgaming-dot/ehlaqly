'use client';
// Admin 4.0 (4.5a): the health score of every working shop with what it lost points for (admin_shop_health). For follow-up only.
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { Loading } from '@/components/ui';
import { call } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';

const WEIGHTS = [['activity', 'آخر نشاط'], ['regular', 'انتظام الاستخدام'], ['reply', 'الرد على طلبات الحجز'], ['profile', 'اكتمال البيانات'],
  ['volume', 'عدد الحجوزات والفواتير'], ['rating', 'تقييم الزباين'], ['plan', 'الاشتراك والتجديد'], ['complaints', 'الشكاوى']] as const;
const BANDS = [['risk', 'معرض لإلغاء الاشتراك', 'busy'], ['inactive', 'غير نشط', 'busy'], ['watch', 'يحتاج متابعة', 'warn'], ['stable', 'مستقر', ''],
  ['great', 'نشط وممتاز', 'free'], ['new', 'جديد', '']] as const;
type Reason = { key: string; n: number | null; lost: number };
type Item = { id: string; name: string; area: string; score: number | null; band: (typeof BANDS)[number][0]; reasons: Reason[]; staff: string | null; next: string | null };
type Data = { weights: Record<string, number>; can_edit: boolean; items: Item[] };
const PAGE = 50;
const num = (x: number) => x.toLocaleString(uiLocale());

export default function AdminShopHealth() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [band, setBand] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    const x = await call<Data>('admin_shop_health');
    setD(x); setForm(Object.fromEntries(WEIGHTS.map(([k]) => [k, String(x.weights[k])])));
  }, []);
  useEffect(() => { load().catch((e) => setMsg({ ok: false, t: (e as Error).message })); }, [load]);
  if (!d) return msg ? <p className="err" role="alert">{t(msg.t)}</p> : <Loading />;
  const sum = WEIGHTS.reduce((a, [k]) => a + Number(form[k]), 0);
  const changed = WEIGHTS.some(([k]) => form[k] !== String(d.weights[k]));
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await call('admin_shop_health_save', { p_weights: Object.fromEntries(WEIGHTS.map(([k]) => [k, form[k].trim() === '' ? null : Number(form[k])])) });
      await load(); setMsg({ ok: true, t: 'اتحفظ.' });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const why = ({ key, n }: Reason) => {
    switch (key) {
      case 'activity': return n === null ? t('مفيش حجز ولا فاتورة من 30 يوم') : t('آخر حجز أو فاتورة من {n} يوم', { n: num(n) });
      case 'regular': return t('اشتغل {n} يوم من آخر 30', { n: num(n ?? 0) });
      case 'reply': return t('{n} طلب من غير رد في 30 يوم', { n: num(n ?? 0) });
      case 'services': return t('مفيش خدمات بأسعار');
      case 'photos': return t('مفيش صور');
      case 'place': return t('المكان أو المواعيد ناقصين');
      case 'volume': return t('{n} حجز وفاتورة في 30 يوم', { n: num(n ?? 0) });
      case 'rating': return t('متوسط تقييمه {n}', { n: num(n ?? 0) });
      case 'plan_trial': return t('لسه في المدة المجانية');
      case 'plan_grace': return t('في مهلة السماح');
      case 'plan_ended': return t('اشتراكه منتهي');
      case 'complaints': return t('{n} طلب دعم مفتوح', { n: num(n ?? 0) });
      default: return key;
    }
  };
  const items = band ? d.items.filter((x) => x.band === band) : d.items;
  return (
    <>
      <section className="card grid gap-3" aria-label={t('صحة المحلات')}>
        <h2 className="h3 row"><Icon name="chart" size={22} />{t('صحة المحلات')}</h2>
        <p className="note"><Icon name="info" size={18} /><span>{t('للمتابعة بس: الحلاق مش بيشوف الدرجة، ومفيش محل بيتوقف أو بيختفي بسببها.')}</span></p>
        <div className="chips">
          <button type="button" className={`chip${band ? '' : ' on'}`} aria-pressed={!band} onClick={() => { setBand(''); setShown(PAGE); }}>{t('الكل')} ({num(d.items.length)})</button>
          {BANDS.map(([k, label]) => <button key={k} type="button" className={`chip${band === k ? ' on' : ''}`} aria-pressed={band === k}
            onClick={() => { setBand(k); setShown(PAGE); }}>{t(label)} ({num(d.items.filter((x) => x.band === k).length)})</button>)}
        </div>
        {!items.length && <p className="muted small">{t('مفيش محلات هنا.')}</p>}
        {items.slice(0, shown).map((x) => {
          const [, label, tone] = BANDS.find(([k]) => k === x.band)!;
          return <article key={x.id} className="admin-shop">
            <div className="between wrap"><button type="button" className="link-btn" style={{ textAlign: 'start', overflowWrap: 'anywhere' }}
              onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: x.id }))}>{x.name}</button>
              <span className="row gap-2">{x.score !== null && <b className="num" style={{ whiteSpace: 'nowrap' }}>{t('{n} من 100', { n: num(x.score) })}</b>}<span className={`pill ${tone}`}>{t(label)}</span></span></div>
            {x.reasons.length > 0 && <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>
              {x.reasons.map((r) => <li key={r.key}>{why(r)}: {t('ناقص {n}', { n: num(r.lost) })}</li>)}</ul>}
            <span className="small muted" style={{ overflowWrap: 'anywhere' }}>{[x.area, x.staff && t('مع {name}', { name: x.staff }), x.next && `${t('متابعة')} ${new Date(x.next).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' })}`].filter(Boolean).join(' · ')}</span>
          </article>;
        })}
        {items.length > shown && <button type="button" className="btn sm ghost" onClick={() => setShown(shown + PAGE)}>{t('اعرض المزيد')}</button>}
        <small className="muted">{t('المحل الجديد بيستنى 14 يوم قبل ما ياخد درجة. البند اللي مفيش له بيانات وزنه بيتوزع على الباقي. المحلات الموقوفة أو المخفية أو اللي لسه ما اتفعّلتش مش بتتحسب.')}</small>
      </section>
      <section className="card grid gap-2" aria-label={t('أوزان التقييم')}>
        <b>{t('أوزان التقييم')}</b>
        <form className="grid gap-2" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {WEIGHTS.map(([k, label]) => <label key={k} className="between small"><span>{t(label)}</span>
            <input className="input sm" style={{ width: 80, flexShrink: 0 }} type="number" inputMode="numeric" min={0} max={100} value={form[k]} disabled={!d.can_edit}
              onChange={(e) => { setForm({ ...form, [k]: e.target.value }); setMsg(null); }} /></label>)}
          <span className={`small ${sum === 100 ? 'muted' : 'err'}`} role="status">{t('المجموع {n} من 100', { n: num(sum) })}</span>
          {d.can_edit && changed && <button className="btn sm" disabled={busy || sum !== 100}>{t('احفظ')}</button>}
        </form>
        {msg && <p className={msg.ok ? 'note' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{t(msg.t)}</span></p>}
      </section>
    </>
  );
}
