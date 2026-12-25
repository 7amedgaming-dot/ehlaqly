import { execSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { SAVED } from './saved-answers';
import { plain, savedAnswer } from './saved';

const asks = (role: 'barber' | 'customer') => SAVED[role].flatMap((s) => s[0].split('|').map((q) => [q, s] as const));

describe('saved answers', () => {
  it('has more than 500 different questions, and each one finds its own answer', () => {
    const all = new Set([...asks('barber'), ...asks('customer')].map(([q]) => plain(q)));
    console.info('saved questions', all.size, 'barber', asks('barber').length, 'customer', asks('customer').length, 'answers', new Set([...SAVED.barber, ...SAVED.customer]).size);
    expect(all.size).toBeGreaterThan(500);
    for (const role of ['barber', 'customer'] as const) {
      expect(new Set(asks(role).map(([q]) => plain(q))).size).toBe(asks(role).length);   // no question twice
      const wrong = asks(role).filter(([q, s]) => savedAnswer(role, `${q}؟`)?.reply !== s[1]).map(([q]) => q);
      expect(wrong).toEqual([]);
    }
  });
  it('names only buttons and pages the app or its guide has', () => {
    const app = execSync('git grep -h -o -E "[^<>]*" -- src/components src/app src/lib scripts/guide/content.cjs ":!src/lib/server/ai"', { maxBuffer: 1e8 }).toString();
    const names = new Set([...SAVED.barber, ...SAVED.customer].flatMap((s) => [...s[1].matchAll(/«([^»]+)»/g)].map((m) => m[1])));
    expect([...names].filter((n) => !app.includes(n))).toEqual([]);
  });
  it.each([
    ['customer', 'لو سمحت ازاي ألغي حجزي', 'إلغاء'], ['customer', 'يا حمادة هو الحجز ببلاش؟', 'ببلاش'], ['customer', 'عاوز ألغي الحجز', 'إلغاء'],
    ['customer', 'إزاي أحجز ميعاد؟', 'احجز دورك دلوقتي'], ['customer', 'الكود مش بيوصلي', 'واتساب شغال'], ['customer', 'إزاي أقيّم المحل؟', 'السابقة'],
    ['barber', 'إزاي أدفع اشتراكي؟', 'الاشتراك'], ['barber', 'ازاي اضيف خدمه جديده', 'الخدمات'], ['barber', 'هل فيه عمولة على الحجوزات؟', 'مفيش عمولة'], ['barber', 'ازاي اطبع الفاتوره', 'PDF'],
  ] as const)('%s: «%s» finds the right one', (role, q, part) => expect(savedAnswer(role, q)?.reply).toContain(part));
  it.each([
    ['customer', 'رشحلي حلاق قريب وسعره كويس'], ['customer', 'فاضل كام على دوري؟'], ['customer', 'مين أرخص حلاق في مدينة نصر؟'], ['customer', 'فيه ميعاد فاضي بكرة الساعة 6 عند صالون النجوم؟'],
    ['customer', 'إيه القصة اللي تليق على وشي المدور؟'], ['customer', 'هل المحل نضيف'], ['customer', 'طب وبكام؟'], ['customer', 'مش فاهم'], ['customer', 'حجزي امتى؟'], ['customer', 'مينفعش ألغي الحجز ليه؟'],
    ['customer', 'ليه مش عارف الغي الحجز'], ['customer', 'بكام الحلاقة عند صالون النجوم؟'],
    ['barber', 'اعملي تقرير مبيعات الشهر'], ['barber', 'مين أكتر عامل حقق مبيعات؟'], ['barber', 'إزاي أزوّد أرباحي؟'], ['barber', 'صافي ربحي كام الشهر ده؟'], ['barber', 'سجل مصروف كهرباء 500 جنيه'],
    ['barber', 'كام زبون جه النهارده؟'], ['barber', 'إيه المنتجات اللي قربت تخلص؟'], ['barber', 'اقترح عليا عرض لرمضان'], ['barber', 'مين من العمال عليه سلفة؟'], ['barber', 'مصاريف الشهر ده كام'],
    ['barber', 'عندي كام طلب دلوقتي'], ['barber', 'قارن الشهر ده بالشهر اللي فات'], ['barber', 'الدور فيه كام واحد'], ['barber', 'مبيعات احمد كام'],
      ['barber', 'مبيعات النهارده كام'], ['barber', 'مرتب احمد كام'], ['barber', 'اشتراكي بيخلص امتى'], ['barber', 'مين عليه اجل'], ['barber', 'كام زبون في الدور'], ['barber', 'إيه رأيك أزود الأسعار؟'], ['customer', 'كام واحد قدامي'], ['customer', 'محلات مفتوحة دلوقتي'],
      ['barber', 'ضيف منتج جل 50 جنيه'], ['barber', 'الغي حجز محمد'], ['customer', 'حلاق فاتح دلوقتي'], ['customer', 'فين حلاق أطفال في المعادي؟'],
  ] as const)('%s: «%s» goes to the model', (role, q) => expect(savedAnswer(role, q)?.reply ?? null).toBeNull());
  it('has none for the admin', () => expect(savedAnswer('admin', 'شكرا')).toBeNull());
});
