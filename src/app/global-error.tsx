'use client';

/** Last-resort screen when the whole app fails to load (outside the normal layout). */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, minHeight: '100dvh', display: 'grid', placeContent: 'center', gap: 14, textAlign: 'center', fontFamily: 'Segoe UI, Tahoma, sans-serif', background: '#F5F1EA', color: '#1D1B18', padding: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>حصلت مشكلة في احلقلي</h1>
        <p style={{ margin: 0, color: '#6E675D' }}>جرّب تاني بعد شوية.</p>
        <button onClick={reset} style={{ justifySelf: 'center', border: 0, borderRadius: 12, padding: '12px 22px', background: '#1E5A4E', color: '#fff', fontSize: 16, fontWeight: 700 }}>جرّب تاني</button>
      </body>
    </html>
  );
}
