/**
 * Error reports go to Sentry (a third party): strip phone numbers, e-mails and sign-in tokens first.
 * Works on the whole event as JSON, so messages, URLs, breadcrumbs and extra data are all covered.
 */
const PHONE = /(?<!\d)(?:\+?20|0)1[0125]\d{8}(?!\d)/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const TOKEN = /\b(access_token|refresh_token|provider_token|token|code|apikey|key)=[^&#\s"\\]+/gi;
const BEARER = /\bBearer\s+[\w.-]+/g;

export function scrub<T>(event: T): T {
  if (event == null) return event;
  const text = JSON.stringify(event)
    .replace(TOKEN, '$1=[hidden]')
    .replace(BEARER, 'Bearer [hidden]')
    .replace(EMAIL, '[email]')
    .replace(PHONE, '[phone]');
  return JSON.parse(text) as T;
}

/** Shared Sentry options (server and browser): collect no user data, headers, cookies, bodies, query strings or local variables. */
export const sentryPrivacy = {
  dataCollection: {
    userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
    databaseQueryData: false, queues: false, stackFrameVariables: false,
  },
  beforeSend: <T>(event: T) => scrub(event),
  beforeBreadcrumb: <T>(crumb: T) => scrub(crumb),
};
