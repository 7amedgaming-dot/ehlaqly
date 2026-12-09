'use client';
/**
 * احلقلي's shared building blocks (master plan R3.4, R3.9). Every screen shows the same loading,
 * empty and error states, and the same button / card / field, so a change here changes them all.
 * They only wrap the classes in globals.css (.btn, .card, .field, .empty…), which stay the single
 * source of the look; nothing here sets a colour of its own.
 *
 *   const r = useLoad(() => call<Row[]>('shop_rows', { p_shop: shop }), [shop]);
 *   return <Loaded state={r} empty="مفيش حاجة لسه.">{(rows) => rows.map(...)}</Loaded>;
 */
import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import Icon, { type IconName } from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';

/** A small spinner with words, for a part of a screen that is still loading. */
export function Loading({ label, inline = false }: { label?: string; inline?: boolean }) {
  const t = useT();
  const text = label ?? t('بنحمّل...');
  if (inline) return <span className="ui-loading small muted" role="status" aria-live="polite"><i aria-hidden />{text}</span>;
  return <div className="empty ui-loading" role="status" aria-live="polite"><i aria-hidden />{text}</div>;
}

/** Nothing to show yet: an icon, a sentence and, when it helps, the one action that fills it. */
export function Empty({ icon, children, action }: { icon?: IconName; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <span className="ui-empty-ico" aria-hidden><Icon name={icon} size={36} /></span>}
      <span>{children}</span>
      {action}
    </div>
  );
}

/** Something failed: says what, and offers «جرّب تاني» when it can be retried. */
export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  const t = useT();
  const msg = typeof error === 'string' ? error
    : error instanceof Error && error.message && !/fetch|network|load failed/i.test(error.message) ? error.message
    : t('مقدرناش نوصل للسيرفر. اتأكد من النت وجرّب تاني.');
  return (
    <div className="note busy ui-error" role="alert">
      <Icon name="alert" size={18} />
      <span style={{ flex: 1 }}>{msg}</span>
      {retry && <button type="button" className="btn sm ghost" onClick={retry}>{t('جرّب تاني')}</button>}
    </div>
  );
}

export type LoadState<T> = { data: T | undefined; error: unknown; loading: boolean; reload: () => void };

/**
 * Loads data for a screen and keeps the three states apart: loading, failed (with a retry) and
 * loaded. A late answer from an older request never overwrites a newer one.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): LoadState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(() => {
    const n = ++seq.current;
    setLoading(true); setError(null);
    fnRef.current().then(
      (d) => { if (n === seq.current) { setData(d); setLoading(false); } },
      (e) => { if (n === seq.current) { setError(e); setLoading(false); } },
    );
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(run, deps);
  return { data, error, loading, reload: run };
}

/** Renders a useLoad state: loading → spinner, failed → error with retry, [] → empty, else children. */
export function Loaded<T>({ state, empty, emptyIcon, loadingLabel, children }: {
  state: LoadState<T>; empty?: ReactNode; emptyIcon?: IconName; loadingLabel?: string; children: (data: T) => ReactNode;
}) {
  if (state.error && state.data === undefined) return <ErrorNote error={state.error} retry={state.reload} />;
  if (state.data === undefined) return <Loading label={loadingLabel} />;
  if (empty !== undefined && Array.isArray(state.data) && state.data.length === 0) return <Empty icon={emptyIcon}>{empty}</Empty>;
  return <>{state.error ? <ErrorNote error={state.error} retry={state.reload} /> : null}{children(state.data)}</>;
}

