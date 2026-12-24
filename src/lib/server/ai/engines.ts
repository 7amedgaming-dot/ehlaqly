import 'server-only';
import type { AiRole } from '@/lib/ai';

/**
 * The free model providers. All five speak the OpenAI chat format, so one function calls any of them.
 * AI_MODELS is the order to try ("provider:model,provider:model"); a provider with no key is skipped, so with no
 * key at all the assistant is off. Limits, prices and privacy terms: «Ehlaqly AI.md».
 */
export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type Msg = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
export type ToolSpec = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } };
type Engine = { id: string; provider: string; model: string; url: string; key: string };

const DEFAULT_MODELS = 'groq:openai/gpt-oss-120b,groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-20b,cloudflare:@cf/mistralai/mistral-small-3.1-24b-instruct';
/** Their free plans may keep or train on what they are sent: they never get the admin's or a shop's numbers. */
const CUSTOMER_ONLY = ['gemini', 'openrouter'];

function endpoint(provider: string): { url: string; key: string } | null {
  const e = process.env;
  const at = (url: string, key: string | undefined) => (key ? { url: `${url}/chat/completions`, key } : null);
  switch (provider) {
    case 'groq': return at('https://api.groq.com/openai/v1', e.GROQ_API_KEY);
    case 'cloudflare': return e.CLOUDFLARE_ACCOUNT_ID ? at(`https://api.cloudflare.com/client/v4/accounts/${e.CLOUDFLARE_ACCOUNT_ID}/ai/v1`, e.CLOUDFLARE_AI_TOKEN) : null;
    case 'gemini': return at('https://generativelanguage.googleapis.com/v1beta/openai', e.GEMINI_API_KEY);
    case 'openrouter': return at('https://openrouter.ai/api/v1', e.OPENROUTER_API_KEY);
    case 'ollama': return e.OLLAMA_URL ? at(`${e.OLLAMA_URL.replace(/\/$/, '')}/v1`, 'ollama') : null;
    default: return null;
  }
}

export function engines(role: AiRole): Engine[] {
  return (process.env.AI_MODELS || DEFAULT_MODELS).split(',').flatMap((x) => {
    const id = x.trim(), cut = id.indexOf(':');   // a model name may hold ':' too (OpenRouter's «…:free»)
    const provider = id.slice(0, cut), model = id.slice(cut + 1);
    if (role !== 'customer' && CUSTOMER_ONLY.includes(provider)) return [];
    const to = cut > 0 && model ? endpoint(provider) : null;
    return to ? [{ id, provider, model, ...to }] : [];
  });
}

/** Engines that just refused, and until when. shortcut: per server process, move to the database if Railway ever runs two. */
const resting = new Map<string, number>();
export const wakeEngines = () => resting.clear();

export type Answer = { message: Msg; engine: string; tokens: number };

/** Asks the first engine that answers. null = none could (no key, quota used up, or all down). */
export async function complete(role: AiRole, messages: Msg[], tools: ToolSpec[]): Promise<Answer | null> {
  for (const en of engines(role)) {
    if ((resting.get(en.id) ?? 0) > Date.now()) continue;
    const rest = (sec: number) => resting.set(en.id, Date.now() + sec * 1000);
    let r: Response;
    try {
      r = await fetch(en.url, {
        method: 'POST', signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${en.key}` },
        body: JSON.stringify({
          model: en.model, messages, temperature: 0.3, max_tokens: 1200,
          ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
          ...(en.model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
          ...(en.provider === 'openrouter' ? { provider: { data_collection: 'deny' } } : {}),
        }),
      });
      if (!r.ok) {
        // the status only: an error body can repeat the question
        console.error('ai engine refused', en.id, r.status);
        if (r.status === 429) rest(Math.min(Number(r.headers.get('retry-after')) || 60, 3600));
        else if (r.status === 401 || r.status === 403) rest(600);
        else if (r.status >= 500) rest(30);
        continue;
      }
      const j = (await r.json()) as { choices?: { message?: Partial<Msg> }[]; usage?: { total_tokens?: number } };
      const m = j.choices?.[0]?.message;
      const calls = m?.tool_calls?.length ? m.tool_calls : undefined;
      if (!calls && !m?.content?.trim()) { console.error('ai engine empty answer', en.id); continue; }
      // only the standard fields go back: another engine may refuse one provider's extras
      return { engine: en.id, tokens: j.usage?.total_tokens ?? 0, message: { role: 'assistant', content: m?.content ?? '', ...(calls ? { tool_calls: calls } : {}) } };
    } catch { console.error('ai engine down', en.id); rest(30); }
  }
  return null;
}
