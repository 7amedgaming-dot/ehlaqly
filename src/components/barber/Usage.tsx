'use client';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import { MANAGE_ON_WEB, useNative } from '@/lib/useNative';

const n = (x: number) => x.toLocaleString('ar-EG');

/** Share of the plan used this month (0–100+), or null when the plan has no limit. */
export const usagePct = (used: number, limit: number | null) => (limit ? Math.round((used / limit) * 100) : null);

/**
 * «X من Y عميل الشهر ده» with a bar. From 70% a warning with an upgrade button; at 100% a stronger note
 * (new bookings wait for the barber and can't be accepted until the plan is upgraded or the month changes).
 * The limit comes from the plan in the database (my_shops). No limit («محل كبير»): the count only.
 */
export default function Usage({ used, limit, owner, onPlan }: { used: number; limit: number | null; owner: boolean; onPlan: () => void }) {
  const translate = useT();
  const t = useT();
  const native = useNative();
  const pct = usagePct(used, limit);
  const level = pct == null ? 'none' : pct >= 100 ? 'full' : pct >= 70 ? 'warn' : 'ok';
  return (
    <div className="grid gap-2">
      <div className="usage" title={translate('عملاء احلقلي الشهر ده')}>
        <span className="small">{limit ? `${n(used)} من ${n(limit)} عميل الشهر ده` : `${n(used)} عميل الشهر ده · من غير حد`}</span>
        {limit ? <span className={`bar${level === 'full' ? ' full' : level === 'warn' ? ' warn' : ''}`}><i style={{ width: `${Math.min(100, pct!)}%` }} /></span> : null}
      </div>
      <span className="muted small">{t('العداد بيحسب زباين حجوزات احلقلي بعد ما تقبلها.')}</span>
      {(level === 'warn' || level === 'full') && (
        <div className={`note ${level === 'full' ? 'busy' : 'warn'} usage-note`} role="status">
          <Icon name="alert" size={18} />
          <span className="grid gap-1">
            <b>{level === 'full' ? 'الباقة اتملت الشهر ده' : `استهلكت ${n(pct!)}% من عملاء باقتك`}</b>
            <span className="small">{level === 'full'
              ? 'الحجوزات الجديدة بتستنى تأكيدك، ومش هتقدر تقبلها غير لما ترقّي الباقة أو يبدأ الشهر الجديد.'
              : `فاضل ${n(Math.max(0, limit! - used))} عميل. رقّي باقتك قبل ما تتملى عشان الحجوزات متقفش.`}</span>
            {owner && (native
              ? <span className="small muted">{MANAGE_ON_WEB}</span>
              : <button className="btn sm" style={{ justifySelf: 'start' }} onClick={onPlan}><Icon name="gift" size={16} />{translate('رقّي الباقة')}</button>)}
          </span>
        </div>
      )}
    </div>
  );
}