type BtnKind = 'primary' | 'ghost' | 'danger' | 'ok';
/** The app's button. `busy` disables it and says so to screen readers while an action runs. */
export function Button({ kind = 'primary', size, busy, icon, children, className, type = 'button', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; size?: 'sm' | 'lg' | 'xl'; busy?: boolean; icon?: IconName }) {
  const cls = ['btn', kind !== 'primary' && kind, size, className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={busy || rest.disabled} aria-busy={busy || undefined} {...rest}>
      {busy ? <i className="ui-spin" aria-hidden /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  );
}

/** A surface with an optional heading. */
export function Card({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={['card', 'grid', 'gap-2', className].filter(Boolean).join(' ')}>
      {title && <h3 className="h4">{title}</h3>}
      {children}
    </section>
  );
}

/** A labelled form row: the label is tied to the control for screen readers. */
export function Field({ label, hint, id, children }: { label: ReactNode; hint?: ReactNode; id: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="small muted" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

/* ------------------------------------------------------------ failed loads, app-wide */
type LoadErr = { id: number; message: string; retry?: () => void };
let pushErr: ((e: LoadErr) => void) | null = null;
let errSeq = 0;

/**
 * A screen part failed to load: say so once at the bottom of the screen with «جرّب تاني»,
 * instead of looking empty («مفيش مصاريف») or loading forever.
 *   .catch(loadFailed(() => load()))
 */
export const loadFailed = (retry?: () => void) => (e: unknown) => {
  const message = e instanceof Error && e.message && !/fetch|network|load failed/i.test(e.message) ? e.message : '';
  pushErr?.({ id: ++errSeq, message, retry });
};

/** The same, and set a fallback value so the screen can still draw: .catch(softFail(setList, [], load)) */
export const softFail = <T,>(set: (v: T) => void, fallback: T, retry?: () => void) => (e: unknown) => { set(fallback); loadFailed(retry)(e); };

/** Mounted once in the root layout: shows the latest failed load. */
export function LoadErrorHost() {
  const t = useT();
  const [err, setErr] = useState<LoadErr | null>(null);
  useEffect(() => { pushErr = setErr; return () => { pushErr = null; }; }, []);
  useEffect(() => { if (!err) return; const k = setTimeout(() => setErr(null), 12000); return () => clearTimeout(k); }, [err]);
  if (!err) return null;
  return (
    <div className="ui-load-err" role="alert">
      <Icon name="alert" size={18} />
      <span style={{ flex: 1 }}>{err.message || t('مقدرناش نحمّل البيانات. اتأكد من النت.')}</span>
      <button type="button" className="btn sm" onClick={() => { setErr(null); if (err.retry) err.retry(); else location.reload(); }}>{t('جرّب تاني')}</button>
      <button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={() => setErr(null)}><Icon name="x" size={16} /></button>
    </div>
  );
}

/** «تخطّى للمحتوى»: the first Tab stop on every page jumps past the header to <main id="main">. */
export function SkipLink() {
  const t = useT();
  return <a className="skip-link" href="#main">{t('تخطّى للمحتوى')}</a>;
}

/**
 * A form field that survives leaving the screen (R6.4): kept on this device per key until saved or cleared.
 *   const [note, setNote, clearNote] = useDraft(`expense-note:${shopId}`, '');
 */
export function useDraft<T>(key: string, initial: T): [T, (v: T | ((x: T) => T)) => void, () => void] {
  const k = `ehlaqly:draft:${key}`;
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(k); if (s != null) return JSON.parse(s) as T; } catch { /* private mode */ }
    return initial;
  });
  const set = useCallback((x: T | ((y: T) => T)) => {
    setV((old) => {
      const nv = typeof x === 'function' ? (x as (y: T) => T)(old) : x;
      try { if (JSON.stringify(nv) === JSON.stringify(initial)) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(nv)); } catch { /* full or private */ }
      return nv;
    });
  }, [k, initial]);
  const clear = useCallback(() => { try { localStorage.removeItem(k); } catch { /* ignore */ } setV(initial); }, [k, initial]);
  return [v, set, clear];
}

/** Scroll positions per desk page, so going back lands where the person left (R6.4). Kept for this visit only. */
export const scrollMemory = {
  save(page: string) { try { sessionStorage.setItem(`ehlaqly:scroll:${page}`, String(Math.round(window.scrollY))); } catch { /* ignore */ } },
  restore(page: string) {
    let y = 0;
    try { y = Number(sessionStorage.getItem(`ehlaqly:scroll:${page}`) ?? 0) || 0; } catch { /* ignore */ }
    // after the page has drawn (lists load a moment later, so try again once)
    requestAnimationFrame(() => window.scrollTo({ top: y }));
    if (y) setTimeout(() => { if (Math.abs(window.scrollY - y) > 40) window.scrollTo({ top: y }); }, 450);
  },
};

/** Ehlaqly 2.0 decision 39: «تراجع» after a simple action (a sale, a walk-in, deleting an expense) stays this long, then goes. */
export const UNDO_MS = 10_000;
