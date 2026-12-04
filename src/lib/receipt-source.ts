type LegacyReceiptSource = 'street' | 'regular' | 'app' | 'phone' | 'home';
export type ReceiptSourceKind = 'booking' | 'direct';

export const SOURCES: { key: LegacyReceiptSource; label: string; icon: string }[] = [
  { key: 'street', label: 'من الشارع', icon: 'walk' },
  { key: 'regular', label: 'زبون دايم', icon: 'heart' },
  { key: 'app', label: 'حجز احلقلي', icon: 'phone' },
  { key: 'phone', label: 'اتصل بالتليفون', icon: 'bell' },
  { key: 'home', label: 'في البيت', icon: 'home' },
];

const SOURCE_KIND_LABEL: Record<ReceiptSourceKind, string> = {
  booking: 'حجز إحلقلي',
  direct: 'زيارة مباشرة',
};

// Keep sending the existing RPC input values so older servers and clients can coexist.
export const PICK_SOURCES = [
  { key: 'street', label: SOURCE_KIND_LABEL.direct, icon: 'walk' },
  { key: 'app', label: SOURCE_KIND_LABEL.booking, icon: 'phone' },
] as const;

export function sourceLabel(source: string, kind?: ReceiptSourceKind | null): string {
  return (kind && SOURCE_KIND_LABEL[kind]) || SOURCES.find((option) => option.key === source)?.label || source;
}
