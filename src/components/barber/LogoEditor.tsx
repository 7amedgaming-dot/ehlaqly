'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { askConfirm } from '@/components/Dialogs';
import { call, sb } from '@/lib/sb';

/** A logo keeps its transparent background: PNG, longest side 512px. */
export async function shrinkLogo(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 512 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('img'))), 'image/png'));
}

/**
 * «لوجو المحل» (master plan R8.5): the owner uploads or removes the shop's logo. It shows at the top
 * of the desk and on every invoice. Uploaded through /api/shop-photo (owner check on the server);
 * saved with shop_set_logo (owner check in the database).
 */
export default function LogoEditor({ shopId, logo, onChange }: { shopId: string; logo: string; onChange: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const save = async (url: string | null) => {
    await call('shop_set_logo', { p_shop: shopId, p_url: url });
    onChange();
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const { data } = await sb().auth.getSession();
      const body = new FormData();
      body.append('shop', shopId);
      body.append('file', await shrinkLogo(file), 'logo.png');
      const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` }, body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
      await save(j.url);
      setMsg({ ok: true, t: t('اللوجو اتحفظ.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await askConfirm(t('تشيل اللوجو من المحل والفواتير؟'), { danger: true, ok: t('شيل اللوجو') }))) return;
    setBusy(true); setMsg(null);
    try { await save(null); setMsg({ ok: true, t: t('اللوجو اتشال.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="image" size={22} />{t('لوجو المحل')}</h2>
      <div className="logo-edit">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} alt={t('لوجو المحل')} className="shop-logo" /> : <span className="shop-logo logo-empty"><Icon name="store" size={28} /></span>}
        <div className="row flex-wrap">
          <label className="btn sm ghost" style={{ width: 'auto' }}>
            <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} />
            <Icon name={busy ? 'clock' : 'camera'} size={16} />{t(busy ? 'بنرفع...' : logo ? 'غيّر اللوجو' : 'ارفع لوجو')}
          </label>
          {logo && <button type="button" className="btn sm ghost danger" style={{ width: 'auto' }} disabled={busy} onClick={() => void remove()}><Icon name="trash" size={16} />{t('شيل اللوجو')}</button>}
        </div>
      </div>
      <span className="muted small">{t('بيظهر فوق في شاشة المحل وعلى كل فاتورة. صورة مربعة وخلفيتها شفافة أحسن.')}</span>
      {msg && <p className={msg.ok ? 'small' : 'err'} role={msg.ok ? 'status' : 'alert'}>{t(msg.t)}</p>}
    </section>
  );
}
