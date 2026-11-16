import Link from 'next/link';
import Icon from '@/components/Icon';

/** Arabic 404: a wrong or old link. */
export default function NotFound() {
  return (
    <main className="dash-inner" style={{ minHeight: '80dvh', display: 'grid', placeContent: 'center', gap: 14, textAlign: 'center', justifyItems: 'center' }}>
      <span className="who-ico"><Icon name="search" size={40} /></span>
      <h1 className="title big">الصفحة دي مش موجودة</h1>
      <p className="muted" style={{ margin: 0 }}>ممكن اللينك قديم أو فيه حرف غلط.</p>
      <Link className="btn lg" href="/" style={{ width: 'auto' }}><Icon name="home" size={20} />الصفحة الرئيسية</Link>
    </main>
  );
}
