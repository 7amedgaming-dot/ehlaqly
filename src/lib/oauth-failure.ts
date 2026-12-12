/** Safe public messages for OAuth failures. Supabase supplies error_code and sometimes
 * error_description in the redirect, but raw provider errors can contain private details.
 * Only an explicit denial/cancellation should be described as a cancelled login. */
export function oauthFailureMessage(code: string | null | undefined, description: string | null | undefined): string {
  const c = (code ?? '').trim().toLowerCase();
  const d = description ?? '';
  if (c === 'user_banned' || /user is banned|user[_ ]banned/i.test(d)) return 'الحساب ده مش متاح للدخول حاليًا. لو محتاج مساعدة كلّم الدعم.';
  if (c === 'identity_already_exists' || /identity.*already|already.*linked/i.test(d)) return 'الحساب ده متربط بحساب تاني في احلقلي. ادخل بيه.';
  if (c === 'provider_email_needs_verification' || c === 'email_not_confirmed' || /(?:email|e-mail).*?(?:missing|not provided|required|not verified|not confirmed)|(?:missing|required).*?(?:email|e-mail)/i.test(d)) return 'محتاجين إيميلك عشان نعملك حساب. اسمح بالإيميل، أو ادخل برقم الموبايل.';
  if (c === 'flow_state_expired' || c === 'flow_state_not_found' || c === 'bad_code_verifier' || c === 'bad_oauth_state' || c === 'bad_oauth_callback') return 'محاولة الدخول انتهت أو حصلت فيها مشكلة. ارجع لصفحة الدخول وجرّب تاني.';
  if (c === 'provider_disabled' || c === 'oauth_provider_not_supported') return 'الدخول ده مش متاح دلوقتي.';
  if (c === 'over_request_rate_limit') return 'محاولات كتير. استنى شوية وجرّب تاني.';
  if (c === 'access_denied' && (!d || /user (?:denied|cancelled|canceled)|access_denied|cancelled by user|canceled by user/i.test(d))) return 'الدخول اتلغى. جرّب تاني أو ادخل برقم الموبايل.';
  return 'ماقدرناش نكمل تسجيل الدخول. جرّب تاني.';
}
