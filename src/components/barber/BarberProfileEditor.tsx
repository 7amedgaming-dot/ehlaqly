'use client';
import { useT } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import { usePrefs } from '@/components/PrefsProvider';
import { onlyDigits } from '@/lib/format';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { BarberAvatar } from '@/components/Favorites';
import { DAY_NAME, WEEK } from '@/components/barber/HoursEditor';
import { shrink } from '@/components/barber/ShopEditor';
import { call, sb } from '@/lib/sb';

type Prof = {
  chair_id: string; barber: string; bio: string; photo_url: string | null; skills: string[]; experience_years: number | null;
  days_off: number[]; active: boolean; service_keys: string[]; shop_services: { key: string; name: string }[];
  can_shop_wide: boolean; custom: Custom[];
};
export function mergeProfileServices<T extends { chair_id: string; custom: unknown }>(draft: T | null, latest: T): T | null {
  return draft?.chair_id === latest.chair_id ? { ...draft, custom: latest.custom } : draft;
}
type Custom = { key: string; name: string; price: number; duration_min: number; only_me: boolean; mine: boolean; editable: boolean };

/** «خدمات زيادة»: things this barber (or the whole shop) does that are not in the fixed list, with price and time. */
function CustomServices({ p, reload }: { p: Prof; reload: () => Promise<void> }) {
  const translate = useT();
  const { prefs: { lang }, t } = usePrefs();
  const [f, setF] = useState({ name: '', price: '', min: '20', wide: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setErr(null); setBusy(true);
    try {
      await call('custom_service_add', { p_chair: p.chair_id, p_name: f.name, p_price: Number(f.price) || 0, p_duration: Number(f.min) || 0, p_only_me: !(p.can_shop_wide && f.wide) });
      setF({ name: '', price: '', min: '20', wide: false });
      await reload();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const remove = async (k: string) => {
    setErr(null);
    try { await call('custom_service_delete', { p_key: k }); await reload(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="field">
      <span>{translate('خدمات زيادة')}{' '}<span className="muted small">{translate('(حاجة بتعملها ومش في القايمة)')}</span></span>
      {p.custom.map((c) => (
        <div key={c.key} className="between small">
          <span><b>{c.name}</b> <span className="muted num">· {t('{price} جنيه · {minutes} دقيقة', { price: fmtNum(c.price, lang), minutes: fmtNum(c.duration_min, lang) })} · {c.only_me ? 'معاك إنت بس' : 'كل الحلاقين'}</span></span>
          {c.editable && <button type="button" className="link-btn small" onClick={() => remove(c.key)} aria-label={`شيل ${c.name}`}>{translate('شيل')}</button>}
        </div>
      ))}
      <div className="grid gap-1.5">
        <input className="input" maxLength={40} placeholder={translate('اسم الخدمة (مثلًا: تحديد بالموس، حمام كريم)')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div className="row">
          <label className="field flex-1"><span>{t('السعر (ج)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.price} onFocus={(e) => e.target.select()}
            onChange={(e) => setF({ ...f, price: onlyDigits(e.target.value).slice(0, 5) })} /></label>
          <label className="field flex-1"><span>{t('المدة (دقيقة)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.min} onFocus={(e) => e.target.select()}
            onChange={(e) => setF({ ...f, min: onlyDigits(e.target.value).slice(0, 3) })} /></label>
          <button type="button" className="btn sm ghost" disabled={busy || f.name.trim().length < 2 || !f.price} onClick={add}><Icon name="plus" size={16} />{translate('ضيف')}</button>
        </div>
        {p.can_shop_wide && <label className="opt-row small"><input type="checkbox" checked={f.wide} aria-label={t('كل الحلاقين في المحل بيعملوها')} onChange={(e) => setF({ ...f, wide: e.target.checked })} />{translate('كل الحلاقين في المحل بيعملوها')}</label>}
        <span className="muted small">{translate('الزبون بيشوفها مع خدمات المحل بسعرها. لو معاك إنت بس، الحجز بيتعمل معاك.')}</span>
        {err && <p className="err">{err}</p>}
      </div>
    </div>
  );
}

/**
 * «ملفي»: the barber's own public page (photo, about, skills, services, days off).
 * The owner can open any barber in the shop. Prices are the shop's and are not edited here.
 */
export default function BarberProfileEditor({ shopId, owner }: { shopId: string; owner: boolean }) {
  const translate = useT();
  const { prefs: { lang }, t } = usePrefs();
  const [chairs, setChairs] = useState<{ chair_id: string; barber: string }[]>([]);
  const [chair, setChair] = useState<string | null>(null);
  const [p, setP] = useState<Prof | null>(null);
  const [skill, setSkill] = useState('');
  const [skillError, setSkillError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  useEffect(() => {
    if (owner) {
      void call<{ members: { chair_id: string; barber: string }[] }>('shop_team', { p_shop: shopId }).then((t) => {
        setChairs(t.members); setChair((c) => c ?? t.members[0]?.chair_id ?? null);
      }).catch(() => {});
    } else {
      void call<{ chair_id: string | null }>('staff_me', { p_shop: shopId }).then((m) => setChair(m.chair_id)).catch(() => {});
    }
  }, [shopId, owner]);

  useEffect(() => {
    if (!chair) return;
    let current = true;
    setMsg(null);
    void call<Prof>('barber_profile_get', { p_chair: chair })
      .then((next) => { if (current) setP(next); })
      .catch((e) => { if (current) setMsg({ ok: false, t: (e as Error).message }); });
    return () => { current = false; };
  }, [chair]);

  const reloadServices = async (chairId: string) => {
    const next = await call<Prof>('barber_profile_get', { p_chair: chairId });
    setP((prev) => mergeProfileServices(prev, next));
  };

  if (!owner && chair === null) return <section className="card muted">{translate('حسابك مش مربوط بكرسي في المحل لسه. اطلب من صاحب المحل يربطه.')}</section>;
  if (!p || p.chair_id !== chair) return msg ? <p className="err">{msg.t}</p> : <div className="empty" aria-busy="true">{translate('بنفتح الملف...')}</div>;

  const set = (x: Partial<Prof>) => setP({ ...p, ...x });
  const addSkill = () => {
    const v = skill.trim().slice(0, 30);
    if (!v) return;
    if (p.skills.includes(v)) { setSkillError(t('المهارة دي موجودة.')); return; }
    if (p.skills.length >= 10) { setSkillError(t('ممكن تضيف لحد {max} مهارات.', { max: fmtNum(10, lang) })); return; }
    setSkillError(null);
    set({ skills: [...p.skills, v] });
    setSkill('');
  };
  const save = async (next: Prof = p) => {
    setBusy(true); setMsg(null);
    try {
      const r = await call<Prof>('barber_profile_update', { p_chair: next.chair_id, p: {
        bio: next.bio, photo_url: next.photo_url, skills: next.skills, experience_years: next.experience_years,
        services: next.service_keys, days_off: next.days_off, active: next.active } });
      setP(r); setMsg({ ok: true, t: 'اتحفظ. الزباين هيشوفوه في صفحة المحل.' });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const token = (await sb().auth.getSession()).data.session?.access_token;
      const body = new FormData();
      body.append('shop', shopId); body.append('chair', p.chair_id);
      body.append('file', await shrink(file, 640), 'barber.jpg');
      const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
      await save({ ...p, photo_url: j.url });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); setBusy(false); }
  };

  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="user" size={22} />{t(owner && chairs.length > 1 ? 'ملفات الحلاقين' : 'ملفي')}</h2>
      {owner && chairs.length > 1 && (
        <select className="input" value={chair ?? ''} onChange={(e) => setChair(e.target.value)} aria-label={translate('الحلاق')}>
          {chairs.map((c) => <option key={c.chair_id} value={c.chair_id}>{c.barber}</option>)}
        </select>
      )}
      <div className="row">
        <BarberAvatar b={p} size={72} />
        <label className="btn sm ghost"><Icon name="camera" size={16} />{p.photo_url ? 'غيّر الصورة' : 'ضيف صورة'}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => upload(e.target.files?.[0])} /></label>
        {p.photo_url && <button type="button" className="link-btn small" disabled={busy} onClick={() => save({ ...p, photo_url: null })}>{translate('شيل الصورة')}</button>}
      </div>

      <div className="field"><label htmlFor="bp-bio">{translate('نبذة عنك')}</label>
        <textarea id="bp-bio" className="input" rows={3} maxLength={300} placeholder={translate('مثلًا: متخصص في الفيد والدقن، بشتغل بهدوء وبدقة.')}
          value={p.bio} onChange={(e) => set({ bio: e.target.value })} /></div>

      <div className="field"><label htmlFor="bp-exp">{translate('سنين الخبرة')}</label>
        <input id="bp-exp" className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={p.experience_years ?? ''}
          onChange={(e) => { const v = onlyDigits(e.target.value).slice(0, 2); set({ experience_years: v ? Number(v) : null }); }} /></div>

      <div className="field"><label htmlFor="bp-skill">{translate('بتتميّز في إيه؟')}{' '}<span className="muted small">{t('(لحد {max})', { max: fmtNum(10, lang) })}</span></label>
        <div className="row flex-wrap">{p.skills.map((s) => (
          <button type="button" key={s} className="pill app" onClick={() => set({ skills: p.skills.filter((x) => x !== s) })} aria-label={`شيل ${s}`}>{s} ✕</button>
        ))}</div>
        <div className="row"><input id="bp-skill" className="input" maxLength={30} placeholder={translate('فيد، دقن، قصات أطفال...')} value={skill}
          onChange={(e) => { setSkill(e.target.value); setSkillError(null); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} />
          <button type="button" className="btn sm ghost" onClick={addSkill}><Icon name="plus" size={16} />{translate('ضيف')}</button></div>
        {skillError && <p className="err" role="status">{skillError}</p>}
      </div>

      <div className="field"><span>{translate('الخدمات اللي بتعملها')}</span>
        <label className="opt-row small">
          <input type="checkbox" checked={p.service_keys.length === 0} aria-label={t('كل الخدمات')}
            onChange={(e) => set({ service_keys: e.target.checked ? [] : p.shop_services.map((s) => s.key) })} disabled={!p.shop_services.length} />
          {t('كل الخدمات')}
        </label>
        <div className="row flex-wrap">{p.shop_services.map((s) => {
          const on = p.service_keys.includes(s.key);
          return <label key={s.key} className={`pill${on ? ' app' : ''}`}><input type="checkbox" className="sr-only" aria-label={s.name} checked={on}
            onChange={() => set({ service_keys: on ? p.service_keys.filter((k) => k !== s.key) : [...p.service_keys, s.key] })} />{on ? '✓ ' : ''}{s.name}</label>;
        })}</div>
      </div>

      <CustomServices p={p} key={p.chair_id} reload={() => reloadServices(p.chair_id)} />

      <div className="field"><span>{translate('أيام الإجازة')}</span>
        <div className="row flex-wrap">{WEEK.map((d) => {
          const on = p.days_off.includes(d);
          return <label key={d} className={`pill${on ? ' off' : ''}`}><input type="checkbox" className="sr-only" aria-label={t(DAY_NAME[d])} checked={on}
            onChange={() => set({ days_off: on ? p.days_off.filter((x) => x !== d) : [...p.days_off, d] })} />{t(DAY_NAME[d])}</label>;
        })}</div>
        <span className="muted small">{translate('في أيام الإجازة الزبون مش هيقدر يحجز معاك بالاسم.')}</span>
      </div>

      <label className="opt-row"><input type="checkbox" checked={p.active} aria-label={t('اظهر للزباين واتحجز بالاسم')} onChange={(e) => set({ active: e.target.checked })} />
        <span>{owner ? 'يظهر للزباين ويتحجز بالاسم' : 'اظهر للزباين واتحجز بالاسم'}</span></label>

      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
      <button className="btn" disabled={busy} onClick={() => save()}><Icon name="check" size={18} />{busy ? 'بنحفظ...' : translate('احفظ')}</button>
      <a className="link-btn small" href={`/barber/preview/profile/${p.chair_id}`} target="_blank" rel="noreferrer">{translate('شوف الصفحة زي الزبون')}</a>
    </section>
  );
}
