import 'server-only';
/**
 * The answer when a database lookup a route depends on fails. Never answer «wrong code» / «wrong password» /
 * «free number» on a database error: the person would act on something that isn't true. Logged for the team.
 */
export const DB_DOWN = 'مقدرناش نوصل للسيرفر دلوقتي. جرّب تاني بعد شوية.';

export function dbDown(where: string) {
  console.error(`${where}: database lookup failed`);
  return Response.json({ error: DB_DOWN }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
