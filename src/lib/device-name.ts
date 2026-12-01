/** A short, readable name for a signed-in device from its browser's user agent («أندرويد · Chrome»). */
export function deviceName(ua: string | null | undefined): string {
  const s = ua ?? '';
  const os = /iPhone|iPad|iOS/i.test(s) ? 'آيفون' : /Android/i.test(s) ? 'أندرويد' : /Windows/i.test(s) ? 'ويندوز'
    : /Mac OS|Macintosh/i.test(s) ? 'ماك' : /Linux/i.test(s) ? 'لينكس' : '';
  const app = /EhlaqlyApp|; wv\)/i.test(s) ? 'تطبيق احلقلي' : /Edg\//.test(s) ? 'Edge' : /SamsungBrowser/.test(s) ? 'Samsung'
    : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : '';
  return [os, app].filter(Boolean).join(' · ') || 'جهاز';
}
