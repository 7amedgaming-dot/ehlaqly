'use client';
/**
 * Shared building blocks (master plan R3.4, R3.9, R3.10). They only put names on the classes that
 * globals.css already styles (.btn, .card, .field, .empty, .empty-ico, .err), so a screen that switches
 * to them looks exactly as before, and the accessibility bits (role, aria-busy, labels) come for free.
 * Text props are Arabic, like t(): each one is translated here.
 */
import Link from 'next/link';
import { cloneElement, isValidElement, useId, type ButtonHTMLAttributes, type ComponentProps, type HTMLAttributes, type ReactElement, type ReactNode } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';

type Variant = 'primary' | 'ghost' | 'danger' | 'ok' | 'light';
type Size = 'sm' | 'md' | 'lg' | 'xl';

/** The class list of a button: `btn` plus its variant and size. */
export const btnClass = (variant: Variant = 'primary', size: Size = 'md', extra?: string) =>
  ['btn', variant !== 'primary' && variant, size !== 'md' && size, extra].filter(Boolean).join(' ');

type BtnProps = { variant?: Variant; size?: Size; icon?: string; busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>;

/** A button. `busy` disables it and tells screen readers it is working. */
export function Button({ variant, size, icon, busy, className, children, type = 'button', disabled, ...rest }: BtnProps) {
  return (
    <button {...rest} type={type} className={btnClass(variant, size, className)} disabled={disabled || busy} aria-busy={busy || undefined}>
      {icon && <Icon name={icon} size={size === 'sm' ? 18 : 20} />}{children}
    </button>
  );
}

/** A link that looks like a button. */
export function LinkButton({ variant, size, icon, className, children, ...rest }: { variant?: Variant; size?: Size; icon?: string } & ComponentProps<typeof Link>) {
  return <Link {...rest} className={btnClass(variant, size, className)}>{icon && <Icon name={icon} size={size === 'sm' ? 18 : 20} />}{children}</Link>;
}

/** A surface card. */
export function Card({ className, children, ...rest }: { className?: string; children?: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={className ? `card ${className}` : 'card'}>{children}</div>;
}

/**
 * A labelled form control. The label, hint and error are tied to the control (htmlFor, aria-describedby,
 * aria-invalid), so a screen reader reads them with it.
 *   <Field label="اسم المحل" hint="زي ما الزباين بيعرفوه"><input className="input" … /></Field>
 */
export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactElement; className?: string }) {
  const t = useT();
  const id = useId();
  const own = isValidElement<{ id?: string }>(children) ? children.props.id : undefined;
  const ctl = own ?? `f${id}`;
  const desc = [hint && `${ctl}-h`, error && `${ctl}-e`].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, { id: ctl, 'aria-describedby': desc, 'aria-invalid': error ? true : undefined })
    : children;
  return (
    <div className={className ? `field ${className}` : 'field'}>
      <label htmlFor={ctl}>{typeof label === 'string' ? t(label) : label}</label>
      {control}
      {hint && <span id={`${ctl}-h`} className="small muted">{typeof hint === 'string' ? t(hint) : hint}</span>}
      {error && <p id={`${ctl}-e`} className="err" role="alert">{t(error)}</p>}
    </div>
  );
}

/** "Loading …" placeholder: announced politely, shimmers (globals.css). */
export function Loading({ label = 'بنحمّل...', small }: { label?: string; small?: boolean }) {
  const t = useT();
  return <div className={small ? 'empty small' : 'empty'} role="status" aria-live="polite" aria-busy="true">{t(label)}</div>;
}

/** Nothing to show yet: an icon, a line and, optionally, what to do next. */
export function EmptyState({ icon = 'info', title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  const t = useT();
  return (
    <div className="empty-ico" role="status">
      <Icon name={icon} size={40} />
      <span>{t(title)}</span>
      {children}
      {action}
    </div>
  );
}

/** Something failed: the message and a retry button when there is something to retry. */
export function ErrorState({ message = 'حصلت مشكلة. جرّب تاني.', onRetry }: { message?: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div className="empty" role="alert">
      <span className="err">{t(message)}</span>
      {onRetry && <Button variant="ghost" size="sm" onClick={onRetry}>{t('جرّب تاني')}</Button>}
    </div>
  );
}
