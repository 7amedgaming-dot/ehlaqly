import type { Tone } from './prefs';

/** Notes per tone: [start s, frequency Hz, length s]. «جرس» is the ring the desk always had. */
export const TONE_NOTES: Record<Tone, [number, number, number][]> = {
  bell: [[0, 880, 0.15], [0.25, 880, 0.15], [0.5, 880, 0.15]],
  chime: [[0, 660, 0.3], [0.3, 990, 0.45]],
  beep: [[0, 1000, 0.2]],
};

/**
 * Plays a tone with the Web Audio API (no sound files to download). Browsers block sound until the
 * page was tapped once; then this does nothing, quietly.
 */
export function playTone(tone: Tone) {
  try {
    const ctx = new AudioContext();
    for (const [at, hz, len] of TONE_NOTES[tone] ?? TONE_NOTES.bell) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = tone === 'beep' ? 'square' : 'sine';
      o.frequency.value = hz;
      const t0 = ctx.currentTime + at;
      g.gain.setValueAtTime(tone === 'beep' ? 0.08 : 0.15, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + len);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + len);
    }
    setTimeout(() => { void ctx.close().catch(() => {}); }, 1500);
  } catch { /* sound blocked until the page is tapped once */ }
}
