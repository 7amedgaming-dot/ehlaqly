'use client';
import { useEffect } from 'react';

/**
 * After a new version is published, a page that was already open may ask for files that no longer
 * exist ("ChunkLoadError"). Reload once to get the new version instead of showing an error screen.
 */
export default function ChunkReload() {
  useEffect(() => {
    const KEY = 'ehlaqly:chunk-reload';
    const isChunkError = (msg: string) => /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(msg);
    const reloadOnce = (msg: string) => {
      if (!isChunkError(msg)) return;
      try {
        const last = Number(sessionStorage.getItem(KEY) || 0);
        if (Date.now() - last < 30000) return; // already tried: don't loop
        sessionStorage.setItem(KEY, String(Date.now()));
      } catch { /* storage blocked: still reload once */ }
      window.location.reload();
    };
    const onError = (e: ErrorEvent) => reloadOnce(String(e.message || e.error?.name || ''));
    const onReject = (e: PromiseRejectionEvent) => reloadOnce(String(e.reason?.name || e.reason?.message || e.reason || ''));
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onReject);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onReject); };
  }, []);
  return null;
}
