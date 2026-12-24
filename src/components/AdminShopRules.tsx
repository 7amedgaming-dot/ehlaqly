'use client';
// Booking Rules V4 2.6 and AC-04: the shop rules as settings, who reaches them now, exemptions and the log (admin_shop_rules).
// While the switch is off (the default) no shop is warned, hidden or frozen. On, the daily run warns, then freezes (AC-05).
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm, askText } from '@/components/Dialogs';
import { Loading } from '@/components/ui';
import { call } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';

const FIELDS = [
  ['quiet_warn', 'تنبيه: محدش من المحل فتح التطبيق من (يوم)'], ['quiet_freeze', 'تجميد: محدش من المحل فتح التطبيق من (يوم)'],
  ['window', 'نحسب الرد على الطلبات في آخر (يوم)'], ['min_requests', 'أقل عدد طلبات عشان نحكم'],
  ['reply_warn', 'تنبيه: طلبات من غير رد (%)'], ['reply_freeze', 'تجميد: طلبات من غير رد (%)'], ['new_days', 'المحل الجديد ما يتحسبش أول (يوم)'],
] as const;
type Rules = Record<(typeof FIELDS)[number][0], number>;
type Hit = { shop_id: string; shop: string; kind: 'quiet' | 'reply'; freeze: boolean; days?: number; asked?: number; missed?: number; pct?: number };
type Frozen = Hit & { at: string; appeal: string | null; times: number };
type Data = { rules: Rules; on?: boolean; frozen?: Frozen[]; since: string | null; can_edit: boolean; can_exempt: boolean; items: Hit[];
  exempt: { shop_id: string; shop: string; reason: string; by: string | null; at: string }[]; log: (Hit & { id: number; started_at: string; ended_at: string | null })[] };
const n = (x: number) => x.toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { dateStyle: 'medium', timeZone: 'Africa/Cairo' });

