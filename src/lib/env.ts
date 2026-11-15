/**
 * True only when the app should talk to the real database: the Supabase URL and public key are set
 * AND NEXT_PUBLIC_EHLAQLY_LIVE=1. The extra switch lets the keys sit in the project settings while the
 * live screens are still being finished, without breaking the current sign-in.
 * Kept separate so pages can check it without loading the Supabase library.
 */
export const isLive = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.NEXT_PUBLIC_EHLAQLY_LIVE === '1',
);
