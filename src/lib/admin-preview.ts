import { deskAllows, hasMarketplace, type DeskSection } from './desk-access';
import type { PublicPlan } from './plans';

export type PreviewSection = DeskSection | 'dash';
type PreviewItem = { k: PreviewSection; label: string; icon: string };
const SECTIONS: PreviewItem[] = [
  {k:'dash',label:'السيستم',icon:'store'},
  {k:'requests',label:'الطلبات',icon:'bell'},
  {k:'log',label:'سجل الطلبات',icon:'clock'},
  {k:'pos',label:'بيع',icon:'receipt'},
  {k:'queue',label:'الدور',icon:'chair'},
  {k:'stats',label:'الأرقام',icon:'chart'},
  {k:'accounts',label:'الحسابات',icon:'wallet'},
  {k:'report',label:'التقارير',icon:'chart'},
  {k:'invoices',label:'الفواتير',icon:'ticket'},
  {k:'customers',label:'الزباين',icon:'users'},
  {k:'services',label:'الخدمات',icon:'scissors'},
  {k:'products',label:'المنتجات',icon:'store'},
  {k:'drinks',label:'المشروبات',icon:'drop'},
  {k:'custom',label:'تخصيص',icon:'sliders'},
  {k:'shop',label:'إعدادات المحل',icon:'gear'},
];

/** Same feature decisions as the actual desk; System never previews marketplace requests. */
export function previewSections(plan: Pick<PublicPlan,'key'|'mode'|'tier'|'features'>): PreviewItem[] {
  return SECTIONS.filter(({k}) => {
    if (k === 'dash') return true;
    if ((k === 'requests' || k === 'log') && !hasMarketplace(plan.key, plan.features)) return false;
    return deskAllows(plan.mode, plan.tier, k, plan.features);
  });
}
