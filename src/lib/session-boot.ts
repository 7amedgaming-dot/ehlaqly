/** Only audited public routes may render before local session restoration.
 * All private routes retain the existing boot gate and server/database authorization.
 */
export function canPaintBeforeSession(pathname: string | null): boolean {
  return pathname !== null && (
    pathname === '/' || pathname === '/login' || pathname === '/about' || pathname === '/app'
    || pathname === '/barbers' || pathname === '/explore' || pathname === '/terms' || pathname === '/privacy'
    || pathname.startsWith('/area/') || pathname.startsWith('/s/')
  );
}
