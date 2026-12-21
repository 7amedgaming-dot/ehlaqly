import { describe, expect, it } from 'vitest';
import { shouldShowPlayBanner } from './PlayBanner';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

describe('shouldShowPlayBanner', () => {
  it('shows in an Android browser', () => expect(shouldShowPlayBanner(ANDROID, false, null)).toBe(true));
  it('hides inside the Android app', () => expect(shouldShowPlayBanner(ANDROID, true, null)).toBe(false));
  it('hides after «اقفل» on this device', () => expect(shouldShowPlayBanner(ANDROID, false, '1')).toBe(false));
  it('shows on a computer (the Play page sends it to the phone)', () => expect(shouldShowPlayBanner(DESKTOP, false, null)).toBe(true));
  it('hides on iPhone and the iOS app', () => {
    expect(shouldShowPlayBanner(IPHONE, false, null)).toBe(false);
    expect(shouldShowPlayBanner(ANDROID + ' EhlaqlyIOS', false, null)).toBe(false);
  });
});
