import { aiFlag, type AiReply, type AiRole, type AiTurn } from '@/lib/ai';
import { userClient } from '@/app/api/booking-chat/user';
import { requestUser } from '@/lib/server/accounts';
import { allow } from '@/lib/server/otp';
import { ask, withoutModel } from '@/lib/server/ai/chat';
import type { Ctx } from '@/lib/server/ai/tools';

/**
 * Ehlaqly AI. { role, shop?, page?, place?, messages } → AiReply.
 * The role the browser asks for is only a request: the database says who the caller is, and every tool runs with
 * their own sign-in. Off until the admin turns on the role's switch (ai_admin, ai_barber, ai_customer).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ROLES: AiRole[] = ['admin', 'barber', 'customer'];
const PER_DAY: Record<AiRole, number> = { admin: 100, barber: 30, customer: 15 };
/** Questions a day for the whole site: the free quota is shared by everyone. */
const siteDaily = () => Number(process.env.AI_GLOBAL_DAILY) || 300;
const BUSY = 'المساعد الذكي مشغول دلوقتي. جرّب كمان شوية.';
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
  const body = (await req.json().catch(() => ({}))) as { role?: AiRole; shop?: string; page?: string; place?: { lat?: number; lng?: number }; messages?: unknown };
  const role = body?.role, turns = readTurns(body?.messages);
  if (!role || !ROLES.includes(role) || !turns) return no('اكتب سؤالك الأول.', 400);

  const [me, caller] = await Promise.all([requestUser(req).catch(() => null), userClient(req).catch(() => null)]);
  if (!me || !caller || me.anonymous) return no('لازم تسجل دخول الأول.', 401);
  const { db, uid } = caller;

  const flags = await db.rpc('app_flags');
  if (flags.error) return no(BUSY, 503);
  if (!flags.data?.[aiFlag(role)]?.on) return no('المساعد الذكي مش متاح دلوقتي.', 403);

  let perms: string[] = [], shop: Ctx['shop'] = null;
  if (role === 'admin') {
    const { data } = await db.rpc('platform_me');
    if (!data?.role || !data.aal_ok) return no('مش مسموح.', 403);
    perms = data.perms ?? [];
  } else if (role === 'barber') {
    const { data } = await db.rpc('my_shops');
    const mine = (Array.isArray(data) ? data : []).find((s: { id: string }) => s.id === body.shop);
    if (!mine) return no('مش مسموح.', 403);
    shop = { id: mine.id, plan: mine.plan_name ?? null };
  }

  if (!(await allow(`ai-min:${uid}`, 60, 8))) return no('استنى دقيقة وكمّل أسئلتك.', 429);
  if (!(await allow(`ai-day:${uid}`, 86_400, PER_DAY[role]))) return no('وصلت لحد الأسئلة النهارده. كمّل بكرة.', 429);

  const { lat, lng } = body.place ?? {};
  const c: Ctx = {
    db, role, perms, shop, names: new Map(),
    today: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }),
    place: role === 'customer' && Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat!, lng: lng! } : null,
  };
  const page = typeof body.page === 'string' && /^[/\w#%-]{1,80}$/.test(body.page) ? body.page : '';

  const started = Date.now();
  const answer = (await allow('ai-site', 86_400, siteDaily())) ? await ask(c, turns, page) : null;
  // no question, answer or account in the log
  console.log('ai chat', role, answer?.engine ?? 'none', `${answer?.tokens ?? 0} tokens`, `${Date.now() - started} ms`, answer?.tools.join(',') || '-');
  const reply = answer ?? (await withoutModel(c, turns.at(-1)!.content));
  if (!reply) return no(BUSY, 503);
  const { reply: text, cards, links, actions, followups } = reply;
  return Response.json({ reply: text, cards, links, actions, followups } satisfies AiReply, { headers: { 'Cache-Control': 'no-store' } });
}
