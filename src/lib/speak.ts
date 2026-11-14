/**
 * Read text aloud in Arabic (browser speech). Helps customers who can't read:
 * every important screen has a "اسمع" button, and big alerts are spoken automatically
 * once the user has turned sound on.
 */
const SOUND_KEY = 'ehlaqly:sound';

export function canSpeak() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function soundOn() {
  try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; }
}
export function setSoundOn(v: boolean) {
  try { localStorage.setItem(SOUND_KEY, v ? '1' : '0'); } catch { /* ignore */ }
}

export function speak(text: string) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/~/g, 'حوالي ').replace(/ د\b/g, ' دقيقة').replace(/ج\.م/g, 'جنيه'));
  u.lang = 'ar-EG';
  const voice = synth.getVoices().find((v) => v.lang.startsWith('ar'));
  if (voice) u.voice = voice;
  u.rate = 0.95;
  synth.speak(u);
}
