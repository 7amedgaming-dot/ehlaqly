'use client';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/PrefsProvider';

/**
 * احلقلي's own confirm / question sheet, instead of the browser's confirm() and prompt():
 * those look out of place and can be blocked inside the Android app (the button then seems dead).
 *   if (!(await askConfirm('تلغي الفاتورة؟'))) return;
 *   const why = await askText('ليه هتلغيها؟');   // null when cancelled
 * The host is mounted once in the root layout.
 */
type Opts = { title?: string; note?: string; cancel?: string };
type Req = Opts & { id: number; message: string; input: boolean; required: boolean; ok: string; danger: boolean; resolve: (v: string | null) => void };
let push: ((r: Req) => void) | null = null;
let seq = 0;

function ask(message: string, input: boolean, ok?: string, danger = false, required = false, extra: Opts = {}): Promise<string | null> {
  return new Promise((resolve) => {
    if (!push) { resolve(input ? '' : 'ok'); return; }   // no host yet (should not happen): don't block the action
    push({ ...extra, id: ++seq, message, input, required, ok: ok ?? '', danger, resolve });
  });
}

/** true when the person confirms. One sheet, never a word to type: title, message, a warning line (note), two buttons. */
export const askConfirm = async (message: string, opts: Opts & { ok?: string; danger?: boolean } = {}) =>
  (await ask(message, false, opts.ok, opts.danger ?? true, false, opts)) !== null;

/** The text typed, or null when cancelled. */
export const askText = (message: string, opts: { ok?: string; required?: boolean } = {}) => ask(message, true, opts.ok, false, opts.required);

export default function DialogHost() {
  const t = useT();
  const [q, setQ] = useState<Req[]>([]);
  const [text, setText] = useState('');
  const okRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { push = (r) => setQ((x) => [...x, r]); return () => { push = null; }; }, []);
  const cur = q[0];
  useEffect(() => {
    if (!cur) return;
    setText('');
    const before = document.activeElement as HTMLElement | null;
    const f = setTimeout(() => (cur.input ? inputRef.current : okRef.current)?.focus(), 30);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(null); return; }
      if (e.key !== 'Tab') return;
      // keep the keyboard inside the sheet while it is open (R3.10)
      const box = document.querySelector<HTMLElement>('.ask[role="alertdialog"]');
      const els = box ? [...box.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled')) : [];
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => { clearTimeout(f); window.removeEventListener('keydown', key); before?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id]);
  if (!cur) return null;
  function close(v: string | null) {
    cur.resolve(v);
    setQ((x) => x.slice(1));
  }
  return (
    <div className="sheet-back ask-back" onClick={() => close(null)}>
      <form className="sheet ask" role="alertdialog" aria-modal="true" aria-labelledby={`ask-${cur.id}`}
        onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); close(cur.input ? text.trim() : 'ok'); }}>
        {cur.title && <h2 className="h3">{cur.title}</h2>}
        <p id={`ask-${cur.id}`} className="ask-msg">{cur.message}</p>
        {cur.note && <p className="small err">{cur.note}</p>}
        {cur.input && <input ref={inputRef} className="input" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} required={cur.required} placeholder={cur.required ? undefined : t('اختياري')} aria-label={cur.required ? cur.message : t('اختياري')} />}
        <div className="actions two">
          <button ref={okRef} type="submit" disabled={cur.required && !text.trim()} className={`btn${cur.danger ? ' danger' : ''}`}>{cur.ok || t(cur.input ? 'تمام' : 'أيوه')}</button>
          <button type="button" className="btn ghost" onClick={() => close(null)}>{cur.cancel || t('لأ، رجوع')}</button>
        </div>
      </form>
    </div>
  );
}
