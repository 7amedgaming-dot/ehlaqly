import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ask, redact, splitFollowups, withoutModel } from './chat';
import { DEMO_SHOP, demoDb } from './demo';
import { engines, wakeEngines } from './engines';
import { period, runTool, toolSpecs, type Ctx } from './tools';

type Rpc = (fn: string, args: Record<string, unknown>) => unknown;
const calls: [string, Record<string, unknown>][] = [];
const ctx = (role: Ctx['role'], rpc: Rpc = () => null, more: Partial<Ctx> = {}): Ctx => ({
  role, today: '2026-12-24', perms: [], shop: role === 'barber' ? { id: 'shop-1', plan: 'pro' } : null, place: null, names: new Map(),
  db: { rpc: async (fn: string, args: Record<string, unknown> = {}) => {
    calls.push([fn, args]);
    const data = rpc(fn, args);
    return data instanceof Error ? { data: null, error: { code: (data as Error & { code?: string }).code ?? 'P0001', message: data.message } } : { data, error: null };
  } } as unknown as SupabaseClient, ...more,
});
const says = (content: string) => Response.json({ choices: [{ message: { role: 'assistant', content, reasoning: 'private' } }], usage: { total_tokens: 10 } });
const wants = (name: string, args: unknown) => Response.json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }], usage: { total_tokens: 5 } });
const q = (content: string) => [{ role: 'user' as const, content }];
/** Replies in order; keeps what each engine was sent. */
function models(...replies: (Response | Error)[]) {
  const sent: { url: string; body: { model: string; messages: { role: string; content: string | null }[]; tools?: unknown[] } }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    const r = replies.shift(); if (!r || r instanceof Error) throw r ?? new Error('no reply'); return r;
  }));
  return sent;
}

