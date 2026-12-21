'use client';
import { useEffect, useState } from 'react';
import { call } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import { APPEARANCE_FLAG, readAppearance, type Appearance } from '@/lib/appearance-policy';
import { askConfirm } from './Dialogs';

export default function AdminAppearance() {
  const t = useT();
  const [pick, setPick] = useState<Appearance>({ theme: 'light', style: 'pro' });
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void call<{ key: string; enabled: boolean; message: string }[]>('admin_flags').then((flags) => {
      if (!live) return;
      const row = flags.find((f) => f.key === APPEARANCE_FLAG);
      const policy = readAppearance({ on: row?.enabled, message: row?.message });
      if (policy) setPick(policy);
      setActive(!!policy); setReady(true);
    }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);
  const save = async (enabled: boolean) => {
    if (busy || !ready || !await askConfirm(t(enabled ? 'تطبيق المظهر المختار على الجميع؟' : 'السماح لكل مستخدم باختيار مظهره؟'))) return;
    setBusy(true); setError('');
    try {
      await call('admin_set_flag', { p_key: APPEARANCE_FLAG, p_enabled: enabled,
        p_message: JSON.stringify(pick), p_note: 'Central app appearance' });
      setActive(enabled);
      window.dispatchEvent(new Event('ehlaqly:appearance-changed'));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section className="card grid gap-3">
    <h3 className="h3">{t('المظهر المركزي')}</h3>
    <p className="small muted">{t('التغيير يصل للأجهزة المتصلة خلال دقيقة، ولغير المتصلة عند الرجوع. اختيارات المستخدم الشخصية محفوظة.')}</p>
    <label>{t('الوضع')}<select className="input" value={pick.theme} disabled={busy || !ready}
      onChange={(e) => setPick({ ...pick, theme: e.target.value as Appearance['theme'] })}>
      <option value="light">{t('فاتح')}</option><option value="dark">{t('داكن')}</option><option value="system">{t('حسب الجهاز')}</option>
    </select></label>
    <label>{t('الشكل')}<select className="input" value={pick.style} disabled={busy || !ready}
      onChange={(e) => setPick({ ...pick, style: e.target.value as Appearance['style'] })}>
      {(['current', 'classic', 'simple', 'pro', 'glass'] as const).map((s, i) =>
        <option key={s} value={s}>{t(['الحالي', 'كلاسيكي', 'بسيط', 'احترافي', 'زجاجي'][i])}</option>)}
    </select></label>
    <p role="status">{t(active ? 'المظهر المركزي مفعّل' : 'المظهر حسب اختيار المستخدم')}</p>
    <div className="row flex-wrap">
      <button className="btn" disabled={busy || !ready} onClick={() => void save(true)}>{t('تطبيق على الجميع')}</button>
      <button className="btn ghost" disabled={busy || !ready || !active} onClick={() => void save(false)}>{t('إرجاع حرية الاختيار')}</button>
    </div>
    {error && <p className="err" role="alert">{error}</p>}
  </section>;
}
