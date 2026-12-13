'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { resetSupport } from '@/lib/support-live';

type Msg = { ok: boolean; t: string } | null;

/** «رقم ودعم احلقلي»: the WhatsApp and e-mail every «كلمنا» button uses (master plan R24.3). */
export function AdminSupport() {
  const t = useT();
  const [w, setW] = useState('');
  const [e, setE] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call<{ whatsapp?: string; email?: string }>('support_contacts').then((s) => { setW(s?.whatsapp ?? ''); setE(s?.email ?? ''); })
      .catch((x) => setMsg({ ok: false, t: (x as Error).message }));
  }, []);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const s = await call<{ whatsapp?: string; email?: string }>('admin_set_support', { p_whatsapp: w, p_email: e });
      setW(s?.whatsapp ?? ''); setE(s?.email ?? ''); resetSupport();
      setMsg({ ok: true, t: t('اتحفظت وسايل التواصل.') });
    } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="chat" size={22} />{t('وسايل التواصل مع الدعم')}</h2>
      <span className="muted small">{t('بتظهر في «محتاج مساعدة؟» وفي آخر صفحات الموقع. سيب الخانة فاضية عشان تخفيها.')}</span>
      <label className="grid gap-1 small">{t('واتساب (بكود الدولة)')}
        <input className="input num" dir="ltr" inputMode="tel" placeholder="201012345678" maxLength={20} value={w} onChange={(x) => setW(x.target.value)} /></label>
      <label className="grid gap-1 small">{t('الإيميل')}
        <input className="input" dir="ltr" type="email" placeholder="support@example.com" maxLength={120} value={e} onChange={(x) => setE(x.target.value)} /></label>
      <button className="btn" disabled={busy} onClick={save}>{t('احفظ')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}

type Video = { title: string; url: string };
const NL = String.fromCharCode(10);

/** «فيديوهات الشرح» in «محتاج مساعدة؟» (master plan R8.9): one per line, «العنوان | اللينك». */
export function AdminHelpVideos() {
  const t = useT();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const show = (v: Video[]) => setText(v.map((x) => `${x.title} | ${x.url}`).join(NL));
  useEffect(() => { call<Video[]>('help_videos').then(show).catch((x) => setMsg({ ok: false, t: (x as Error).message })); }, []);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const list = text.split(NL).map((l) => l.trim()).filter(Boolean).map((l) => {
        const at = l.lastIndexOf('|');
        return at < 0 ? { title: '', url: l } : { title: l.slice(0, at).trim(), url: l.slice(at + 1).trim() };
      });
      show(await call<Video[]>('admin_set_help_videos', { p_videos: list }));
      setMsg({ ok: true, t: t('اتحفظت الفيديوهات.') });
    } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="monitor" size={22} />{t('فيديوهات الشرح')}</h2>
      <span className="muted small">{t('كل سطر فيديو: العنوان | اللينك. لينكات يوتيوب أو فيسبوك أو تيك توك أو جوجل درايف. بتظهر في «محتاج مساعدة؟».')}</span>
      <textarea className="input" rows={5} dir="auto" value={text} onChange={(x) => setText(x.target.value)} aria-label={t('فيديوهات الشرح')} />
      <button className="btn" disabled={busy} onClick={save}>{t('احفظ')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}
