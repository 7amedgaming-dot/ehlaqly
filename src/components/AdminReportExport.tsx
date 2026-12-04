'use client';

import { useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useT } from '@/components/PrefsProvider';
import { downloadCsv, downloadXls, toCsv } from '@/components/barber/acc-lib';
import { uiLocale } from '@/lib/i18n';

export type ReportSection = { title: string; headers: string[]; rows: (string | number)[][] };

export default function AdminReportExport({ title, period, file, sections }: {
  title: string; period: string; file: string; sections: ReportSection[];
}) {
  const t = useT();
  const [printing, setPrinting] = useState(false);
  const columns = [
    { key: 'section', label: t('القسم') },
    { key: 'item', label: t('البند') },
    { key: 'metric', label: t('المؤشر') },
    { key: 'value', label: t('القيمة') },
  ];
  const exportTable = (format: 'csv' | 'xml') => {
    const rows = [
      { section: title, item: '', metric: t('الفترة'), value: period },
      ...sections.flatMap(({ title, headers, rows }) => rows.flatMap(([item, ...values]) =>
        values.map((value, index) => ({ section: title, item, metric: headers[index + 1], value })))),
    ];
    if (format === 'csv') downloadCsv(`${file}.csv`, toCsv(rows, columns, { literalText: true }));
    else downloadXls(`${file}.xml`, rows, columns);
  };
  const print = () => {
    // Chrome and Safari can return from print() at different times. The browser
    // can keep the print tree until afterprint, including after cancellation.
    window.addEventListener('afterprint', () => setPrinting(false), { once: true });
    flushSync(() => setPrinting(true));
    window.print();
  };
  return (
    <>
      <div className="chips" role="group" aria-label={t('تصدير التقرير')}>
        <button type="button" className="btn sm ghost" onClick={() => exportTable('csv')}>CSV</button>
        <button type="button" className="btn sm ghost" onClick={() => exportTable('xml')}>Excel</button>
        <button type="button" className="btn sm ghost" disabled={printing} onClick={print}>{t('اطبع أو احفظ PDF')}</button>
      </div>
      {printing && createPortal(
        <article className="admin-report-print" dir={document.documentElement.dir || 'rtl'}>
          <h1>{title}</h1>
          <p>{period}</p>
          {sections.filter(({ rows }) => rows.length > 0).map(({ title, headers, rows }) => (
            <section key={title}>
              <h2>{title}</h2>
              <table>
                <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
                <tbody>{rows.map((row) => (
                  <tr key={row[0]}>{row.map((value, index) =>
                    <td key={headers[index]}>{typeof value === 'number' ? value.toLocaleString(uiLocale(), { maximumFractionDigits: 2 }) : value}</td>)}</tr>
                ))}</tbody>
              </table>
            </section>
          ))}
        </article>, document.body)}
    </>
  );
}