beforeEach(() => {
  calls.length = 0; wakeEngines(); vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const k of ['AI_MODELS', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'OLLAMA_URL']) vi.stubEnv(k, '');
  vi.stubEnv('GROQ_API_KEY', 'k');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('providers', () => {
  it('uses only providers with a key, in the configured order', () => {
    expect(engines('admin').map((e) => e.provider)).toEqual(['groq', 'groq', 'groq']);
    vi.stubEnv('GROQ_API_KEY', '');
    expect(engines('admin')).toEqual([]);
  });
  it('keeps shop and company numbers away from providers that may train on them', () => {
    vi.stubEnv('AI_MODELS', 'gemini:g,openrouter:x/y:free,groq:m'); vi.stubEnv('GEMINI_API_KEY', 'k'); vi.stubEnv('OPENROUTER_API_KEY', 'k');
    expect(engines('admin').map((e) => e.id)).toEqual(['groq:m']);
    expect(engines('barber').map((e) => e.id)).toEqual(['groq:m']);
    expect(engines('customer').map((e) => e.model)).toEqual(['g', 'x/y:free', 'm']);
  });
  it('moves to the next model when one is out of quota or down, and lets it rest', async () => {
    const sent = models(new Response('', { status: 429, headers: { 'retry-after': '120' } }), new Error('down'), says('أهلا'), says('تاني'));
    expect((await ask(ctx('customer'), q('ازيك'), ''))?.reply).toBe('أهلا');
    expect((await ask(ctx('customer'), q('ازيك'), ''))?.reply).toBe('تاني');
    expect(sent.map((s) => s.body.model)).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-20b']);
  });
  it('answers from the help guide, and says so, when no model can', async () => {
    vi.stubEnv('GROQ_API_KEY', '');
    const c = ctx('customer', (fn) => (fn === 'faq_list' ? [{ q_ar: 'إزاي ألغي حجزي؟', a_ar: 'من حجوزاتي.' }, { q_ar: 'حاجة تانية', a_ar: 'لا' }] : null));
    expect(await ask(c, q('عايز ألغي حجزي'), '')).toBeNull();
    expect((await withoutModel(c, 'عايز ألغي حجزي'))?.reply).toMatch(/مشغول[\s\S]*إزاي ألغي حجزي؟\nمن حجوزاتي\./);
    expect(await withoutModel(ctx('admin'), 'أي سؤال')).toBeNull();
  });
});

describe('conversation', () => {
  it('lets the model fetch data, then write the answer, with the real numbers beside it', async () => {
    const sent = models(wants('get_shop_sales', { from: '2026-12-01', to: '2026-12-24' }), says('مبيعاتك كويسة.\nاقتراحات: مين باع أكتر؟ | أعمل عرض؟'));
    const r = await ask(ctx('barber', () => ({ total: 1500, invoices: 10, average: 150 })), q('مبيعاتي؟'), '/barber');
    expect(calls).toEqual([['shop_sales_report', { p_shop: 'shop-1', p_from: '2026-12-01', p_to: '2026-12-24' }]]);
    expect(r).toMatchObject({ reply: 'مبيعاتك كويسة.', followups: ['مين باع أكتر؟', 'أعمل عرض؟'], tokens: 15, cards: [{ rows: [['الإجمالي', '1,500 ج'], ['الفواتير', '10'], ['متوسط الفاتورة', '150 ج']] }] });
    expect(sent[1].body.messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('1500') });
  });
  it('sends workers as aliases and puts the names back for the owner', async () => {
    const sent = models(wants('get_shop_profit', {}), says('STAFF_1 باع أكتر من STAFF_2.'));
    const r = await ask(ctx('barber', () => ({ summary: {}, by_barber: [{ barber: 'أحمد', total: 9 }, { barber: 'علي', total: 3 }], top_customers: [{ name: 'زبون سري', phone: '01012345678' }] })), q('مين أحسن؟'), '');
    expect(r?.reply).toBe('أحمد باع أكتر من علي.');
    expect(JSON.stringify(sent)).not.toMatch(/أحمد|زبون سري|01012345678/);
  });
  it('never sends customers in the queue or in debt to the model', async () => {
    const person = { name: 'زبون سري', phone: '01012345678' };
    for (const tool of ['get_shop_today', 'get_shop_debts']) {
      const sent = models(wants(tool, {}), says('تمام'));
      await ask(ctx('barber', () => ({ sales: {}, upcoming: [person], unbilled: [person], customers: [person], total: 5 })), q('؟'), '');
      expect(JSON.stringify(sent)).not.toMatch(/زبون سري|01012345678/);
    }
  });
  it('stops after four model calls', async () => {
    const again = () => wants('get_plans', {});
    const sent = models(again(), again(), again(), says('خلاص'));
    expect((await ask(ctx('admin', () => []), q('؟'), ''))?.reply).toBe('خلاص');
    expect(sent).toHaveLength(4);
    expect(sent[3].body.tools).toBeUndefined();
  });
  it('removes phones, cards and e-mails a person types, and keeps dates and amounts', () => {
    expect(redact('كلم 01012345678 أو 010 1234 5678 أو ٠١٠١٢٣٤٥٦٧٨ أو a@b.com كارت 4111 1111 1111 1111')).not.toMatch(/1234|1111|@/);
    expect(redact('من 2026-12-01 2026-12-24 مبلغ 15000')).toBe('من 2026-12-01 2026-12-24 مبلغ 15000');
  });
  it('sends the haircut words only with a question about hair, and keeps them for the next question', async () => {
    const noted = async (role: Ctx['role'], ...asked: string[]) => {
      const sent = models(says('رد'));
      await ask(ctx(role), asked.flatMap((x, i) => [...(i ? [{ role: 'assistant' as const, content: 'رد' }] : []), ...q(x)]), '');
      return sent[0].body.messages[0].content!.includes('متخترعش اسم قصّة');
    };
    for (const x of ['شعري خفيف من قدام ووشي مدور، أقول للحلاق يعمل إيه؟', 'إيه القصة اللي تليق عليا؟', 'عايز لو فيد', 'أظبط دقني إزاي؟', 'Which haircut suits a round face?']) expect(await noted('customer', x), x).toBe(true);
    expect(await noted('customer', 'شعري خفيف', 'طب والجوانب؟')).toBe(true);
    for (const x of ['مين فاتح دلوقتي؟', 'إيه أقل سعر قريب مني؟', 'الفيديو مش شغال', 'حجزي امتى؟']) expect(await noted('customer', x), x).toBe(false);
    expect(await noted('admin', 'كام محل بيعمل قص شعر؟')).toBe(false);
  });
  it('takes the suggestions off whole when the model writes «الاقتراحات:»', () => {
    expect(splitFollowups('أقل سعر 20 جنيه.\nالاقتراحات: كام محل قريب؟ | مين فاتح دلوقتي؟')).toEqual({ reply: 'أقل سعر 20 جنيه.', followups: ['كام محل قريب؟', 'مين فاتح دلوقتي؟'] });
  });
  it('reads the suggested questions only from the last line', () => {
    expect(splitFollowups('رد\n**اقتراحات:** أ؟ | ب؟')).toEqual({ reply: 'رد', followups: ['أ؟', 'ب؟'] });
    expect(splitFollowups('**مهم:** رد\nاقتراحات: سؤال قصير | ب؟')).toEqual({ reply: 'مهم: رد', followups: ['ب؟'] });
    expect(splitFollowups('رد\nاقتراحات: إيه أكتر سبب رفض الحجوزات؟ | ليه المبيعات قلت؟ | كام طلب عليه رد؟').followups).toEqual(['كام طلب عليه رد؟']);
    expect(splitFollowups('عندي اقتراحات: كتير\nوبعدين').followups).toEqual([]);
  });
});

