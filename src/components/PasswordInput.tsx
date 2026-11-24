'use client';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';

/** A password field with an eye button to show or hide it. `show` can be shared by several fields. */
export default function PasswordInput({ id, value, onChange, show, onToggle, autoComplete, invalid, describedBy }: {
  id: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void;
  autoComplete: 'current-password' | 'new-password'; invalid?: boolean; describedBy?: string;
}) {
  const t = useT();
  return (
    <div className="pw-field">
      <input id={id} className="input big" dir="ltr" type={show ? 'text' : 'password'} value={value}
        onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} maxLength={72}
        aria-invalid={invalid || undefined} aria-describedby={describedBy} />
      <button type="button" className="pw-eye" onClick={onToggle} aria-label={show ? t('خبّي كلمة السر') : t('اظهر كلمة السر')} aria-pressed={show}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={20} />
      </button>
    </div>
  );
}
