import { aiFlag, type AiReply, type AiRole, type AiTurn } from '@/lib/ai';
import { userClient } from '@/app/api/booking-chat/user';
import { requestUser } from '@/lib/server/accounts';
import { allow, giveBack } from '@/lib/server/otp';
import { ask, redact, withoutModel } from '@/lib/server/ai/chat';
import { DEMO_SHOP, demoDb } from '@/lib/server/ai/demo';
import { savedAnswer } from '@/lib/server/ai/saved';
import { countQuestion } from '@/lib/server/ai/usage';
import type { Ctx } from '@/lib/server/ai/tools';

/**
 * Ehlaqly AI. { role, shop?, chat?, page?, place?, preview?, messages } → AiReply + the id of the saved chat.
 * The role the browser asks for is only a request: the database says who the caller is, and every tool runs with
 * their own sign-in. `preview`: an admin tries the barber's or the customer's assistant from the admin preview, under
 * the ai_admin switch; the barber's figures are a made-up shop and nothing is saved. Off until the admin turns on the role's switch (ai_admin, ai_barber, ai_customer).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ROLES: AiRole[] = ['admin', 'barber', 'customer'];
/** Questions a day that need the model, for a barber or a customer (owner 2026-12-25). Ready answers are not counted, and the admin has no limit. */
const PER_DAY = 3;
/** Model questions a day from all barbers and customers together: the free quota is shared by everyone. */
const siteDaily = () => Number(process.env.AI_GLOBAL_DAILY) || 300;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const BUSY = 'حمادة مشغول دلوقتي. جرّب كمان شوية.';
const no = (error: string, status: number) => Response.json({ error }, { status });

function readTurns(x: unknown): AiTurn[] | null {
  if (!Array.isArray(x)) return null;
  const turns = x.slice(-8).flatMap((m): AiTurn[] => {
    const content = typeof m?.content === 'string' ? m.content.trim() : '';
    return content && (m.role === 'user' || m.role === 'assistant') ? [{ role: m.role, content: content.slice(0, m.role === 'user' ? 600 : 1200) }] : [];
  });
  return turns.at(-1)?.role === 'user' ? turns : null;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { role?: AiRole; shop?: string; chat?: unknown; preview?: boolean; page?: string; place?: { lat?: number; lng?: number }; messages?: unknown };
  const role = body?.role, turns = readTurns(body?.messages);
  if (!role || !ROLES.includes(role) || !turns) return no('اكتب سؤالك الأول.', 400);

  const [me, caller] = await Promise.all([requestUser(req).catch(() => null), userClient(req).catch(() => null)]);
  if (!me || !caller || me.anonymous) return no('لازم تسجل دخول الأول.', 401);
  const { db, uid } = caller;
  const preview = body.preview === true && role !== 'admin', gate: AiRole = preview ? 'admin' : role;

  const flags = await db.rpc('app_flags');
  if (flags.error) return no(BUSY, 503);
  if (!flags.data?.[aiFlag(gate)]?.on) return no('حمادة مش متاح دلوقتي.', 403);

  let perms: string[] = [], shop: Ctx['shop'] = null;
  if (gate === 'admin') {
    const { data } = await db.rpc('platform_me');
    if (!data?.role || !data.aal_ok) return no('مش مسموح.', 403);
    if (preview) shop = role === 'barber' ? DEMO_SHOP : null; else perms = data.perms ?? [];
  } else if (role === 'barber') {
    const { data } = await db.rpc('my_shops');
    const mine = (Array.isArray(data) ? data : []).find((s: { id: string }) => s.id === body.shop);
    if (!mine) return no('مش مسموح.', 403);
    shop = { id: mine.id, plan: mine.plan_name ?? null };
  }

  const free = gate === 'admin';
  if (!free && !(await allow(`ai-min:${uid}`, 60, 20))) return no('استنى دقيقة وكمّل أسئلتك.', 429);

  const { lat, lng } = body.place ?? {};
  const c: Ctx = {
    db: preview && role === 'barber' ? demoDb(db) : db, role, perms, shop, names: new Map(),
    today: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }),
    place: role === 'customer' && Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat!, lng: lng! } : null,
  };
  const page = !preview && typeof body.page === 'string' && /^[/\w#%-]{1,80}$/.test(body.page) ? body.page : '';

  const started = Date.now(), question = turns.at(-1)!.content;
  const ready = savedAnswer(role, question);
  // the day is part of the key, so the count starts again at midnight in Cairo
  const day = `ai-day:${uid}:${c.today}`;
  if (!ready && !free && !(await allow(day, 90_000, PER_DAY))) {
    void countQuestion(gate, 'limit');
    return no('خلصت أسئلتك الـ3 النهارده، ومقدرش أساعدك في السؤال ده دلوقتي. كمّل بعد الساعة 12 بالليل. الأسئلة المعروفة عن احلقلي لسه بجاوب عليها.', 429);
  }
  const answer = !ready && (free || (await allow('ai-site', 86_400, siteDaily()))) ? await ask(c, turns, page) : null;
  if (!ready && !answer && !free) await giveBack(day);   // the model did not answer: the question is not counted
  // no question, answer or account in the log
  console.log('ai chat', role, answer?.engine ?? (ready ? 'saved' : 'none'), `${answer?.tokens ?? 0} tokens`, `${Date.now() - started} ms`, answer?.tools.join(',') || '-');
  const reply = ready ?? answer ?? (await withoutModel(c, question));
  // an admin trying the other two is counted as the admin
  void countQuestion(gate, ready ? 'saved' : answer ? 'model' : reply ? 'backup' : 'failed', answer?.engine, answer?.tokens);
  if (!reply) return no(BUSY, 503);
  const { reply: text, cards, links, actions, followups } = reply;
  const mark = ready ? { saved: true as const } : {};
  if (preview) return Response.json({ reply: text, cards, links, actions, followups, ...mark } satisfies AiReply, { headers: { 'Cache-Control': 'no-store' } });
  // saved without the phone numbers and cards we strip, and without the button that changes data: an old chat must not offer it again
  const from = typeof body.chat === 'string' && UUID.test(body.chat) ? body.chat : null;
  const saved = await db.rpc('ai_chat_save', { p_chat: from, p_role: role, p_shop: shop?.id ?? null, p_question: redact(question),
    p_answer: { reply: text, cards, links, actions: [], followups } satisfies AiReply });
  if (saved.error) console.error('ai chat not saved', saved.error.code);
  return Response.json({ reply: text, cards, links, actions, followups, ...mark, chat: (saved.data as string | null) ?? from } satisfies AiReply & { chat: string | null }, { headers: { 'Cache-Control': 'no-store' } });
}
