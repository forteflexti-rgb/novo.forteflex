// Existing accounts have a corporate address. New username-only accounts use an internal alias.
export function loginAddresses(value: string) {
  const id = value.trim().toLowerCase();
  return id.includes('@') ? [id] : [id + '@forteflex.com.br', id + '@login.invalid'];
}
export function recoveryToken(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('type') === 'recovery' ? params.get('access_token') : null;
}
