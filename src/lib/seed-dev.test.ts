import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const script = readFileSync('scripts/seed-dev.cjs', 'utf8');
const staging = 'https://skqqziqnfvfwjjdbqavc.supabase.co';

// Run the real CLI entry point with in-memory configuration and no network or disk writes.
function run(url: string, ...args: string[]) {
  const fetch = vi.fn(() => new Promise(() => {}));
  const appendFileSync = vi.fn();
  const config = `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_ANON_KEY=test\nSUPABASE_SERVICE_ROLE_KEY=test`;
  const exit = new Error('exit');
  try {
    runInNewContext(script, {
      __dirname: '.', fetch, console: { error: vi.fn() },
      process: { argv: ['node', 'seed-dev.cjs', ...args], exit: () => { throw exit; } },
      require: (name: string) => {
        if (name === 'crypto') return {};
        if (name === 'fs') return { readFileSync: () => config, appendFileSync };
        if (name === 'path') return { join: () => '.env.local' };
        throw new Error('Unexpected dependency');
      },
    });
  } catch (error) {
    if (error !== exit) throw error;
  }
  expect(appendFileSync).not.toHaveBeenCalled();
  return fetch;
}

it('rejects implicit targets, invalid flags and unconfirmed removal before any request', () => {
  for (const args of [[], ['--remove'], ['--staging', '--remove'], ['--staging', '--typo'], ['--staging', '--staging']]) {
    expect(run(staging, ...args)).not.toHaveBeenCalled();
  }
});

it('refuses other projects for both creation and confirmed removal', () => {
  for (const url of ['', 'https://other.supabase.co', staging + '.invalid', staging + '/path']) {
    expect(run(url, '--staging')).not.toHaveBeenCalled();
    expect(run(url, '--staging', '--remove', '--confirm-removal')).not.toHaveBeenCalled();
  }
});

it('only starts the initial inventory on the pinned staging origin without redirects', () => {
  for (const args of [['--staging'], ['--staging', '--remove', '--confirm-removal']]) {
    const request = run(staging + '/', ...args);
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(staging + '/auth/v1/admin/users?page=1&per_page=200',
      expect.objectContaining({ method: 'GET', redirect: 'error' }));
  }
});
