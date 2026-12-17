// Existing accounts have a corporate address. New username-only accounts use an internal alias.
export function loginAddresses(value: string) {
  const id = value.trim().toLowerCase();
  return id.includes('@') ? [id] : [id + '@forteflex.com.br', id + '@login.invalid'];
}
export function recoveryToken(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('type') === 'recovery' ? params.get('access_token') : null;
}

export function originalRecoveryHash(raw: string, project: string) {
  try {
    // Unwrap Outlook links locally. Never navigate to the supplied URL.
    const outer = new URL(raw.trim());
    const url = outer.protocol === 'https:' && outer.hostname.endsWith('.safelinks.protection.outlook.com')
      ? new URL(outer.searchParams.get('url') || '')
      : outer;
    if (
      url.origin !== new URL(project).origin ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/auth/v1/verify' ||
      url.searchParams.get('type') !== 'recovery'
    )
      return null;
    const token = url.searchParams.get('token');
    return token && /^[a-zA-Z0-9_-]{32,256}$/.test(token) ? token : null;
  } catch {
    return null;
  }
}
