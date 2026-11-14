'use client';
import { useEffect, useState } from 'react';
import type { Shop } from '@/lib/types';
import Icon from '@/components/Icon';

const SAMPLE = [
  { cap: 'واجهة محل تجريبية', bg: 'linear-gradient(135deg,#1E3FA0,#D62839)', src: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=900&q=80' },
  { cap: 'كرسي حلاقة تجريبي', bg: 'linear-gradient(135deg,#0E8754,#1E3FA0)', src: 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=700&q=80' },
  { cap: 'من جوه المحل تجريبي', bg: 'linear-gradient(135deg,#9A6205,#D62839)', src: 'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=700&q=80' },
];

/** Shop photos: swipeable strip, tap to open full screen. Shows sample tiles until the owner uploads photos. */
export default function ShopGallery({ shop }: { shop: Shop }) {
  const photos = shop.photos ?? [];
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (open == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowLeft') setOpen((i) => (i == null ? i : (i + 1) % photos.length));
      if (e.key === 'ArrowRight') setOpen((i) => (i == null ? i : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, photos.length]);

  if (!photos.length) {
    return (
      <div className="gallery" aria-label="صور المحل">
        {SAMPLE.map((p) => (
          <div key={p.cap} className="ph sample" style={{ background: p.bg }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.src} alt="" />
            <small>{p.cap}</small>
          </div>
        ))}
        <p className="muted small gallery-note">صور توضيحية · المحل لسه منزّلش صوره</p>
      </div>
    );
  }

  return (
    <>
      <div className="gallery" aria-label={`صور ${shop.name}`}>
        {photos.map((src, i) => (
          <button key={i} className="ph" onClick={() => setOpen(i)} aria-label={`افتح الصورة ${i + 1} من ${photos.length}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" />
          </button>
        ))}
      </div>
      {open != null && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label="صورة المحل" onClick={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[open]} alt={`صورة ${open + 1} من ${shop.name}`} onClick={(e) => e.stopPropagation()} />
          <div className="lb-bar" onClick={(e) => e.stopPropagation()}>
            {photos.length > 1 && <button className="btn sm ghost" onClick={() => setOpen((open - 1 + photos.length) % photos.length)} aria-label="الصورة اللي قبلها"><Icon name="chevron" size={20} className="flip" /></button>}
            <span className="num">{open + 1} / {photos.length}</span>
            {photos.length > 1 && <button className="btn sm ghost" onClick={() => setOpen((open + 1) % photos.length)} aria-label="الصورة اللي بعدها"><Icon name="chevron" size={20} /></button>}
            <button className="btn sm" onClick={() => setOpen(null)}><Icon name="x" size={18} />اقفل</button>
          </div>
        </div>
      )}
    </>
  );
}
