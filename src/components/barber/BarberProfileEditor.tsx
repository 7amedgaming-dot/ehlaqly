'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { BarberAvatar } from '@/components/Favorites';
import { DAY_NAME, WEEK } from '@/components/barber/HoursEditor';
import { shrink } from '@/components/barber/ShopEditor';
import { call, sb } from '@/lib/sb';

type Prof = {
  chair_id: string; barber: string; bio: string; photo_url: string | null; skills: string[]; experience_years: number | null;
  days_off: number[]; active: boolean; service_keys: string[]; shop_services: { key: string; name: string }[];
};

/**
 * «ملفي»: the barber's own public page (photo, about, skills, services, days off).
 * The owner can open any barber in the shop. Prices are the shop's and are not edited here.
 */
export default function BarberProfileEditor({ shopId, owner }: { shopId: string; owner: boolean }) {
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
    setP(null); setMsg(null);
    void call<Prof>('barber_profile_get', { p_chair: chair }).then(setP).catch((e) => setMsg({ ok: false, t: (e as Error).message }));
  }, [chair]);

  if (!owner && chair === null) return <section className="card muted">حسابك مش مربوط بكرسي في المحل لسه. اطلب من صاحب المحل يربطه.</section>;
  if (!p) return msg ? <p className="err">{msg.t}</p> : <div className="empty" aria-busy="true">بنفتح الملف...</div>;

  const set = (x: Partial<Prof>) => setP({ ...p, ...x });
  const addSkill = () => {
    const v = skill.trim().slice(0, 30);
    if (v && !p.skills.includes(v) && p.skills.length < 10) set({ skills: [...p.skills, v] });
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
      <h2 className="desk-h"><Icon name="user" size={22} />{owner ? 'ملفات الحلاقين' : 'ملفي'}</h2>
      {owner && chairs.length > 1 && (
        <select className="input" value={chair ?? ''} onChange={(e) => setChair(e.target.value)} aria-label="الحلاق">
          {chairs.map((c) => <option key={c.chair_id} value={c.chair_id}>{c.barber}</option>)}
        </select>
      )}
      <div className="row">
        <BarberAvatar b={p} size={72} />
        <label className="btn sm ghost"><Icon name="camera" size={16} />{p.photo_url ? 'غيّر الصورة' : 'ضيف صورة'}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => upload(e.target.files?.[0])} /></label>
        {p.photo_url && <button type="button" className="link-btn small" disabled={busy} onClick={() => save({ ...p, photo_url: null })}>شيل الصورة</button>}
      </div>

      <div className="field"><label htmlFor="bp-bio">نبذة عنك</label>
        <textarea id="bp-bio" className="input" rows={3} maxLength={300} placeholder="مثلًا: متخصص في الفيد والدقن، بشتغل بهدوء وبدقة."
          value={p.bio} onChange={(e) => set({ bio: e.target.value })} /></div>

      <div className="field"><label htmlFor="bp-exp">سنين الخبرة</label>
        <input id="bp-exp" className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={p.experience_years ?? ''}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); set({ experience_years: v ? Number(v) : null }); }} /></div>

      <div className="field"><label htmlFor="bp-skill">بتتميّز في إيه؟ <span className="muted small">(لحد 10)</span></label>
        <div className="row flex-wrap">{p.skills.map((s) => (
          <button type="button" key={s} className="pill app" onClick={() => set({ skills: p.skills.filter((x) => x !== s) })} aria-label={`شيل ${s}`}>{s} ✕</button>
        ))}</div>
        <div className="row"><input id="bp-skill" className="input" maxLength={30} placeholder="فيد، دقن، قصات أطفال..." value={skill}
          onChange={(e) => setSkill(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} />
          <button type="button" className="btn sm ghost" onClick={addSkill}><Icon name="plus" size={16} />ضيف</button></div>
      </div>

      <div className="field"><span>الخدمات اللي بتعملها <span className="muted small">(سيبها فاضية = كل خدمات المحل)</span></span>
        <div className="row flex-wrap">{p.shop_services.map((s) => {
          const on = p.service_keys.includes(s.key);
          return <label key={s.key} className={`pill${on ? ' app' : ''}`}><input type="checkbox" hidden checked={on}
            onChange={() => set({ service_keys: on ? p.service_keys.filter((k) => k !== s.key) : [...p.service_keys, s.key] })} />{on ? '✓ ' : ''}{s.name}</label>;
        })}</div>
      </div>

      <div className="field"><span>أيام الإجازة</span>
        <div className="row flex-wrap">{WEEK.map((d) => {
          const on = p.days_off.includes(d);
          return <label key={d} className={`pill${on ? ' off' : ''}`}><input type="checkbox" hidden checked={on}
            onChange={() => set({ days_off: on ? p.days_off.filter((x) => x !== d) : [...p.days_off, d] })} />{DAY_NAME[d]}</label>;
        })}</div>
        <span className="muted small">في أيام الإجازة الزبون مش هيقدر يحجز معاك بالاسم.</span>
      </div>

      <label className="opt-row"><input type="checkbox" checked={p.active} onChange={(e) => set({ active: e.target.checked })} />
        <span>{owner ? 'يظهر للزباين ويتحجز بالاسم' : 'اظهر للزباين واتحجز بالاسم'}</span></label>

      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
      <button className="btn" disabled={busy} onClick={() => save()}><Icon name="check" size={18} />{busy ? 'بنحفظ...' : 'احفظ'}</button>
      <a className="link-btn small" href={`/b/${p.chair_id}`} target="_blank" rel="noreferrer">شوف الصفحة زي الزبون</a>
    </section>
  );
}
