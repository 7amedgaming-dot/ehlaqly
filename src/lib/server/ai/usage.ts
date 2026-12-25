import 'server-only';
import type { AiRole } from '@/lib/ai';
import { admin } from '../otp';

/** One question on the admin's daily count (ai_daily): no question, answer or account. A failed count never stops an answer. */
export async function countQuestion(role: AiRole, result: 'saved' | 'model' | 'backup' | 'failed' | 'limit', engine = '', tokens = 0): Promise<void> {
  try {
    const { error } = await admin().rpc('ai_count', { p_role: role, p_result: result, p_engine: engine, p_tokens: tokens });
    if (error) console.error('ai count unavailable', error.code);
  } catch { console.error('ai count unavailable'); }
}
