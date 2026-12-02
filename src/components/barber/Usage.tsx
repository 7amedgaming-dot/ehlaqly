'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import { MANAGE_ON_WEB, useNative } from '@/lib/useNative';

const n = (x: number) => x.toLocaleString(uiLocale());

/** Share of the plan used this month (0–100+), or null when the plan has no limit. */
export const usagePct = (used: number, limit: number | null) => (limit ? Math.round((used / limit) * 100) : null);

/**
 * «X من Y عميل الشهر ده» with a bar. From 80% a warning with an upgrade button; at 100% a stronger note
 * (new bookings wait for the barber and can't be accepted until the plan is upgraded or the month changes).
 * The limit comes from the plan in the database (my_shops). No limit («محل كبير»): the count only.
 */
export default function Usage({ used, limit, owner, onPlan }: { used: number; limit: number | null; owner: boolean; onPlan: () => void }) {
  const t = useT();
  const native = useNative();
  const pct = usagePct(used, limit);
  const level = pct == null ? 'none' : pct >= 100 ? 'full' : pct >= 80 ? 'warn' : 'ok';   // alerts at 80 / 90 / 100 % (R10.17)
  return (
    <div className="grid gap-2">
      <div className="usage" title={t('عملاء احلقلي الشهر ده')}>
        <span className="small">{limit ? t('{v0} من {v1} عميل الشهر ده', { v0: n(used), v1: n(limit) }) : t('{v0} عميل الشهر ده · من غير حد', { v0: n(used) })}</span>
        {limit ? <span className={`bar${level === 'full' ? ' full' : level === 'warn' ? ' warn' : ''}`}><i style={{ width: `${Math.min(100, pct!)}%` }} /></span> : null}
      </div>
      {limit && level === 'ok' ? <span className="muted small">{t('بيتحسب هنا بس الزباين اللي حجزوا من احلقلي واتقبلوا. الزبون اللي بيدخل من الشارع مش بيتحسب.')}</span> : null}
      {(level === 'warn' || level === 'full') && (
        <div className={`note ${level === 'full' ? 'busy' : 'warn'} usage-note`} role="status">
          <Icon name="alert" size={18} />
          <span className="grid gap-1">
            <b>{level === 'full' ? t('الباقة اتملت الشهر ده') : t('استهلكت {v0}% من عملاء باقتك', { v0: n(pct!) })}</b>
            <span className="small">{level === 'full'
              ? t('الحجوزات الجديدة بتستنى تأكيدك، ومش هتقدر تقبلها غير لما ترقّي الباقة أو يبدأ الشهر الجديد.')
              : t('فاضل {v0} عميل. رقّي باقتك قبل ما تتملى عشان الحجوزات متقفش.', { v0: n(Math.max(0, limit! - used)) })}</span>
            {owner && (native
              ? <span className="small muted">{MANAGE_ON_WEB}</span>
              : <button className="btn sm" style={{ justifySelf: 'start' }} onClick={onPlan}><Icon name="gift" size={16} />{t('رقّي الباقة')}</button>)}
          </span>
        </div>
      )}
    </div>
  );
}
