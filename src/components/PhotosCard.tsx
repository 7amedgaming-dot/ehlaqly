'use client';
import { useRef, useState } from 'react';
import type { Shop, State } from '@/lib/types';
import { MAX_PHOTOS, shopAddPhoto, shopRemovePhoto } from '@/lib/actions';
import Icon from '@/components/Icon';

/** Shrink a photo before saving it (phones take 4–10 MB pictures). */
function resize(file: File, max = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

/** Owner uploads photos of the shop (front, chairs, inside) that customers see before they come. */
export default function PhotosCard({ shop, run }: { shop: Shop; run: (fn: (st: State, r: number) => string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const photos = shop.photos ?? [];

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(null);
    setBusy(true);
    try {
      for (const f of Array.from(files).slice(0, MAX_PHOTOS - photos.length)) {
        if (!f.type.startsWith('image/')) continue;
        const data = await resize(f);
        run((st) => shopAddPhoto(st, shop.id, data));
      }
    } catch {
      setErr('مقدرناش نفتح الصورة دي. جرّب صورة تانية.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4 ico-inline"><Icon name="camera" size={20} />صور المحل</h2>
      <span className="muted small">الزباين بيحبوا يشوفوا المحل قبل ما ييجوا. صوّر الواجهة، والكراسي، والمحل من جوه (لحد {MAX_PHOTOS} صور).</span>
      <div className="photo-grid">
        {photos.map((p, i) => (
          <div key={i} className="photo-tile">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p} alt={`صورة ${i + 1}`} />
            <button className="btn sm danger" onClick={() => run((st) => shopRemovePhoto(st, shop.id, i))} aria-label={`امسح الصورة ${i + 1}`}><Icon name="x" size={16} /></button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <button className="photo-add" onClick={() => input.current?.click()} disabled={busy}>
            <Icon name="plus" size={28} />{busy ? 'بنرفع...' : 'ضيف صورة'}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
