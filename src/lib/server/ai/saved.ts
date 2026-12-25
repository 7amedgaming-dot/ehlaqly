import 'server-only';
import type { AiReply, AiRole } from '@/lib/ai';
import { SAVED, type Saved } from './saved-answers';

/** Words that do not change what is asked. Everything else counts, so one new word sends the question to the model. */
const FILLER = new Set('يا حماده لو سمحت من فضلك ممكن عايز عاوز عايزه محتاج انا انت هو هي في علي عن ده دي دا بقي طب طيب هل اقدر ينفع قولي بس كده يعني عشان اللي جدا اوي خالص بتاع بتاعي بتاعت بتاعتي عند عندي لي ليا انه ان حاجه اعرف'.split(' '));

export const plain = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Said two ways, asked once. Written after stem(). */
const SAME: Record<string, string> = { حجوز: 'حجز', مواعيد: 'ميعاد', اسعار: 'سعر', محلات: 'محل', عمال: 'عامل', كراسي: 'كرسي', فواتير: 'فاتور', مصاريف: 'مصروف', اكونت: 'حساب', باسورد: 'سر', مرور: 'سر', ناس: 'نسيت', تليفون: 'رقم', نمره: 'رقم', احذف: 'امسح', حذف: 'امسح', اشيل: 'امسح', اعدل: 'اغير', تعديل: 'اغير', تغيير: 'اغير', غير: 'اغير', الغاء: 'الغ', اصطي: 'حلاق', اسط: 'حلاق', صالون: 'محل', وقت: 'ميعاد', موعد: 'ميعاد', مجاش: 'موصلش', وصلش: 'موصلش', مجان: 'ببلاش', فري: 'ببلاش', زبائن: 'زباين', عملاء: 'زباين', عميل: 'زبون', موظف: 'عامل', ابلكيشن: 'تطبيق', برنامج: 'تطبيق' };
/** «الحجز», «حجزي» and «الحجوزات» are one word here. Short words stay as they are. */
function stem(w: string): string {
  let x = w.replace(/^(?:وال|بال|لل|ال)(?=.{3})/, '');
  x = x.replace(/(?:ها|هم|ات|ين|ي|ه)$/, (e) => (x.length - e.length >= 3 ? '' : e));
  x = SAME[x] ?? x;
  return x.replace(/^[اتي](?=.{3})/, '');
}
const words = (s: string) => {
  const all = plain(s).split(' ').filter(Boolean), kept = all.filter((w) => !FILLER.has(w));
  return [...new Set((kept.length ? kept : all).map(stem))];
};

/** «ليه مش عارف ألغي» is not «إزاي ألغي»: both sides say no, or neither does. */
const saysNo = (s: string) => /(?:^| )(?:مش|مفيش|لسه|م\S{2,}ش)(?= |$)/.test(s);

type Entry = { saved: Saved; asks: { ws: string[]; no: boolean }[] };
function index(list: Saved[]) {
  const entries: Entry[] = list.map((saved) => ({ saved, asks: saved[0].split('|').map((q) => ({ ws: words(q), no: saysNo(plain(q)) })) }));
  const seen = new Map<string, number>(), exact = new Map<string, Saved>();
  for (const e of entries) for (const w of new Set(e.asks.flatMap((a) => a.ws))) seen.set(w, (seen.get(w) ?? 0) + 1);
  for (const s of list) for (const q of s[0].split('|')) exact.set(plain(q), s);
  /** A rare word says more about the question than «ازاي»; one we never wrote says the most. */
  const weigh = (ws: string[]) => ws.reduce((n, w) => n + 1 + Math.log(list.length / (seen.get(w) ?? 1)), 0);
  const heaviest = (ws: string[]) => ws.reduce((a, b) => (weigh([b]) > weigh([a]) ? b : a));
  return { entries, exact, weigh, heaviest };
}
const INDEX = { barber: index(SAVED.barber), customer: index(SAVED.customer) };

/** «مبيعاتي كام النهارده»: a figure that changes, so only a tool can answer. */
const LIVE = /(?:كام|قد ايه|مين).*(?:النهارده|امبارح|الشهر|الاسبوع|السنه|دلوقتي)|(?:النهارده|امبارح|الشهر|الاسبوع|السنه|دلوقتي).*(?:كام|قد ايه|مين)/;

const CLOSE = 0.7, LEAD = 0.08;   // how alike the question must be, and how far ahead of the next answer

/** The ready answer to this question, or null: then the model thinks about it. */
export function savedAnswer(role: AiRole, question: string): AiReply | null {
  if (role === 'admin') return null;
  const { entries, exact, weigh, heaviest } = INDEX[role];
  let hit = exact.get(plain(question));
  if (!hit) {
    const said = plain(question), q = words(question), mine = weigh(q), no = saysNo(said);
    if (!q.length || LIVE.test(said)) return null;
    const ranked = entries.map(({ saved, asks }) => ({ saved, score: Math.max(...asks.map(({ ws, no: other }) =>
      // the word that matters most must be on both sides: «المحل فين» is not «رقم المحل فين»
      (no !== other || !q.includes(heaviest(ws)) || !ws.includes(heaviest(q)) ? 0 : (2 * weigh(ws.filter((w) => q.includes(w)))) / (mine + weigh(ws))))) }))
      .sort((a, b) => b.score - a.score);
    if (ranked[0].score >= CLOSE && ranked[0].score - ranked[1].score >= LEAD) hit = ranked[0].saved;
  }
  if (!hit) return null;
  const at = SAVED[role].indexOf(hit), next = [1, 2].map((n) => SAVED[role][at + n]).filter(Boolean);
  return { reply: hit[1], cards: [], links: hit[2] ? [hit[2]] : [], actions: [], followups: next.map((s) => `${s[0].split('|')[0]}؟`) };
}
