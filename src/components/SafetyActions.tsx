'use client';

import { useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import { useOptionalSession } from '@/lib/session';
import { call } from '@/lib/sb';

export default function SafetyActions({ kind, id, onBlock }: {
  kind: 'booking' | 'home' | 'review' | 'reply';
  id: string | number;
  onBlock: () => void;
}) {
  const me = useOptionalSession()?.me;   // null before the saved state loads (server-rendered shop page)
  const t = useT();
  const [reportSent, setReportSent] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me?.loggedIn) return null;

  const act = async (block: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await call('safety_action', { p_kind: kind, p_id: String(id), p_block: block });
      if (block) onBlock();
      else setReportSent(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return <details className="small">
    <summary>{t('الإبلاغ والحظر')}</summary>
    <div className="chips">
      {reportSent
        ? <span role="status">{t('البلاغ وصل للإدارة.')}</span>
        : <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void act(false)}>{t('بلّغ عن المحتوى')}</button>}
      <button type="button" className="btn sm ghost danger" disabled={busy} onClick={() => setConfirm(!confirm)}>{t('احظر الحساب')}</button>
    </div>
    {confirm && <div className="note warn">
      <span>{t('الحظر يخفي المحتوى ويوقف الرسايل بينكم.')}</span>
      <button type="button" className="btn sm danger" disabled={busy} onClick={() => void act(true)}>{t('أكّد الحظر')}</button>
    </div>}
    {error && <p className="err" role="alert">{t(error)}</p>}
  </details>;
}
