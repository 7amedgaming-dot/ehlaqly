import { describe, expect, it } from 'vitest';
// @ts-expect-error plain script, no types
import { findSecrets } from '../../android-app/scan-secrets.cjs';

const jwt = (role: string) => ['{"alg":"HS256"}', JSON.stringify({ iss: 'supabase', role }), 'signature-signature'].map((x) => Buffer.from(x).toString('base64url')).join('.');

describe('the Android build scan (L03-28)', () => {
  it('finds each kind of server secret inside binary text', () => {
    for (const s of [`-----BEGIN ${'PRIVATE'} KEY-----\n${'A'.repeat(40)}`, `sb_${'secret'}_${'a'.repeat(20)}`, `postgresql://${'user'}:${'pass1234'}@host/db`,
      `re_${'a1b2c3d4'}_${'x'.repeat(24)}`, `EAA${'b'.repeat(80)}`, jwt('service_role')]) expect(findSecrets(`\0\x01 ${s} \xff`)).toHaveLength(1);
  });
  it('lets public values through', () => {
    expect(findSecrets(`${jwt('anon')} sb_publishable_${'a'.repeat(20)} https://ehlaqly.com -----BEGIN PRIVATE KEY----- compare_values_are_not_a_resend_key_here`)).toEqual([]);
  });
});
