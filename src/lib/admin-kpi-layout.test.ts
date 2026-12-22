import { expect, it } from 'vitest';
import { ADMIN_KPI_KEYS, cleanAdminKpiLayout, moveAdminKpi, toggleAdminKpi } from './admin-kpi-layout';

it('defaults to all metrics and sanitizes malformed, duplicate and obsolete keys', () => {
  expect(cleanAdminKpiLayout(null)).toEqual({ order: [...ADMIN_KPI_KEYS], hidden: [] });
  const layout = cleanAdminKpiLayout({ order: ['bookings', 'bogus', 'bookings'], hidden: ['trial', 'trial', 1] });
  expect(layout.order[0]).toBe('bookings');
  expect(layout.order).toHaveLength(ADMIN_KPI_KEYS.length);
  expect(layout.hidden).toEqual(['trial']);
});

it('moves, hides and restores cards without dropping other metrics', () => {
  const initial = cleanAdminKpiLayout(null);
  const moved = moveAdminKpi(initial, 'bookings', -1);
  expect(moved.order.slice(0, 2)).toEqual(['bookings', 'customers']);
  expect(moveAdminKpi(moved, 'bookings', -1)).toEqual(moved);
  const hidden = toggleAdminKpi(moved, 'trial');
  expect(hidden.hidden).toEqual(['trial']);
  expect(toggleAdminKpi(hidden, 'trial')).toEqual(moved);
  expect(initial.order[0]).toBe('customers');
});
