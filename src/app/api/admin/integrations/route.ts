import { NextRequest } from 'next/server';
import { engines } from '@/lib/server/ai/engines';

/**
 * Admin 4.0 (4.4أ): the state of what احلقلي runs on. The database decides who may ask (admin_system_status), and its
 * numbers come with the answer. GitHub is read from the public repo without a key and kept 10 minutes (60 reads an hour
 * per address). Keys are reported as there / not there only: a key that is there is not a service that works.
 */
export const dynamic = 'force-dynamic';

const REPO = 'https://api.github.com/repos/7amedgaming-dot/ehlaqly';

/** null = could not be read. `read_at` is GitHub's own answer time, so a kept answer shows its real age. */
async function github<T>(path: string): Promise<{ data: T; read_at: string | null } | null> {
  try {
    const r = await fetch(REPO + path, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000), next: { revalidate: 600 } });
    if (!r.ok) { console.error('github status failed:', r.status); return null; }
    const date = Date.parse(r.headers.get('date') ?? '');
    return { data: (await r.json()) as T, read_at: Number.isNaN(date) ? null : new Date(date).toISOString() };
  } catch { console.error('github status failed: network'); return null; }
}

async function lastRun(workflow: string) {
  const r = await github<{ workflow_runs?: { conclusion: string | null; updated_at: string; html_url: string }[] }>(
    `/actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=1`);
  const run = r?.data.workflow_runs?.[0];
  return r && run ? { ok: run.conclusion === 'success', at: run.updated_at, url: run.html_url, read_at: r.read_at } : null;
}

export async function GET(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!url || !anon) return Response.json({ error: 'الأرقام مش متاحة دلوقتي.' }, { status: 503 });
  const res = await fetch(`${url}/rest/v1/rpc/admin_system_status`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    cache: 'no-store', signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) {
    const e = (await res?.json().catch(() => null)) as { code?: string } | null;
    if (res?.status === 401 || e?.code === 'P0001' || e?.code === '42501') return Response.json({ error: 'مش مسموح.' }, { status: 403 });
    console.error('admin system status failed:', res?.status ?? 'network');
    return Response.json({ error: 'الأرقام مش متاحة دلوقتي.' }, { status: 503 });
  }
  const db = await res.json();

  const sha = /^[0-9a-f]{40}$/.exec(process.env.RAILWAY_GIT_COMMIT_SHA ?? '')?.[0];
  const [ci, uptime, backup, pulls, ahead] = await Promise.all([
    lastRun('ci.yml'), lastRun('uptime.yml'), lastRun('backup.yml'),
    github<unknown[]>('/pulls?state=open&per_page=100'),
    sha ? github<{ ahead_by: number }>(`/compare/${sha}...main?per_page=1`) : null,
  ]);
  const has = (...names: string[]) => names.every((x) => !!process.env[x]);
  return Response.json({
    db,
    github: { ci, uptime, backup, open_prs: Array.isArray(pulls?.data) ? pulls.data.length : null },
    site: { sha: sha ?? null, behind: ahead?.data.ahead_by ?? null },
    keys: {
      mail: has('RESEND_API_KEY') || has('SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'), beon: has('BEON_API_KEY'), push: has('VAPID_PRIVATE_KEY', 'NEXT_PUBLIC_VAPID_PUBLIC_KEY'),
      firebase: has('FIREBASE_SERVICE_ACCOUNT'), ai: engines('admin').length > 0, google_maps: has('GOOGLE_MAPS_API_KEY'),
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
