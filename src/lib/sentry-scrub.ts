/**
 * Error reports go to Sentry (a third party): strip phone numbers, e-mails and sign-in tokens first.
 * Works on the whole event as JSON, so messages, URLs, breadcrumbs and extra data are all covered.
 */
// Egyptian mobiles in Latin or Arabic-Indic digits, with or without the country code, spaces or dashes
const D = '[0-9\\u0660-\\u0669]';
const PHONE = new RegExp(`(?<!${D})(?:(?:\\+|00|\\u0660\\u0660)?[2\\u0662][0\\u0660][\\s-]?|[0\\u0660])[1\\u0661][0125\\u0660\\u0661\\u0662\\u0665][\\s-]?${D}{4}[\\s-]?${D}{4}(?!${D})`, 'g');
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const TOKEN = /\b(access_token|refresh_token|provider_token|token_hash|token|code|otp|apikey|key)=[^&#\s"\\]+/gi;
const BEARER = /\bBearer\s+[\w.-]+/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;   // a session token pasted into a message, without key=
// a shared booking's link is the secret itself (/share/<token>), wherever it shows up: URLs, breadcrumbs, messages
const SHARE = /\/share\/[^/?#\s"\\]+/g;
const PRIVATE_FIELD = /^(?:(?:full|first|last|display|user|customer|owner|staff|barber|sender|guest)?name|\w*(?:phone(?:number)?|mobile|whatsapp|email)|address|password|newpassword|otp|secret|authorization|cookie|setcookie|apikey|(?:access|refresh|provider|id|auth|push)?token|tokenhash)$/i;

/** `p_phone` (an RPC argument), `customer-phone` and `phoneNumber` all count as the same field. */
const fieldName = (key: string) => key.replace(/^p_/i, '').replace(/[_-]/g, '');

function redactField(key: string, value: unknown) {
  if (value != null && PRIVATE_FIELD.test(fieldName(key))) return '[hidden]';
  return value;
}

export function scrub<T>(event: T): T {
  if (event == null) return event;
  const text = JSON.stringify(event, redactField)
    .replace(TOKEN, '$1=[hidden]')
    .replace(BEARER, 'Bearer [hidden]')
    .replace(JWT, '[jwt]')
    .replace(SHARE, '/share/[hidden]')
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
