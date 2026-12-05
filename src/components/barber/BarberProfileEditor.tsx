'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { BarberAvatar } from '@/components/Favorites';
import { DAY_NAME, WEEK } from '@/components/barber/HoursEditor';
import { shrink } from '@/components/barber/ShopEditor';
import { call, sb } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';

type Prof = {
  chair_id: string; barber: string; bio: string; photo_url: string | null; skills: string[]; experience_years: number | null;
  days_off: number[]; active: boolean; service_keys: string[]; shop_services: { key: string; name: string }[];
  can_shop_wide: boolean; custom: Custom[];
};
type Custom = { key: string; name: string; price: number; duration_min: number; only_me: boolean; mine: boolean; editable: boolean };

/**
 * After adding or removing an extra service only that list comes from the server; whatever the
 * barber typed in the rest of the profile and hasn't saved yet stays (T-A3).
 */
export function mergeCustom<T extends { chair_id: string; custom: unknown[] }>(local: T | null, server: T): T {
  return local && local.chair_id === server.chair_id ? { ...local, custom: server.custom } : server;
}

/**
 * R13.5 price per worker (owner only): this barber's own price for a service; empty = the shop's price.
 * Saved on leaving the box. The server uses it when a customer, the desk or the POS picks this barber.
 */
function WorkerPrices({ shopId, p }: { shopId: string; p: Prof }) {
  const t = useT();
  const [prices, setPrices] = useState<Record<string, number> | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    setPrices(null);
    void call<{ chair_id: string; key: string; price: number }[]>('shop_worker_prices', { p_shop: shopId })
      .then((l) => setPrices(Object.fromEntries((Array.isArray(l) ? l : []).filter((w) => w.chair_id === p.chair_id).map((w) => [w.key, w.price]))))
      .catch((e) => { setPrices({}); setMsg({ ok: false, t: (e as Error).message }); });
  }, [shopId, p.chair_id]);
  const services = [...p.shop_services, ...p.custom.filter((c) => !c.only_me || c.mine)];
  const saveOne = async (key: string, raw: string) => {
    const v = raw === '' ? 0 : Number(raw);
    if ((prices?.[key] ?? 0) === v) return;
    setMsg(null);
    try {
      await call('shop_worker_price_set', { p_chair: p.chair_id, p_key: key, p_price: v || null });
      setPrices((cur) => { const n = { ...(cur ?? {}) }; if (v) n[key] = v; else delete n[key]; return n; });
      setMsg({ ok: true, t: t('اتحفظ.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  if (!prices || !services.length) return null;
  return (
    <div className="field"><span>{t('أسعار خاصة بالحلاق ده')}</span>
      <span className="muted small">{t('سيبها فاضية عشان ياخد سعر المحل. السعر الخاص بيتحسب لما الزبون أو الكاشير يختار الحلاق ده.')}</span>
      {services.map((sv) => (
        <label key={sv.key} className="between small">{t(sv.name)}
          <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} placeholder={t('سعر المحل')} aria-label={t('سعر {name} مع الحلاق ده', { name: sv.name })}
            defaultValue={prices[sv.key] ?? ''} key={`${p.chair_id}:${sv.key}:${prices[sv.key] ?? ''}`}
            onChange={(e) => { e.target.value = onlyDigits(e.target.value, 6); }} onBlur={(e) => void saveOne(sv.key, e.target.value)} />
        </label>
      ))}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </div>
  );
}

/** «خدمات زيادة»: things this barber (or the whole shop) does that are not in the fixed list, with price and time. */
function CustomServices({ p, reload }: { p: Prof; reload: () => void }) {
  const t = useT();
  const [f, setF] = useState({ name: '', price: '', min: '20', wide: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setErr(null); setBusy(true);
    try {
      await call('custom_service_add', { p_chair: p.chair_id, p_name: f.name, p_price: Number(f.price) || 0, p_duration: Number(f.min) || 0, p_only_me: !(p.can_shop_wide && f.wide) });
      setF({ name: '', price: '', min: '20', wide: false });
      reload();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const remove = async (k: string) => {
    setErr(null);
    try { await call('custom_service_delete', { p_key: k }); reload(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="field" id="extra-services">
      <span>{t('خدمات زيادة')} <span className="muted small">{t('(حاجة بتعملها ومش في القايمة)')}</span></span>
      {p.custom.map((c) => (
        <div key={c.key} className="between small">
          <span><b>{t(c.name)}</b> <span className="muted num">· {c.price.toLocaleString(uiLocale())} {t('جنيه ·')} {c.duration_min.toLocaleString(uiLocale())} {t('دقيقة ·')} {c.only_me ? t('معاك إنت بس') : t('كل الحلاقين')}</span></span>
          {c.editable && <button type="button" className="link-btn small" onClick={() => remove(c.key)} aria-label={t('شيل {name}', { name: c.name })}>{t('شيل')}</button>}
        </div>
      ))}
      <div className="grid gap-1.5">
        <input className="input" maxLength={40} placeholder={t('اسم الخدمة (مثلًا: تحديد بالموس، حمام كريم)')} aria-label={t('اسم الخدمة (مثلًا: تحديد بالموس، حمام كريم)')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: 1 }}><span className="small muted">{t('السعر (ج)')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" value={f.price} onFocus={(e) => e.target.select()}
              onChange={(e) => setF({ ...f, price: onlyDigits(e.target.value, 5) })} /></label>
          <label className="field" style={{ flex: 1 }}><span className="small muted">{t('المدة (دقيقة)')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" value={f.min} onFocus={(e) => e.target.select()}
              onChange={(e) => setF({ ...f, min: onlyDigits(e.target.value, 3) })} /></label>
          <button type="button" className="btn sm ghost" disabled={busy || f.name.trim().length < 2 || !f.price} onClick={add}><Icon name="plus" size={16} />{t('ضيف')}</button>
        </div>
        {p.can_shop_wide && <label className="opt-row small"><input type="checkbox" checked={f.wide} onChange={(e) => setF({ ...f, wide: e.target.checked })} />{t('كل الحلاقين في المحل بيعملوها')}</label>}
        <span className="muted small">{t('الزبون بيشوفها مع خدمات المحل بسعرها. لو معاك إنت بس، الحجز بيتعمل معاك.')}</span>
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
  const t = useT();
  const [chairs, setChairs] = useState<{ chair_id: string; barber: string }[]>([]);
  const [chair, setChair] = useState<string | null>(null);
  const [p, setP] = useState<Prof | null>(null);
  const [skill, setSkill] = useState('');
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
    setMsg(null);
    void call<Prof>('barber_profile_get', { p_chair: chair }).then(setP).catch((e) => setMsg({ ok: false, t: (e as Error).message }));
  }, [chair]);
  // extra services changed: refresh only that list, keep unsaved edits
  const reloadCustom = () => {
    if (!chair) return;
    void call<Prof>('barber_profile_get', { p_chair: chair }).then((r) => setP((cur) => mergeCustom(cur, r))).catch((e) => setMsg({ ok: false, t: (e as Error).message }));
  };

  if (!owner && chair === null) return <section className="card muted">{t('حسابك مش مربوط بكرسي في المحل لسه. اطلب من صاحب المحل يربطه.')}</section>;
  if (!p) return msg ? <p className="err">{msg.t}</p> : <div className="empty" aria-busy="true">{t('بنفتح الملف...')}</div>;

  const set = (x: Partial<Prof>) => setP({ ...p, ...x });
  const addSkill = () => {
    const v = skill.trim().slice(0, 30);
    if (!v) return;
    if (p.skills.includes(v)) { setMsg({ ok: false, t: t('«{v}» موجودة بالفعل.', { v }) }); return; }
    if (p.skills.length >= 10) { setMsg({ ok: false, t: t('وصلت لـ ١٠ حاجات. شيل واحدة الأول.') }); return; }
    set({ skills: [...p.skills, v] }); setSkill(''); setMsg(null);
  };
  const save = async (next: Prof = p) => {
    setBusy(true); setMsg(null);
    try {
      const r = await call<Prof>('barber_profile_update', { p_chair: next.chair_id, p: {
        bio: next.bio, photo_url: next.photo_url, skills: next.skills, experience_years: next.experience_years,
        services: next.service_keys, days_off: next.days_off, active: next.active } });
      setP(r); setMsg({ ok: true, t: t('اتحفظ. الزباين هيشوفوه في صفحة المحل.') });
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
      <h2 className="desk-h"><Icon name="user" size={22} />{owner && chairs.length > 1 ? t('ملفات الحلاقين') : t('ملفي')}</h2>
      {owner && chairs.length > 1 && (
        <select className="input" value={chair ?? ''} onChange={(e) => setChair(e.target.value)} aria-label={t('الحلاق')}>
          {chairs.map((c) => <option key={c.chair_id} value={c.chair_id}>{c.barber}</option>)}
        </select>
      )}
      <div className="row">
        <BarberAvatar b={p} size={72} />
        <label className="btn sm ghost"><Icon name="camera" size={16} />{p.photo_url ? t('غيّر الصورة') : t('ضيف صورة')}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => upload(e.target.files?.[0])} /></label>
        {p.photo_url && <button type="button" className="link-btn small" disabled={busy} onClick={() => save({ ...p, photo_url: null })}>{t('شيل الصورة')}</button>}
      </div>

      <div className="field"><label htmlFor="bp-bio">{t('نبذة عنك')}</label>
        <textarea id="bp-bio" className="input" rows={3} maxLength={300} placeholder={t('مثلًا: متخصص في الفيد والدقن، بشتغل بهدوء وبدقة.')}
          value={p.bio} onChange={(e) => set({ bio: e.target.value })} /></div>

      <div className="field"><label htmlFor="bp-exp">{t('سنين الخبرة')}</label>
        <input id="bp-exp" className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={p.experience_years ?? ''} onFocus={(e) => e.target.select()}
          onChange={(e) => { const v = onlyDigits(e.target.value, 2); set({ experience_years: v ? Number(v) : null }); }} /></div>

      <div className="field"><label htmlFor="bp-skill">{t('بتتميّز في إيه؟')} <span className="muted small">{t('(لحد ١٠)')}</span></label>
        <div className="row flex-wrap">{p.skills.map((s) => (
          <button type="button" key={s} className="pill app" onClick={() => set({ skills: p.skills.filter((x) => x !== s) })} aria-label={t('شيل {s}', { s })}>{s} ✕</button>
        ))}</div>
        <div className="row"><input id="bp-skill" className="input" maxLength={30} placeholder={t('فيد، دقن، قصات أطفال...')} value={skill}
          onChange={(e) => setSkill(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} />
          <button type="button" className="btn sm ghost" onClick={addSkill}><Icon name="plus" size={16} />{t('ضيف')}</button></div>
      </div>

      <div className="field"><span>{t('الخدمات اللي بتعملها')}</span>
        <div className="row flex-wrap">
          <label className={`pill${p.service_keys.length === 0 ? ' app' : ''}`}><input type="checkbox" className="sr-only" checked={p.service_keys.length === 0}
            onChange={() => set({ service_keys: [] })} aria-label={t('كل خدمات المحل')} />{p.service_keys.length === 0 ? '✓ ' : ''}{t('كل الخدمات')}</label>
          {p.shop_services.map((s) => {
          const on = p.service_keys.includes(s.key);
          return <label key={s.key} className={`pill${on ? ' app' : ''}`}><input type="checkbox" className="sr-only" checked={on} aria-label={t(s.name)}
            onChange={() => set({ service_keys: on ? p.service_keys.filter((k) => k !== s.key) : [...p.service_keys, s.key] })} />{on ? '✓ ' : ''}{t(s.name)}</label>;
        })}</div>
      </div>

      <CustomServices p={p} reload={reloadCustom} />
      {p.can_shop_wide && <WorkerPrices shopId={shopId} p={p} />}

      <div className="field"><span>{t('أيام الإجازة')}</span>
        <div className="row flex-wrap">{WEEK.map((d) => {
          const on = p.days_off.includes(d);
          return <label key={d} className={`pill${on ? ' off' : ''}`}><input type="checkbox" className="sr-only" checked={on} aria-label={t('إجازة {v0}', { v0: DAY_NAME[d] })}
            onChange={() => set({ days_off: on ? p.days_off.filter((x) => x !== d) : [...p.days_off, d] })} />{t(DAY_NAME[d])}</label>;
        })}</div>
        <span className="muted small">{t('في أيام الإجازة الزبون مش هيقدر يحجز معاك بالاسم.')}</span>
      </div>

      <label className="opt-row"><input type="checkbox" checked={p.active} onChange={(e) => set({ active: e.target.checked })} />
        <span>{owner ? t('يظهر للزباين ويتحجز بالاسم') : t('اظهر للزباين واتحجز بالاسم')}</span></label>

      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
      <button className="btn" disabled={busy} onClick={() => save()}><Icon name="check" size={18} />{busy ? t('بنحفظ...') : t('احفظ')}</button>
      <a className="link-btn small" href={`/b/${p.chair_id}?preview=1`} target="_blank" rel="noreferrer">{t('شوف الصفحة زي الزبون')}</a>
    </section>
  );
}
