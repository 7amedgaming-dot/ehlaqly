/**
 * Simple («مبسّط») and full («كامل») desk (Ehlaqly 2.0 decisions 11, 12, 31). Display only: the plan, the role
 * and the database rules decide what may open; this only decides what shows first and which words are used.
 */
import type { DeskView } from './prefs';

export type View = 'easy' | 'full';

/** The person's choice, else the shop's default (new shops start simple: migration 319). */
export const resolveView = (pref: DeskView, shopDefault: string | null | undefined): View =>
  pref === 'easy' || pref === 'full' ? pref : shopDefault === 'full' ? 'full' : 'easy';

/** «المزيد» sections a simple desk shows straight away; the rest are one tap away («كل الأقسام»). */
export const EASY_SECTIONS: readonly string[] = ['dash', 'requests', 'log', 'pos', 'queue', 'stats', 'invoices', 'services', 'shop'];

export const splitSections = <T extends { k: string }>(items: T[], view: View) =>
  view === 'full' ? { first: items, rest: [] as T[] } : {
    first: items.filter((m) => EASY_SECTIONS.includes(m.k)),
    rest: items.filter((m) => !EASY_SECTIONS.includes(m.k)),
  };

/** Words that change with the view (decision 31): plain in simple, the accountant's words in full. */
const TERMS = {
  sales: ['اللي اتباع', 'المبيعات (بعد الخصم والمرتجع)'],
  cogs: ['تمن المنتجات اللي اتباعت', 'تكلفة البضاعة المباعة'],
  services_cost: ['تمن خامات الخدمات', 'تكلفة الخدمات'],
  gross: ['الكسب قبل المصاريف', 'مجمل الربح'],
  expenses: ['المصاريف', 'المصروفات التشغيلية'],
  expenses_pending: ['مصاريف شهرية مستنية مراجعتك', 'مصروفات دورية تحت المراجعة'],
  staff: ['الحلاقين (قبض وسلف)', 'الأجور والسلف'],
  net: ['اللي كسبته بجد', 'صافي الربح'],
  received: ['الفلوس اللي دخلت فعلًا', 'المتحصلات الفعلية'],
  debts: ['آجل لسه على الزباين', 'الذمم المدينة (آجل)'],
  tips: ['بقشيش (برا الحساب)', 'إكراميات (خارج الإيراد)'],
  money: ['الخزنة', 'الخزينة والحسابات'],
} as const;
export type Term = keyof typeof TERMS;

export const term = (view: View, k: Term) => TERMS[k][view === 'easy' ? 0 : 1];
