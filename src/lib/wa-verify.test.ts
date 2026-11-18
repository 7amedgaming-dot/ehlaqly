import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { codeHash, extractCode, incomingMessages, messageText, signatureOk, tokenOk } from './server/wa-verify';

describe('WhatsApp message check: helpers', () => {
  it('finds the 6-digit code in the pre-typed message, Arabic digits too', () => {
    expect(extractCode(messageText('048213'))).toBe('048213');
    expect(extractCode('كود تأكيد احلقلي: ٠٤٨٢١٣')).toBe('048213');
    expect(extractCode('hello 12345 world')).toBeNull();
    expect(extractCode('1234567')).toBeNull();
  });

  it('accepts only bodies signed with the app secret', () => {
    const body = JSON.stringify({ a: 1 });
    const sig = 'sha256=' + createHmac('sha256', 'app-secret').update(body).digest('hex');
    expect(signatureOk(body, sig, 'app-secret')).toBe(true);
    expect(signatureOk(body + ' ', sig, 'app-secret')).toBe(false);
    expect(signatureOk(body, sig, 'other-secret')).toBe(false);
    expect(signatureOk(body, null, 'app-secret')).toBe(false);
    expect(signatureOk(body, 'sha256=zz', 'app-secret')).toBe(false);
  });

  it('reads the sender and text from Meta webhook payloads', () => {
    const payload = { entry: [{ changes: [{ value: { messages: [
      { from: '201055380055', type: 'text', text: { body: 'كود تأكيد احلقلي: 123456' } },
      { from: '201000000000', type: 'image' },
    ] } }] }] };
    expect(incomingMessages(payload)).toEqual([{ phone: '+201055380055', text: 'كود تأكيد احلقلي: 123456' }]);
    expect(incomingMessages({})).toEqual([]);
  });

  it('a code only matches its own phone and purpose', () => {
    const h = codeHash('+201011111111', 'signup', '123456', 's');
    expect(codeHash('+201011111111', 'signup', '123456', 's')).toBe(h);
    expect(codeHash('+201022222222', 'signup', '123456', 's')).not.toBe(h);
    expect(codeHash('+201011111111', 'reset', '123456', 's')).not.toBe(h);
  });
});

describe('WhatsApp webhook handshake token', () => {
  it('matches only the exact token; empty setting or missing token never matches', () => {
    expect(tokenOk('secret-token-123', 'secret-token-123')).toBe(true);
    expect(tokenOk('secret-token-12', 'secret-token-123')).toBe(false);
    expect(tokenOk(null, 'secret-token-123')).toBe(false);
    expect(tokenOk('', '')).toBe(false);
    expect(tokenOk('anything', '')).toBe(false);
  });
});
