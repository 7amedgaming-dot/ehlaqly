'use client';
import { useEffect, useState } from 'react';
import { canSpeak, setSoundOn, speak } from '@/lib/speak';

/** "🔊 اسمع" — reads the screen's key sentence aloud. Pressing it also turns on spoken alerts. */
export default function SpeakButton({ text, label = 'اسمع' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(canSpeak()), []);
  if (!ok) return null;
  return (
    <button type="button" className="speak" onClick={() => { setSoundOn(true); speak(text); }} aria-label={`${label}: ${text}`}>
      <span aria-hidden="true">🔊</span>{label}
    </button>
  );
}
