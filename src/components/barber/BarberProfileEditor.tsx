'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { BarberAvatar } from '@/components/Favorites';
import { shrink } from '@/components/barber/ShopEditor';
import { call, sb } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';

type Prof = {
  chair_id: string; barber: string; bio: string; photo_url: string | null; skills: string[]; experience_years: number | null;
  active: boolean;
};

/**
 * «ملفي»: the barber's own public page (photo, about, skills). Every barber does every shop service at the shop's price.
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
        active: next.active } });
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

      <label className="opt-row"><input type="checkbox" checked={p.active} onChange={(e) => set({ active: e.target.checked })} />
        <span>{owner ? t('يظهر للزباين ويتحجز بالاسم') : t('اظهر للزباين واتحجز بالاسم')}</span></label>

      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
      <button className="btn" disabled={busy} onClick={() => save()}><Icon name="check" size={18} />{busy ? t('بنحفظ...') : t('احفظ')}</button>
      <a className="link-btn small" href={`/b/${p.chair_id}?preview=1`} target="_blank" rel="noreferrer">{t('شوف الصفحة زي الزبون')}</a>
    </section>
  );
}
