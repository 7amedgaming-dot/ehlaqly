/** Display preferences only. All metrics and report rows remain server-authorized and unchanged. */
/** Cards that follow the chosen period come first, next to the period picker; the rest count the state right now. */
export const ADMIN_KPI_KEYS = ['customers', 'bookings', 'finished', 'noShow', 'newShops', 'live', 'pending', 'trial', 'paying', 'payments', 'monthRevenue'] as const;
export type AdminKpiKey = (typeof ADMIN_KPI_KEYS)[number];
export type AdminKpiLayout = { order: AdminKpiKey[]; hidden: AdminKpiKey[] };
const valid = (x: unknown): x is AdminKpiKey => typeof x === 'string' && ADMIN_KPI_KEYS.some(k => k === x);
const unique = (x: unknown): AdminKpiKey[] => Array.isArray(x) ? [...new Set(x.filter(valid))] : [];

export function cleanAdminKpiLayout(raw: unknown): AdminKpiLayout {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const order = unique(value.order);
  return { order: [...order, ...ADMIN_KPI_KEYS.filter(k => !order.includes(k))], hidden: unique(value.hidden) };
}

export function moveAdminKpi(layout: AdminKpiLayout, key: AdminKpiKey, offset: -1 | 1): AdminKpiLayout {
  const order = [...layout.order];
  const from = order.indexOf(key);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= order.length) return layout;
  [order[from], order[to]] = [order[to], order[from]];
  return { ...layout, order };
}

export function toggleAdminKpi(layout: AdminKpiLayout, key: AdminKpiKey): AdminKpiLayout {
  return { ...layout, hidden: layout.hidden.includes(key) ? layout.hidden.filter(k => k !== key) : [...layout.hidden, key] };
}
