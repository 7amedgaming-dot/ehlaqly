import { describe, expect, it } from 'vitest';
import { oauthFailureMessage } from './oauth-failure';

describe('OAuth callback failures', () => {
  it('does not describe a banned or deleted user as a cancelled login', () => {
    const message = 'الحساب ده مش متاح للدخول حاليًا. لو محتاج مساعدة كلّم الدعم.';
    expect(oauthFailureMessage('user_banned', null)).toBe(message);
    expect(oauthFailureMessage('access_denied', '403: User is banned')).toBe(message);
  });
  it('distinguishes actual denial, linked accounts, expired attempts and unavailable providers', () => {
    expect(oauthFailureMessage('access_denied', 'User cancelled')).toContain('اتلغى');
    expect(oauthFailureMessage('identity_already_exists', null)).toContain('متربط');
    expect(oauthFailureMessage('flow_state_expired', null)).toContain('انتهت');
    expect(oauthFailureMessage('provider_disabled', null)).toContain('مش متاح');
  });
  it('never displays arbitrary provider data or treats an unknown failure as user cancellation', () => {
    expect(oauthFailureMessage('server_error', 'private@example.test')).toBe('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
  });
});
