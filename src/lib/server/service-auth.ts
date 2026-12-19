import 'server-only';

export function serviceConfigured() {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

// Keep privileged credentials and the destination inside this server-only module.
export function createAuthUser(payload: Record<string, unknown>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) throw new Error('Missing account service configuration');
  return fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    redirect: 'error',
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
