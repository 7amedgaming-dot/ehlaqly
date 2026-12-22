'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { askConfirm } from '@/components/Dialogs';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Template = { id: string | null; name: string; title_ar: string; title_en: string; body_ar: string; body_en: string; url: string | null };
type Audience = 'customers' | 'barbers' | 'everyone';
type Scheduled = {
  id: string; audience: Audience; scheduled_at: string; cancelled_at: string | null; dispatched_at: string | null;
  processing: boolean; queued: number; title_ar: string; title_en: string;
  /** null: sent before delivery was recorded, or its rows were pruned after 90 days */
  delivery?: { reached: number; no_device: number; failed: number; waiting: number } | null;
};
type Notices = { templates: Template[]; schedule: Scheduled[] };

const EMPTY: Template = { id: null, name: '', title_ar: '', title_en: '', body_ar: '', body_en: '', url: null };
const AUDIENCE: Record<Audience, string> = { customers: 'الزبائن', barbers: 'أصحاب المحلات وفريقها', everyone: 'الزبائن والمحلات' };

export default function AdminNotices() {
  const t = useT();
  const [data, setData] = useState<Notices | null>(null);
  const [template, setTemplate] = useState(EMPTY);
  const [selected, setSelected] = useState('');
  const [audience, setAudience] = useState<Audience>('customers');
  const [at, setAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const attempt = useRef<{ payload: string; id: string } | null>(null);
  const load = useCallback(() => call<Notices>('admin_platform_notices').then(setData), []);

  useEffect(() => { void load().catch((e: Error) => setError(e.message)); }, [load]);

  async function update(action: () => Promise<void>, success: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); setMessage(success); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const chosen = data?.templates.find((x) => x.id === selected);
  const date = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  return <section className="card grid gap-3">
    <h2 className="h3">{t('الإشعارات المجدولة')}</h2>
    {error && <p className="err" role="alert">{t(error)}</p>}
    {message && <p className="note ok" role="status">{message}</p>}
    {!data && !error && <Loading />}
    {data && <>
      <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        const when = new Date(at);
        if (!chosen || !Number.isFinite(+when) || +when <= Date.now()) {
          setError('اختار قالب وميعاد في المستقبل.');
          return;
        }
        void (async () => {
          if (!await askConfirm(t('جدول الإشعار للمجموعة المحددة؟'), { ok: t('جدول الإشعار') })) return;
          const iso = when.toISOString();
          const payload = JSON.stringify([selected, audience, iso]);
          if (attempt.current?.payload !== payload) attempt.current = { payload, id: crypto.randomUUID() };
          const key = attempt.current.id;
          await update(async () => {
            await call('admin_notice_schedule', { p_id: key, p_template: selected, p_audience: audience, p_at: iso });
            attempt.current = null;
            setAt('');
          }, t('الإشعار اتجدول.'));
        })();
      }}>
        <h3 className="h3">{t('جدولة إشعار')}</h3>
        <label className="field">{t('قالب الإشعار')}
          <select className="input" required value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">{t('اختار قالب')}</option>
            {data.templates.map((x) => <option key={x.id} value={x.id ?? ''}>{x.name}</option>)}
          </select>
        </label>
        <div className="two-inputs">
          <label className="field">{t('مجموعة المستلمين')}
            <select className="input" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
              {Object.entries(AUDIENCE).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </select>
          </label>
          <label className="field">{t('ميعاد الإرسال بتوقيت الجهاز')}
            <input className="input" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} />
          </label>
        </div>
        {chosen && <div className="two-inputs">
          <div className="grid gap-1" dir="rtl" lang="ar"><b>{chosen.title_ar}</b><span>{chosen.body_ar}</span></div>
          <div className="grid gap-1" dir="ltr" lang="en"><b>{chosen.title_en}</b><span>{chosen.body_en}</span></div>
        </div>}
        {chosen?.url && <span className="small muted" dir="ltr">{chosen.url}</span>}
        <button type="submit" className="btn sm" disabled={busy || !chosen}>{t('جدول الإشعار')}</button>
      </form>
      <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        void update(async () => {
          const id = await call<string>('admin_notice_template_save', {
            p_id: template.id, p_name: template.name, p_title_ar: template.title_ar, p_title_en: template.title_en,
            p_body_ar: template.body_ar, p_body_en: template.body_en, p_url: template.url ?? '',
          });
          setSelected(id);
          setTemplate(EMPTY);
        }, t('القالب اتحفظ.'));
      }}>
        <h3 className="h3">{t('قوالب الإشعارات')}</h3>
        <label className="field">{t('تعديل قالب موجود')}
          <select className="input" value={template.id ?? ''} onChange={(e) => setTemplate(data.templates.find((x) => x.id === e.target.value) ?? EMPTY)}>
            <option value="">{t('قالب جديد')}</option>
            {data.templates.map((x) => <option key={x.id} value={x.id ?? ''}>{x.name}</option>)}
          </select>
        </label>
        <label className="field">{t('اسم القالب')}
          <input className="input" required minLength={2} maxLength={80} value={template.name} onChange={(e) => setTemplate({ ...template, name: e.target.value })} />
        </label>
        <div className="two-inputs">
          {(['ar', 'en'] as const).map((lang) => {
            const title = `title_${lang}` as const;
            const body = `body_${lang}` as const;
            return <div key={lang} className="grid gap-2">
              <label className="field">{t(lang === 'ar' ? 'العنوان بالعربي' : 'العنوان بالإنجليزي')}
                <input className="input" dir={lang === 'ar' ? 'rtl' : 'ltr'} required minLength={2} maxLength={90}
                  value={template[title]} onChange={(e) => setTemplate({ ...template, [title]: e.target.value })} />
              </label>
              <label className="field">{t(lang === 'ar' ? 'النص بالعربي' : 'النص بالإنجليزي')}
                <textarea className="input" dir={lang === 'ar' ? 'rtl' : 'ltr'} required minLength={2} maxLength={320}
                  value={template[body]} onChange={(e) => setTemplate({ ...template, [body]: e.target.value })} />
              </label>
            </div>;
          })}
        </div>
        <label className="field">{t('رابط يفتح لما يدوس على الإشعار (اختياري)')}
          <input className="input" dir="ltr" type="text" inputMode="url" maxLength={201} pattern="/[A-Za-z0-9/_?=&.%\-]*" placeholder="/play"
            value={template.url ?? ''} onChange={(e) => setTemplate({ ...template, url: e.target.value })} />
        </label>
        <button type="submit" className="btn sm ghost" disabled={busy}>{t('احفظ القالب')}</button>
      </form>
      {data.schedule.length > 0 && <ul className="grid gap-2">
        {data.schedule.map((x) => <li key={x.id} className="grid gap-1">
          <b>{uiLocale().startsWith('ar') ? x.title_ar : x.title_en}</b>
          <span className="small muted">{t(AUDIENCE[x.audience])} · {date(x.scheduled_at)} · {
            t(x.cancelled_at ? 'اتلغى' : x.dispatched_at ? 'اتضاف لطابور الإرسال' : x.processing ? 'جاري التجهيز' : 'متجدول')
          }{x.queued > 0 && ` · ${x.queued.toLocaleString(uiLocale())}`}</span>
          {x.delivery && <span className="small">{t('وصل لجهاز: {reached} · من غير جهاز مسجّل: {none} · فشل: {failed} · مستني: {waiting}', {
            reached: x.delivery.reached.toLocaleString(uiLocale()), none: x.delivery.no_device.toLocaleString(uiLocale()),
            failed: x.delivery.failed.toLocaleString(uiLocale()), waiting: x.delivery.waiting.toLocaleString(uiLocale()),
          })}</span>}
          {!x.cancelled_at && !x.dispatched_at && +new Date(x.scheduled_at) > Date.now() &&
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void (async () => {
              if (!await askConfirm(t('تلغي جدولة الإشعار ده؟ مش هيتبعت.'), { title: t('الغي الجدولة'), ok: t('الغي الجدولة'), cancel: t('إلغاء') })) return;
              await update(async () => { await call('admin_notice_cancel', { p_id: x.id }); }, t('الإشعار اتلغى.'));
            })()}>{t('الغي الجدولة')}</button>}
        </li>)}
      </ul>}
    </>}
  </section>;
}
