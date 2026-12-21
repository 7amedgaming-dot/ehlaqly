'use client';
// Admin 2.0 §10 / §21: edit the CRM WhatsApp templates and the support desk's ready replies.
// The list is saved whole; the length and permission rules live in admin_crm_templates_save / admin_support_canned_save.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { call } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import { askConfirm } from './Dialogs';
import Icon from './Icon';

type Item = { key: string; title: string; text: string };
type Kind = 'crm' | 'support';
const MAX: Record<Kind, { items: number; text: number }> = { crm: { items: 30, text: 700 }, support: { items: 40, text: 1500 } };
const fetchItems = (kind: Kind) => kind === 'crm' ? call<Item[]>('admin_crm_templates') : call<Item[]>('admin_support_canned');
const saveItems = (kind: Kind, items: Item[]) =>
  kind === 'crm' ? call('admin_crm_templates_save', { p_templates: items }) : call('admin_support_canned_save', { p_items: items });

export default function AdminTemplates({ kind }: { kind: Kind }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="chip" onClick={() => setOpen(true)}><Icon name="edit" size={14} />{t(kind === 'crm' ? 'عدّل رسايل واتساب' : 'عدّل الردود الجاهزة')}</button>
    {open && createPortal(<Editor kind={kind} onClose={() => setOpen(false)} />, document.body)}
  </>;
}

function Editor({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const t = useT();
  const [items, setItems] = useState<Item[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const title = t(kind === 'crm' ? 'رسايل واتساب جاهزة' : 'الردود الجاهزة');
  useEffect(() => { void fetchItems(kind).then(setItems).catch((e) => setMsg({ ok: false, t: (e as Error).message })); }, [kind]);
  const close = useCallback(async () => {
    if (busy) return;
    if (dirty && !(await askConfirm(t('فيه تعديلات لسه ما اتحفظتش. تقفل من غير حفظ؟'), { ok: t('اقفل من غير حفظ') }))) return;
    onClose();
  }, [busy, dirty, onClose, t]);
  useEffect(() => {
    // An open confirm sheet owns Escape. Otherwise stop the event here: the same key press would reach the sheet it opens and close it.
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.ask[role="alertdialog"]')) return;
      e.stopPropagation(); void close();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [close]);
  const change = (next: Item[]) => { setItems(next); setDirty(true); setMsg(null); };
  const edit = (key: string, part: Partial<Item>) => change(items!.map((x) => (x.key === key ? { ...x, ...part } : x)));
  const save = async () => {
    const clean = items!.map((x) => ({ key: x.key, title: x.title.trim(), text: x.text.trim() }));
    setBusy(true); setMsg(null);
    try { await saveItems(kind, clean); setItems(clean); setDirty(false); setMsg({ ok: true, t: t('اتحفظ.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="sheet-back drawer-back" onClick={() => void close()}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="between"><h2 className="h3">{title}</h2>
          <button type="button" className="btn sm ghost" onClick={() => void close()} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        {kind === 'crm' && <p className="small muted">{t('اكتب {a} مكان اسم صاحب المحل، و{b} مكان اسم المحل، وهيتبدلوا لوحدهم.', { a: '{name}', b: '{shop}' })}</p>}
        {!items ? !msg && <Loading /> : <>
          <fieldset disabled={busy} className="grid gap-3" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            {items.map((x) => <div key={x.key} role="group" aria-label={x.title || t('رسالة جديدة')} className="grid gap-2">
              <div className="row">
                <input className="input sm" style={{ flex: 1, minWidth: 0 }} maxLength={40} value={x.title} placeholder={t('اسم الرسالة')} aria-label={t('اسم الرسالة')} onChange={(e) => edit(x.key, { title: e.target.value })} />
                <button type="button" className="btn sm ghost" disabled={items.length === 1} aria-label={t('امسح «{name}»', { name: x.title || t('رسالة جديدة') })}
                  onClick={() => change(items.filter((y) => y.key !== x.key))}><Icon name="trash" size={16} /></button>
              </div>
              <textarea className="input" rows={3} maxLength={MAX[kind].text} value={x.text} placeholder={t('نص الرسالة')} aria-label={t('نص الرسالة')} onChange={(e) => edit(x.key, { text: e.target.value })} />
            </div>)}
            <button type="button" className="btn sm ghost" disabled={items.length >= MAX[kind].items}
              onClick={() => change([...items, { key: crypto.randomUUID().slice(0, 8), title: '', text: '' }])}><Icon name="plus" size={16} />{t('ضيف رسالة')}</button>
          </fieldset>
          <button type="button" className="btn" disabled={busy || !dirty} onClick={() => void save()}>{t('احفظ')}</button>
        </>}
        {msg && <p className={msg.ok ? 'note' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{msg.t}</span></p>}
      </aside>
    </div>
  );
}
