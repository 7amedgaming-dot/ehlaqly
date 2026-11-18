/**
 * The site's public address. Set NEXT_PUBLIC_SITE_URL when the site moves (Railway, own domain);
 * links, QR codes, the sitemap and push messages follow it.
 */
export const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://ehlaqly.vercel.app').replace(/\/+$/, '');
