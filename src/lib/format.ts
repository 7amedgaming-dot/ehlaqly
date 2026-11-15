import type { Shop, State } from './types';
import { waitForNew } from './queue';

export function fmtMin(m: number) {
  if (!isFinite(m)) return '—';
  const v = Math.ceil(m);
  if (v <= 0) return 'دلوقتي';
  if (v < 60) return `${v} د`;
  const h = Math.floor(v / 60);
  const r = v % 60;
  return `${h} س${r ? ` و${r} د` : ''}`;
}
export const waitText = (m: number) => (!isFinite(m) ? 'مقفول' : Math.ceil(m) <= 0 ? 'دلوقتي' : `~ ${fmtMin(m)}`);

export function clock(ms: number) {
  return new Date(ms)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })
    .replace('AM', 'ص')
    .replace('PM', 'م');
}
export function mmss(ms: number) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
export const egp = (n: number) => `${n} ج.م`;

export function dayLabel(ms: number, now: number) {
  const fmt = () => new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
  if (ms > now) return `يوم ${fmt()}`;
  const d = Math.floor((now - ms) / 86400000);
  if (d < 1) return 'النهاردة';
  if (d < 2) return 'امبارح';
  return new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
}

export type StatusCls = 'ok' | 'warn' | 'busy' | 'off';
export function shopStatus(s: State, shop: Shop, now: number) {
  const active = shop.chairs.filter((c) => c.status !== 'off').length;
  const free = shop.chairs.filter((c) => c.status === 'free').length;
  const wait = waitForNew(s, shop, null, now);
  if (!shop.isOpen || !active) return { cls: 'off' as StatusCls, txt: 'مقفول', short: 'مقفول', wait: Infinity, free, active };
  if (free > 0 && wait <= 0) return { cls: 'ok' as StatusCls, txt: `${free} كرسي فاضي`, short: 'فاضي', wait, free, active };
  return { cls: (wait <= 20 ? 'warn' : 'busy') as StatusCls, txt: `انتظار ${waitText(wait)}`, short: `${Math.ceil(wait)} د`, wait, free, active };
}

/** "600 متر" / "1.4 كيلو" — easier to picture than "0.6 كم". */
export const fmtDist = (km: number) => (km < 1 ? `${Math.max(100, Math.round(km * 10) * 100)} متر` : `${km} كيلو`);

/** Short, spoken-style status for simple screens. */
export function simpleStatus(st: { cls: StatusCls; wait: number }) {
  if (st.cls === 'off') return 'مقفول دلوقتي';
  if (st.cls === 'ok') return 'فاضي دلوقتي';
  return `استنى ${fmtMin(st.wait).replace(' د', ' دقيقة')}`;
}

export const PHONE_RE = /^01[0125]\d{8}$/;
