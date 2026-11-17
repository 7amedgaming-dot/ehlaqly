/**
 * احلقلي support contacts (public on purpose). NEXT_PUBLIC_SUPPORT_WHATSAPP / NEXT_PUBLIC_SUPPORT_EMAIL
 * override them if set.
 */
export const SUPPORT = {
  whatsapp: (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '201141036287').replace(/\D/g, '') || null,
  email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'ehlaqly.eg@gmail.com',
};
export const hasSupport = !!(SUPPORT.whatsapp || SUPPORT.email);
