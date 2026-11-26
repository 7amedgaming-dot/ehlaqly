'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sb } from '@/lib/sb';
import { SERVICE_ICON } from '@/lib/catalog';
import type { DeskInfo } from './ReceiptDesk';
import { onlyDigits } from '@/lib/format';

/** Shrinks a photo on the phone (longest side 1280px, JPEG) before uploading. */
export async function shrink(file: File, side = 1280): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, side / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('img'))), 'image/jpeg', 0.82));
}

/** The owner edits the shop: photos, name, address, hours, offer and prices. */
export default function ShopEditor({ shopId, info, owner, onSaved }: { shopId: string; info: DeskInfo | null; owner: boolean; onSaved: () => void }) {
  const [f, setF] = useState({ name: '', area: '', hours: '', offer: '' });
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!info) return;
    setF({ name: info.name, area: info.area, hours: info.hours, offer: info.offer ?? '' });
    setPrices(Object.fromEntries(info.services.map((s) => [s.key, s.offered ? String(s.price) : ''])));
    setPhotos(info.photos ?? []);
  }, [info]);

  if (!info) return <div className="empty">بنحمّل بيانات المحل...</div>;
  if (!owner) return <div className="empty">صاحب المحل بس اللي يعدّل البيانات.</div>;

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const p: Record<string, number> = {};
      for (const s of info.services) p[s.key] = Number(prices[s.key]) || 0;
      await call('shop_edit', { p_shop: shopId, p_name: f.name, p_area: f.area, p_hours: f.hours, p_offer: f.offer, p_prices: p });
      setMsg({ ok: true, t: 'اتحفظ.' }); onSaved();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const savePhotos = async (list: string[]) => {
    await call('shop_set_photos', { p_shop: shopId, p_photos: list });
    setPhotos(list); onSaved();
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true); setMsg(null);
    try {
      const { data } = await sb().auth.getSession();
      const token = data.session?.access_token;
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, 6 - photos.length)) {
        const body = new FormData();
        body.append('shop', shopId);
        body.append('file', await shrink(file), 'photo.jpg');
        const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
        added.push(j.url);
      }
      await savePhotos([...photos, ...added]);
      setMsg({ ok: true, t: 'الصور اترفعت.' });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setUploading(false); }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  return (
    <div className="grid gap-3">
      <section className="card grid gap-3">
        <h2 className="desk-h"><Icon name="image" size={22} />صور المحل ({photos.length.toLocaleString('ar-EG')} من ٦)</h2>
        <div className="photo-grid">
          {photos.map((u) => (
            <div key={u} className="photo-cell">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="صورة المحل" loading="lazy" />
              <button className="icon-btn" aria-label="امسح الصورة" onClick={() => savePhotos(photos.filter((x) => x !== u)).catch((e) => setMsg({ ok: false, t: (e as Error).message }))}><Icon name="trash" size={16} /></button>
            </div>
          ))}
          {photos.length < 6 && (
            <label className="photo-cell add">
              <input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} disabled={uploading} />
              <Icon name={uploading ? 'clock' : 'camera'} size={28} /><span className="small">{uploading ? 'بنرفع...' : 'ضيف صورة'}</span>
            </label>
          )}
        </div>
        <span className="muted small">صور واضحة للمحل من جوه وبره وشغلك. الزباين بيشوفوها قبل ما يحجزوا.</span>
      </section>

      <section className="card grid gap-2.5">
        <h2 className="desk-h"><Icon name="store" size={22} />بيانات المحل</h2>
        <label className="field"><span className="small muted">اسم المحل</span><input className="input" value={f.name} maxLength={80} onChange={set('name')} /></label>
        <label className="field"><span className="small muted">العنوان</span><input className="input" value={f.area} maxLength={120} onChange={set('area')} /></label>
        <label className="field"><span className="small muted">المواعيد</span><input className="input" value={f.hours} maxLength={80} onChange={set('hours')} /></label>
        <label className="field"><span className="small muted between">عرض (يظهر للزباين)<span className="num" aria-live="polite">{f.offer.length.toLocaleString('ar-EG')}/١٢٠</span></span><input className="input" value={f.offer} maxLength={120} onChange={set('offer')} placeholder="مثلاً: الحلاقة العاشرة ببلاش" /></label>
      </section>

      <section className="card grid gap-2">
        <h2 className="desk-h"><Icon name="cash" size={22} />الأسعار (بالجنيه)</h2>
        {info.services.map((s) => (
          <label key={s.key} className="price-row">
            <span className="row"><Icon name={SERVICE_ICON[s.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={20} />{s.name}</span>
            <input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={prices[s.key] ?? ''} onFocus={(e) => e.target.select()}
              onChange={(e) => setPrices((x) => ({ ...x, [s.key]: onlyDigits(e.target.value, 5) }))} />
          </label>
        ))}
        <span className="muted small">سيب الخانة فاضية لو مش بتعمل الخدمة دي.</span>
      </section>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.ok && <Icon name="check" size={18} />}<span>{msg.t}</span></p>}
      <button className="btn lg" disabled={busy} onClick={save}><Icon name="check" size={22} />{busy ? 'بنحفظ...' : 'احفظ'}</button>
    </div>
  );
}