export default function AdminShopRules() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Hit[] | null>(null);   // who the unsaved numbers would reach
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    const x = await call<Data>('admin_shop_rules');
    setD(x); setPreview(null); setForm(Object.fromEntries(FIELDS.map(([k]) => [k, String(x.rules[k])])));
  }, []);
  useEffect(() => { load().catch((e) => setMsg({ ok: false, t: (e as Error).message })); }, [load]);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setMsg(null);
    try { await f(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  if (!d) return msg ? <p className="err" role="alert">{t(msg.t)}</p> : <Loading />;
  const rules = () => Object.fromEntries(FIELDS.map(([k]) => [k, form[k].trim() === '' ? null : Number(form[k])]));
  const changed = FIELDS.some(([k]) => form[k] !== String(d.rules[k]));
  const look = () => run(async () => setPreview((await call<Data>('admin_shop_rules', { p_rules: rules() })).items));
  const save = async () => {
    if (!await askConfirm(d.on ? t('القواعد شغالة. الأرقام الجديدة هتتطبق على كل المحلات من الحساب الجاي.')
      : t('القواعد الجديدة هتتحسب على كل المحلات. مفيش محل هيتجمد أو يوصله إشعار.'), { ok: t('احفظ') })) return;
    await run(async () => { await call('admin_shop_rules_save', { p_rules: rules() }); await load(); setMsg({ ok: true, t: t('اتحفظ.') }); });
  };
  const exempt = async (h: Hit) => {
    const why = await askText(t('ليه «{shop}» ما يتحسبش؟', { shop: h.shop }), { ok: t('استثني'), required: true });
    if (why?.trim()) await run(async () => { await call('admin_shop_rule_exempt', { p_shop: h.shop_id, p_reason: why.trim() }); await load(); });
  };
  const frozen = d.frozen ?? [];
  const turn = async () => {
    const reached = (freeze: boolean) => n(new Set(d.items.filter((h) => !freeze || h.freeze).map((h) => h.shop_id)).size);
    const ask = d.on ? t('كل المحلات المتجمدة ({n}) هترجع تظهر، ومفيش محل هيتجمد بعد كده.', { n: n(frozen.length) })
      : t('أصحاب المحلات اللي وصلت الحد هيوصلهم إنذار، واللي يفضل كده هيختفي من عند الزباين. دلوقتي: {warn} وصلوا حد التنبيه، منهم {freeze} وصلوا حد التجميد.', { warn: reached(false), freeze: reached(true) });
    if (!await askConfirm(ask, { ok: t(d.on ? 'اقفلها' : 'شغّلها') })) return;
    await run(async () => { await call('admin_shop_rules_switch', { p_on: !d.on }); await load(); setMsg({ ok: true, t: t(d.on ? 'القواعد اتقفلت.' : 'القواعد اشتغلت.') }); });
  };
  const lift = async (h: Frozen, exempt: boolean) => {
    const reason = (await askText(t('ليه بترجّع «{shop}»؟', { shop: h.shop }), { ok: t(exempt ? 'رجّعه واستثنيه' : 'رجّعه'), required: true }))?.trim();
    if (reason) await run(async () => { await call('admin_shop_freeze_lift', { p_shop: h.shop_id, p_reason: reason, p_exempt: exempt }); await load(); });
  };
  const why = (h: Hit) => h.kind === 'quiet' ? t('محدش فتح التطبيق من {n} يوم', { n: n(h.days ?? 0) })
    : t('{missed} من {asked} طلب من غير رد ({pct}%)', { missed: n(h.missed ?? 0), asked: n(h.asked ?? 0), pct: n(h.pct ?? 0) });
  const shop = (x: { shop_id: string; shop: string }) => <button type="button" className="link-btn" style={{ textAlign: 'start', overflowWrap: 'anywhere' }}
    onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: x.shop_id }))}>{x.shop}</button>;
  const level = (h: Hit) => <span className={`pill ${h.freeze ? 'busy' : 'warn'}`}>{t(h.freeze ? 'وصل حد التجميد' : 'وصل حد التنبيه')}</span>;
  const items = preview ?? d.items;
  return (
    <>
      <section className="card grid gap-3" aria-label={t('قواعد المحلات')}>
        <h2 className="h3 row"><Icon name="sliders" size={22} />{t('قواعد المحلات')}</h2>
        <p className="note"><Icon name="info" size={18} /><span>{d.on ? t('القواعد شغالة: إنذار لصاحب المحل الأول. بعده 72 ساعة لو محدش فتح التطبيق، أو 48 ساعة و3 طلبات كمان لو مش بيرد، والمحل بيختفي من عند الزباين مؤقتًا. حجوزاته واشتراكه زي ما هم.')
          : t('مراقبة بس: مفيش محل بيتجمد أو بيختفي أو بيوصله إشعار من هنا.')}</span></p>
        {d.can_edit && d.on !== undefined && <button type="button" className={`btn sm${d.on ? ' ghost' : ''}`} style={{ width: 'auto', justifySelf: 'start' }} disabled={busy || changed}
          onClick={() => void turn()}>{t(d.on ? 'اقفل الإنذار والتجميد' : 'شغّل الإنذار والتجميد')}</button>}
        <form className="grid gap-2" noValidate onSubmit={(e) => { e.preventDefault(); void look(); }}>
          {FIELDS.map(([k, label]) => <label key={k} className="between small"><span>{t(label)}</span>
            <input className="input sm" style={{ width: 80, flexShrink: 0 }} type="number" inputMode="numeric" min={0} value={form[k]} disabled={!d.can_edit}
              onChange={(e) => { setForm({ ...form, [k]: e.target.value }); setPreview(null); setMsg(null); }} /></label>)}
          {d.can_edit && changed && <div className="chips">
            <button className="btn sm ghost" disabled={busy}>{t('شوف مين هيتأثر')}</button>
            <button type="button" className="btn sm" disabled={busy || !preview} onClick={() => void save()}>{t('احفظ')}</button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void run(load)}>{t('رجّع المحفوظ')}</button></div>}
        </form>
        {msg && <p className={msg.ok ? 'note' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{t(msg.t)}</span></p>}
        <small className="muted">{t('المحلات الموقوفة أو المخفية أو اللي موقفة الحجز مؤقتًا، ومحلات السيستم، مش بتتحسب. الرفض رد.')}{' '}
          {d.since ? t('أيام الاستخدام متسجلة من {day}، واللي قبلها غير معروف.', { day: day(d.since) }) : t('لسه مفيش أيام استخدام مسجّلة.')}</small>
        <small className="muted">{t('قاعدة الزبون ثابتة: 3 غيابات في 30 يوم بتوقف الحجز 7 أيام. رفعها من «اعتراضات على الغياب» في «الحجوزات».')}</small>
      </section>
      {frozen.length > 0 && <section className="card grid gap-2" aria-label={t('محلات متجمدة')}>
        <b>{t('محلات متجمدة')} ({n(frozen.length)})</b>
        {frozen.map((h) => <article key={h.shop_id} className="admin-shop">
          <div className="between wrap">{shop(h)}<span className="pill busy">{t('متجمد من {day}', { day: day(h.at) })}</span></div>
          <span className="small">{why(h)}{h.times > 1 ? ` · ${t('{n} مرات في 30 يوم', { n: n(h.times) })}` : ''}</span>
          {h.appeal && <p className="note" style={{ overflowWrap: 'anywhere' }}><span><b>{t('كلام صاحب المحل:')}</b> {h.appeal}</span></p>}
          {d.can_exempt && <div className="chips">
            <button type="button" className="chip" disabled={busy} onClick={() => void lift(h, false)}>{t('رجّعه')}</button>
            <button type="button" className="chip" disabled={busy} onClick={() => void lift(h, true)}>{t('رجّعه واستثنيه')}</button></div>}
        </article>)}
      </section>}
      <section className="card grid gap-2" aria-label={t('محلات وصلت الحد')}>
        <b>{preview ? t('لو حفظت الأرقام دي: {n}', { n: n(items.length) }) : t('وصلوا الحد دلوقتي: {n}', { n: n(items.length) })}</b>
        {!items.length && <p className="muted small">{t('مفيش محلات وصلت الحد.')}</p>}
        {items.map((h) => <article key={h.shop_id + h.kind} className="admin-shop">
          <div className="between wrap">{shop(h)}{level(h)}</div><span className="small">{why(h)}</span>
          {d.can_exempt && !preview && <div className="chips"><button type="button" className="chip" disabled={busy} onClick={() => void exempt(h)}>{t('استثني المحل')}</button></div>}
        </article>)}
      </section>
      {d.exempt.length > 0 && <section className="card grid gap-2" aria-label={t('محلات مستثناة')}>
        <b>{t('محلات مستثناة')} ({n(d.exempt.length)})</b>
        {d.exempt.map((x) => <article key={x.shop_id} className="admin-shop"><div className="between wrap">{shop(x)}
          {d.can_exempt && <button type="button" className="chip" disabled={busy} onClick={() => void run(async () => { await call('admin_shop_rule_exempt', { p_shop: x.shop_id }); await load(); })}>{t('رجّعه للحساب')}</button>}</div>
          <span className="small muted">{x.reason} · {x.by ? `${x.by} · ` : ''}{day(x.at)}</span></article>)}
      </section>}
      <section className="card grid gap-2" aria-label={t('سجل المخالفات')}>
        <b>{t('سجل المخالفات')}</b>
        <small className="muted">{t('بيتسجل مرة كل يوم الصبح. ده آخر 50.')}</small>
        {!d.log.length && <p className="muted small">{t('لسه مفيش حاجة اتسجلت.')}</p>}
        {d.log.map((h) => <article key={h.id} className="admin-shop"><div className="between wrap">{shop(h)}{level(h)}</div>
          <span className="small">{why(h)}</span>
          <span className="small muted">{t('من {day}', { day: day(h.started_at) })} · {h.ended_at ? t('انتهت {day}', { day: day(h.ended_at) }) : t('لسه مستمرة')}</span></article>)}
      </section>
    </>
  );
}
