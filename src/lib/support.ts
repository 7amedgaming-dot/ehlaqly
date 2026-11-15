/**
 * احلقلي support contacts. Set NEXT_PUBLIC_SUPPORT_WHATSAPP (e.g. 2010xxxxxxxx) and NEXT_PUBLIC_SUPPORT_EMAIL.
 * Until they are set, pages say support is coming and show no made-up contact.
 */
export const SUPPORT = {
  whatsapp: process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP?.replace(/\D/g, '') || null,
  email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || null,
};
export const hasSupport = !!(SUPPORT.whatsapp || SUPPORT.email);
