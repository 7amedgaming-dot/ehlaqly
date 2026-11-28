import Icon from '@/components/Icon';

export default function ContactIconLink({ href, icon, label, external }: {
  href: string; icon: 'whatsapp' | 'mail' | 'facebook' | 'instagram'; label: string; external?: boolean;
}) {
  return <a className="contact-icon-link" href={href} aria-label={label}
    target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}>
    <span className="icon-btn"><Icon name={icon} size={24} /></span><span>{label}</span>
  </a>;
}
