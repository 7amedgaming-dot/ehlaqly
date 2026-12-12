'use client';
import { useT } from '@/lib/prefs-context';
import AdminAccountDetail from '@/components/AdminAccountDetail';
import { Loading } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sb } from '@/lib/sb';
import { useAdmin, n, day } from './shared';

/* ============================================================ deleting a barber's or shop owner's account */
type OwnedShop = { id: string; name: string; is_verified: boolean; live_bookings: number; team: number; pending_invoices: number; paid_invoices: number; receipts: number };

type DeletionRequest = { id: string; name: string; phone: string | null; requested_at: string; delete_after?: string; reason?: string | null };

type Account = { id: string; name: string; phone: string | null; role: string; created_at: string; owns: OwnedShop[]; works_at: string[] };

type Deleted = { already: boolean; bookings_cancelled?: number; invoices_voided?: number; team_unlinked?: number; chairs_unlinked?: number; photosLeft?: boolean };

/**
 * Barbers and shop owners can't delete their own account; they ask, and the team deletes it here. The database
 * closes their shops (bookings cancelled and customers told, unpaid plan invoice voided, records kept) and the
 * server disables the login (/api/admin/delete-account).
 */
export function AdminAccounts({ canSuspend = false }: { canSuspend?: boolean }) {
  const tr = useT();
  const ok = useAdmin();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Account[] | null>(null);
  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const loadRequests = useCallback(() => call<DeletionRequest[]>('admin_deletion_requests').then(setRequests)
    .catch((e) => setMsg({ ok: false, text: (e as Error).message })), []);
  const [ask, setAsk] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    if (q.trim().length < 2) { setList(null); return Promise.resolve(); }
    return call<Account[]>('admin_accounts', { p_q: q }).then(setList).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [q]);
  useEffect(() => { if (!ok) return; const t = setTimeout(load, 300); return () => clearTimeout(t); }, [ok, load]);
  useEffect(() => { if (ok) void loadRequests(); }, [ok, loadRequests]);
  if (!ok) return ok === null ? <Loading /> : null;

  const erase = async (a: Account) => {
    setBusy(true); setMsg(null);
    try {
      const { data } = await sb().auth.getSession();
      if (!data.session) throw new Error('سجّل دخول تاني الأول.');
      const r = await fetch('/api/admin/delete-account', {
        method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: a.id }),
      });
      const j = (await r.json().catch(() => ({}))) as Deleted & { error?: string };
      if (!r.ok) throw new Error(j.error || 'مقدرناش نمسح الحساب. جرّب تاني.');
      const parts = j.already ? ['الحساب كان اتمسح قبل كده، والدخول اتقفل.'] : [
        `اتمسح حساب ${a.name}.`,
        j.bookings_cancelled ? `اتلغى ${n(j.bookings_cancelled)} حجز واتبلغ أصحابها.` : '',
        j.invoices_voided ? `اتلغت ${n(j.invoices_voided)} فاتورة اشتراك ما اتدفعتش.` : '',
        j.team_unlinked ? `اتفصل ${n(j.team_unlinked)} حلاق عن المحل واتبلغوا.` : '',
        j.chairs_unlinked ? `اتفصل عن ${n(j.chairs_unlinked)} كرسي في محلات تانية، وأصحابها اتبلغوا.` : '',
        j.photosLeft ? 'صور المحل ما اتمسحتش من التخزين (المحل مخفي، فمحدش هيشوفها). بلّغ المطوّر يمسحها.' : '',
      ];
      setMsg({ ok: true, text: parts.filter(Boolean).join(' ') });
      setAsk(null);
      await Promise.all([load(), loadRequests()]);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="users" size={22} />{tr('مسح حساب حلاق أو صاحب محل')}</h2>
      {requests.length > 0 && <section className="grid gap-2" aria-label={tr('طلبات مسح الحساب')}>
        <b>{tr('طلبات مسح الحساب')}</b>
        {requests.map((request) => <div className="between" key={request.id}>
          <span>{request.name || request.phone || tr('حلاق')} · {day(request.requested_at)}{request.delete_after ? ` · ${tr('بيتمسح لوحده يوم {date}', { date: day(request.delete_after) })}` : ''}{request.reason ? ` · ${request.reason}` : ''}</span>
          <button type="button" className="btn sm ghost" onClick={() => setQ(request.id)}>{tr('افتح الحساب')}</button>
        </div>)}
      </section>}
      <input className="input" placeholder={tr('اسم الحلاق أو رقمه')} aria-label={tr('اسم الحلاق أو رقمه')} value={q} onChange={(e) => setQ(e.target.value)} />
      {msg && <p className={`note ${msg.ok ? 'ok' : 'warn'}`} role="status"><span>{tr(msg.text)}</span></p>}
      {detail && <AdminAccountDetail id={detail} canSuspend={canSuspend} onClose={() => setDetail(null)} />}
      {list === null ? null : !list.length ? <span className="muted small">{tr('مفيش حلاق بالاسم أو الرقم ده.')}</span> : list.map((a) => (
        <div key={a.id} className="admin-shop">
          <div className="between">
            <b>{a.name || '—'}</b>
            <span className={`pill ${a.owns.length ? 'app' : 'off'}`}>{a.owns.length ? tr('صاحب محل') : tr('حلاق')}</span>
          </div>
          <span className="small muted">
            {a.phone ? <a className="num underline" dir="ltr" href={`tel:${a.phone}`}>{a.phone}</a> : tr('من غير رقم')} {tr('· من')} {day(a.created_at)}
          </span>
          {a.owns.map((s) => (
            <span key={s.id} className="small row"><Icon name="store" size={14} />
              {tr(s.name)}{s.is_verified ? '' : tr(' (مش مفعّل)')} · {n(s.live_bookings)} {tr('حجز شغال ·')} {n(s.team)} {tr('حلاق معاه ·')} {n(s.pending_invoices)} {tr('فاتورة اشتراك مستنية ·')} {n(s.receipts)} {tr('فاتورة كاشير')}
            </span>
          ))}
          {a.works_at.length > 0 && <span className="small row"><Icon name="chair" size={14} />{tr('بيشتغل في:')} {a.works_at.join('، ')}</span>}
          <button type="button" className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setDetail(a.id)}>{tr('التفاصيل')}</button>
          {ask === a.id ? (
            <div className="note busy" style={{ display: 'grid', gap: 10 }}>
              <span>{tr('متأكد إنك عايز تمسح حساب')} <b>{tr(a.name)}</b>{tr('؟ مينفعش يرجع.')}</span>
              <ul className="small" style={{ margin: 0, paddingInlineStart: 18, display: 'grid', gap: 4 }}>
                {a.owns.length > 0 && <>
                  <li>{a.owns.length > 1 ? tr('المحلات ({v0})', { v0: n(a.owns.length) }) : tr('المحل')} {tr('هيتقفل ويختفي من احلقلي للأبد.')}</li>
                  <li>{tr('الحجوزات الشغالة هتتلغي، وكل زبون هيوصله إشعار.')}</li>
                  <li>{tr('فاتورة الاشتراك اللي ما اتدفعتش هتتلغي. المدفوع وفواتير الكاشير بيفضلوا في السجل.')}</li>
                  <li>{tr('الحلاقين اللي معاه هيتفصلوا عن المحل (حساباتهم بتفضل) ويتبلغوا.')}</li>
                </>}
                {a.works_at.length > 0 && <li>{tr('هيتفصل عن كرسيه في المحلات التانية، وأصحابها هيتبلغوا.')}</li>}
                <li>{tr('اسمه ورقمه وبياناته بتتمسح، والدخول بيتقفل. الرقم يقدر يعمل حساب جديد بعد كده.')}</li>
              </ul>
              <div className="actions two">
                <button className="btn danger" disabled={busy} onClick={() => erase(a)}>{busy ? tr('بنمسح...') : tr('أيوه، امسح الحساب')}</button>
                <button className="btn ghost" disabled={busy} onClick={() => setAsk(null)}>{tr('لا، رجوع')}</button>
              </div>
            </div>
          ) : (
            <div className="chips">
              <button className="btn sm ghost danger" onClick={() => { setAsk(a.id); setMsg(null); }}><Icon name="trash" size={14} />{tr('امسح الحساب')}</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
