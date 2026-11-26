import { onlyDigits } from '@/lib/format';
/**
 * احلقلي support contacts (public on purpose). NEXT_PUBLIC_SUPPORT_WHATSAPP / NEXT_PUBLIC_SUPPORT_EMAIL
 * override them if set.
 */
export const SUPPORT = {
  whatsapp: onlyDigits(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '201141036287') || null,
  email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'ehlaqly.eg@gmail.com',
};
export const hasSupport = !!(SUPPORT.whatsapp || SUPPORT.email);

/** احلقلي's social pages (public). NEXT_PUBLIC_FACEBOOK_URL / NEXT_PUBLIC_INSTAGRAM_URL override them; empty = hidden. */
export const SOCIAL = {
  facebook: process.env.NEXT_PUBLIC_FACEBOOK_URL || 'https://www.facebook.com/profile.php?id=61596800304758',
  instagram: process.env.NEXT_PUBLIC_INSTAGRAM_URL || 'https://www.instagram.com/ehlaqly.eg/',
};