describe('tools', () => {
  it('gives each role only its own tools, and an admin only what the permissions allow', () => {
    const names = (c: Ctx) => toolSpecs(c).map((t) => t.function.name);
    expect(names(ctx('customer'))).toEqual(['search_nearby_shops', 'get_shop_details', 'get_available_slots', 'get_my_bookings', 'search_help']);
    expect(names(ctx('admin', undefined, { perms: ['stats'] }))).not.toContain('get_financial_report');
    expect(names(ctx('admin', undefined, { perms: ['books'] }))).toEqual(['get_financial_report', 'get_plans']);
  });
  it('refuses a tool of another role even when the model names it, before any database call', async () => {
    for (const [c, name] of [[ctx('customer'), 'get_shop_profit'], [ctx('barber'), 'get_financial_report'], [ctx('admin', undefined, { perms: ['stats'] }), 'get_financial_report'], [ctx('customer'), 'constructor']] as const) {
      await expect(runTool(c, name, '{}')).rejects.toThrow('مش متاحة');
    }
    expect(calls).toEqual([]);
  });
  it('always uses the checked shop, never one the model names', async () => {
    await runTool(ctx('barber', () => ({})), 'get_shop_sales', JSON.stringify({ shop: 'other', p_shop: 'other' }));
    expect(calls[0][1].p_shop).toBe('shop-1');
  });
  it('passes on our own refusals but hides internal database errors', async () => {
    await expect(runTool(ctx('barber', () => new Error('مش مسموح.')), 'get_shop_profit', '{}')).rejects.toThrow('مش مسموح.');
    await expect(runTool(ctx('barber', () => Object.assign(new Error('relation x'), { code: '42P01' })), 'get_shop_profit', '{}')).rejects.toThrow('مش متاحة دلوقتي');
  });
  it('only prepares an expense: no database write', async () => {
    const o = { owner: true, categories: [{ key: 'rent', name: 'إيجار', active: true }, { key: 'power', name: 'كهربا ومية ونت', active: true }] };
    const r = await runTool(ctx('barber', () => o), 'add_expense', JSON.stringify({ category: 'كهرباء', amount: 500 }));
    expect(r.action).toEqual({ kind: 'expense', shop: 'shop-1', category: 'power', categoryName: 'كهربا ومية ونت', amount: 500, note: '' });
    expect(calls.map((x) => x[0])).toEqual(['acc_overview']);
    await expect(runTool(ctx('barber', () => ({ ...o, owner: false })), 'add_expense', '{"category":"كهرباء","amount":500}')).rejects.toThrow('صاحب المحل');
    await expect(runTool(ctx('barber', () => o), 'add_expense', '{"category":"كهرباء","amount":-5}')).rejects.toThrow('المبلغ');
    await expect(runTool(ctx('barber', () => o), 'add_expense', '{"category":"سفر","amount":5}')).rejects.toThrow('الأنواع: إيجار');
  });
  it('names the platform numbers so they cannot be read as a commission or as refusals only', async () => {
    const { data } = await runTool(ctx('admin', () => ({ platform_expected_egp: 250, rejected: 16, secret: 1, previous: { rejected: 2 } }), { perms: ['stats'] }), 'get_dashboard_summary', '{}');
    expect(data).toEqual({ subscription_invoices_not_paid_yet_egp: 250, app_bookings_refused_or_expired_without_reply: 16, previous: { app_bookings_refused_or_expired_without_reply: 2 } });
  });
  it('says what the reports cannot explain, and never sends a typed reason', async () => {
    const admin = (d: unknown) => ctx('admin', () => d, { perms: ['bookings.read', 'books'] });
    const bookings = await runTool(admin({ total: 114, by_status: { cancelled: 4, rejected: 1, expired: 15, no_show: 8 }, cancel_pct: 17.5, rows: [{ reason: 'زبون سري' }] }), 'get_bookings_report', '{}');
    expect(bookings.data).toMatchObject({ total: 114, note: expect.stringContaining('متخمنهاش') });
    expect(bookings.data).toMatchObject({ cancelled_rejected_or_expired_pct_of_all: 17.5 });
    expect(bookings.card?.rows).toEqual([['الكل', '114'], ['اتلغى', '4'], ['اترفض', '1'], ['ما اتردش عليه', '15'], ['مجاش', '8']]);
    expect(JSON.stringify(bookings)).not.toContain('زبون سري');
    const books = await runTool(admin({ revenue_egp: 0, invoices: 0 }), 'get_financial_report', '{}');
    expect(books.data).toMatchObject({ revenue_egp: 0, paid_subscription_invoices: 0, note: expect.stringContaining('مفيش محل دفع') });
  });
  it('says when the source of new shops was not recorded', async () => {
    const rows = [{ source: null, campaign: null, shops: 147 }, { source: 'fb', campaign: 'dec', shops: 3 }];
    const { data, card } = await runTool(ctx('admin', () => rows, { perms: ['stats'] }), 'get_signup_sources', '{}');
    expect(data).toEqual({ shops_with_known_source: 3, shops_with_no_recorded_source: 147, sources: [rows[1]] });
    expect(card?.rows).toEqual([['مصدرها متسجل', '3'], ['مصدرها مش متسجل', '147']]);
  });
  it('uses the location only when the person set one', async () => {
    await runTool(ctx('customer', () => ({ shops: [] })), 'search_nearby_shops', '{}');
    expect(calls[0][1]).toMatchObject({ p_lat: null, p_lng: null });
  });
  it('keeps the period sane', () => {
    const c = { today: '2026-12-24' };
    expect(period(c, {})).toEqual({ p_from: '2026-12-01', p_to: '2026-12-24' });
    expect(period(c, { from: '2026-11-01', to: '2026-11-30' })).toEqual({ p_from: '2026-11-01', p_to: '2026-11-30' });
    expect(period(c, { from: 'x', to: '2027-01-01' })).toEqual({ p_from: '2026-12-01', p_to: '2026-12-24' });
    expect(period(c, { from: '2020-01-01' }).p_from).toBe('2025-12-24');
  });
  it('calls only database functions that exist, with their real argument names', () => {
    const src = fs.readFileSync(path.resolve(__dirname, 'tools.ts'), 'utf8');
    const types = fs.readFileSync(path.resolve(__dirname, '../../database.types.ts'), 'utf8');
    const used = [...new Set([...src.matchAll(/rpc(?:<[^>]*>)?\(c, '(\w+)'/g)].map((m) => m[1]))];
    expect(used.length).toBeGreaterThan(15);
    for (const fn of used) expect(types, fn).toMatch(new RegExp(`^ {6}${fn}:`, 'm'));
  });
});

it('every barber tool works on the made-up shop, and only the public help and plans reach the database', async () => {
  const real = vi.fn(async () => ({ data: [], error: null }));
  const c = ctx('barber', undefined, { shop: DEMO_SHOP, db: demoDb({ rpc: real } as unknown as SupabaseClient) });
  for (const { function: { name } } of toolSpecs(c)) {
    const out = await runTool(c, name, JSON.stringify({ q: 'حجز', category: 'كهرباء', amount: 500 }));
    expect(JSON.stringify(out), name).not.toMatch(/NaN|undefined/);
  }
  expect(real.mock.calls.map((x: unknown[]) => x[0])).toEqual(['faq_list', 'plans_public']);
  const { card } = await runTool(c, 'get_shop_profit', '{}');
  expect(card!.rows.map(([, v]) => v)).not.toContain('0 ج');
});

describe('what the admin found while trying the other two', () => {
  it('never says an expense is saved while it waits for the press', async () => {
    models(wants('add_expense', { category: 'كهرباء', amount: 500 }), says('تم تسجيل مصروف كهرباء 500 جنيه.\nاقتراحات: كام مبيعاتي؟'));
    const r = await ask(ctx('barber', undefined, { shop: DEMO_SHOP, db: demoDb({} as SupabaseClient) }), q('سجل مصروف كهرباء 500 جنيه'), '');
    expect(r).toMatchObject({ reply: 'جهّزت المصروف، ولسه ما اتسجلش. راجعه ودوس «سجّل».', followups: [], actions: [{ amount: 500 }] });
  });
  it('answers «how do I» from the help, and leaves other questions alone', async () => {
    const faq = () => [{ q_ar: 'إزاي أحجز؟', a_ar: 'افتح المحل ودوس احجز دورك.' }];
    let sent = models(says('افتح المحل.'));
    await ask(ctx('customer', faq), q('إزاي أحجز ميعاد؟'), '');
    expect(sent[0].body.messages[0].content).toContain('دوس احجز دورك');
    sent = models(says('تمام.'));
    await ask(ctx('customer', faq), q('فاضل كام على دوري؟'), '');
    expect(sent[0].body.messages[0].content).not.toContain('دوس احجز دورك');
  });
  it('drops offers and questions no tool can answer', async () => {
    models(says('رد\nاقتراحات: تحب تعرف المواعيد؟ | كام حجز اتلغى الشهر ده؟ | إيه أكتر خدمة اتباعت؟'));
    expect((await ask(ctx('barber'), q('مبيعاتي؟'), ''))!.followups).toEqual(['إيه أكتر خدمة اتباعت؟']);
    models(says('رد\nاقتراحات: كام حجز اتلغى الشهر ده؟'));
    expect((await ask(ctx('admin'), q('الأداء؟'), ''))!.followups).toEqual(['كام حجز اتلغى الشهر ده؟']);
  });
});
