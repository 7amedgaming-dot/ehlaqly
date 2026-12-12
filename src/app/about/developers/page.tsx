'use client';

import Link from 'next/link';
import CustomerShell from '@/components/CustomerShell';
import HomeLogo from '@/components/HomeLogo';
import { useOptionalSession } from '@/lib/session';

const developers = [
  { name: 'Muhammed Maher', handle: 'mmaher32', recognition: 'Special Recognition & Appreciation', thanks: 'A very special thank you for your dedication, technical contributions and valuable support in bringing Ehlaqly to life.' },
  { name: 'Mahmoud Hamed', handle: 'qpMAHMOUDqp', recognition: '', thanks: 'Our sincere appreciation for your valuable contributions, dedication and support throughout our development journey.' },
  { name: 'Omar Hesham', handle: 'Omarhisham2004', recognition: '', thanks: 'A heartfelt thank you for your contributions, commitment and teamwork.' },
];

export default function DevelopersPage() {
  const me = useOptionalSession()?.me;
  const content = <article className="c-pad grid gap-3" lang="en" dir="ltr">
    <Link href="/about" className="link-btn">Back to About Ehlaqly</Link>
    <h1 className="title">Developers &amp; Contributors</h1>
    <p>Behind Ehlaqly — the vision, passion and people behind our journey.</p>
    <section className="card grid gap-2">
      <h2 className="h3">Founder &amp; Owner</h2>
      <h3 className="h3">Mohamed Hamed</h3>
      <p>Founder &amp; Owner of Ehlaqly<br />Founder &amp; CEO of MEDIA ZONE<br />Social Media Specialist</p>
      <p className="small">Helping Brands Scale &amp; Grow.</p>
    </section>
    <h2 className="h3">Development Team</h2>
    {developers.map(person => <section className="card grid gap-2" key={person.handle}>
      {person.recognition && <strong className="small">{person.recognition}</strong>}
      <h3 className="h3">{person.name}</h3>
      <a className="underline small" href={`https://github.com/${person.handle}`} target="_blank" rel="noopener noreferrer">@{person.handle}</a>
      <p className="small">{person.thanks}</p>
    </section>)}
    <h2 className="h3">Companies Behind Ehlaqly</h2>
    <section className="card grid gap-2">
      <h3 className="h3">MEDIA ZONE</h3>
      <strong>Your Marketing Partner</strong>
      <p className="small">Digital marketing and creative solutions agency established in 2024, based in Dokki, Cairo, Egypt. Marketing partner of Ehlaqly.</p>
      <p className="small">Founder &amp; CEO: Mohamed Hamed</p>
      <a className="underline small" href="https://wa.me/201141036287" target="_blank" rel="noopener noreferrer">WhatsApp: +20 114 103 6287</a>
      <a className="underline small" href="https://mediazone.site.je/" target="_blank" rel="noopener noreferrer">Website</a>
      <a className="underline small" href="https://www.facebook.com/share/1covAsYb9Z/" target="_blank" rel="noopener noreferrer">Facebook</a>
      <a className="underline small" href="https://mediazone-ebon.vercel.app/#/store" target="_blank" rel="noopener noreferrer">Online Store</a>
    </section>
    <section className="card grid gap-2">
      <h3 className="h3">PRIME ZONE</h3>
      <p className="small">Contributing business entity.</p>
    </section>
    <section className="card grid gap-2">
      <h2 className="h3">A Special Thank You</h2>
      <p>To everyone who contributed their time, knowledge, creativity and effort to Ehlaqly — thank you. Every contribution matters. Every effort is appreciated.</p>
      <strong>One Vision. One Team. One Journey.</strong>
      <p className="small">Built with passion. Designed for people. Made in Egypt.</p>
    </section>
  </article>;
  if (me?.role !== 'barber') return <CustomerShell>{content}</CustomerShell>;
  return <div className="dash">
    <header className="dash-top"><div className="dash-inner dash-head"><HomeLogo sub="Ehlaqly" /></div></header>
    <main id="main" tabIndex={-1} className="dash-inner dash-body">{content}</main>
  </div>;
}
