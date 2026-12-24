/**
 * Location System 2.0: the customer's location, one service for every screen.
 * - GPS needs a deliberate choice. A saved GPS mode can refresh in the foreground with permission.
 * - A rough fix (worse than LOW_ACCURACY_M) is not used as «your place»: the person picks an area instead.
 * - The choice is kept on the device only (src/lib/session.tsx), never sent to be stored on the server.
 * - No location = no distances. An area picked by hand = distances are approximate.
 */
export type LocationSource = 'gps' | 'area' | 'map';
export type GpsFail = 'unsupported' | 'denied' | 'timeout' | 'unavailable' | 'low_accuracy';
export type GpsResult = { ok: true; lat: number; lng: number; accuracy: number } | { ok: false; reason: GpsFail; accuracy?: number };

export const LOW_ACCURACY_M = 1000;
const GPS_TIMEOUT_MS = 12000;

export type Geo = Pick<Geolocation, 'getCurrentPosition'>;

/** Ask the device once. Resolves, never throws. */
export function locate(geo: Geo | undefined = typeof navigator !== 'undefined' ? navigator.geolocation : undefined,
                       timeoutMs = GPS_TIMEOUT_MS,
                       options: { accuracyLimit?: number; maximumAge?: number; highAccuracy?: boolean } = {}): Promise<GpsResult> {
  if (!geo) return Promise.resolve({ ok: false, reason: 'unsupported' });
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: GpsResult) => { if (!done) { done = true; resolve(r); } };
    const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), timeoutMs + 1000);   // some browsers never call back
    try {
      geo.getCurrentPosition((p) => {
        clearTimeout(timer);
        const { latitude: lat, longitude: lng, accuracy } = p.coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return finish({ ok: false, reason: 'unavailable' });
        if (!Number.isFinite(accuracy) || accuracy > (options.accuracyLimit ?? LOW_ACCURACY_M)) return finish({ ok: false, reason: 'low_accuracy', accuracy: Math.round(accuracy) });
        finish({ ok: true, lat, lng, accuracy: Math.round(accuracy) });
      }, (e) => {
        clearTimeout(timer);
        finish({ ok: false, reason: e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable' });
      }, { enableHighAccuracy: options.highAccuracy ?? true, timeout: timeoutMs, maximumAge: options.maximumAge ?? 60_000 });
    } catch {
      clearTimeout(timer);
      finish({ ok: false, reason: 'unavailable' });
    }
  });
}

/** What to tell the person when GPS gives nothing usable (Arabic key for t()). */
export const GPS_MESSAGE: Record<GpsFail, string> = {
  unsupported: 'الموبايل ده مش بيدّي المكان. اختار منطقتك.',
  denied: 'إذن الموقع مقفول. تقدر تفتحه من إعدادات المتصفح، أو تختار منطقتك.',
  timeout: 'تحديد المكان أخد وقت طويل. جرّب تاني في مكان مفتوح، أو اختار منطقتك.',
  unavailable: 'مقدرناش نعرف مكانك دلوقتي. اختار منطقتك.',
  low_accuracy: 'دقة الموقع ضعيفة (أكتر من كيلو). اختار منطقتك عشان نوريك الصح.',
};

/** Distances from a hand-picked area or a map spot are approximate. */
export const approximate = (source: LocationSource | null | undefined) => source !== 'gps';

export const GPS_REFRESH_INTERVAL_MS = 60_000;
const GPS_MOVEMENT_METRES = 500;

/** Refresh the search origin only when movement exceeds the noise of both readings. */
export function locationMoved(
  previous: { lat: number; lng: number; accuracy?: number | null },
  next: { lat: number; lng: number; accuracy: number },
  threshold = GPS_MOVEMENT_METRES,
) {
  const radians = Math.PI / 180;
  const deltaLat = (next.lat - previous.lat) * radians;
  const deltaLng = (next.lng - previous.lng) * radians;
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(previous.lat * radians) * Math.cos(next.lat * radians) * Math.sin(deltaLng / 2) ** 2;
  const metres = 12_742_000 * Math.asin(Math.sqrt(Math.min(1, a)));
  return metres >= Math.max(threshold, previous.accuracy ?? 0, next.accuracy);
}
