/**
 * Location System 2.0: the map provider in one place.
 * - Map tiles: OpenFreeMap (free, no key, vector tiles from OpenStreetMap data), drawn by MapLibre GL JS.
 *   The style carries the attribution «© OpenMapTiles © OpenStreetMap contributors» and MapLibre shows it.
 * - Directions: a plain Google Maps link with the destination only (no API, no key, nothing sent from our server).
 * - No Google Maps JavaScript API and no Places API here. To add Google Places later, add a provider beside this one
 *   (server side, key never in the browser) and keep these functions as the fallback.
 */
export const MAP_STYLE = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

export const OSM_CREDIT = '© OpenStreetMap contributors';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

const ok = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** «الاتجاهات»: Google Maps directions to a point, as a link only. */
export function directionsUrl(lat: number, lng: number): string | null {
  if (!ok(lat, lng)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** The dark style when the app shows dark. */
export const mapStyle = (dark: boolean) => (dark ? MAP_STYLE.dark : MAP_STYLE.light);
export function isDarkDocument(): boolean {
  if (typeof document === 'undefined') return false;
  const theme = document.documentElement.dataset.theme;   // globals.css: data-theme forces one, none follows the system
  return theme === 'dark' || (!theme && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true);
}
