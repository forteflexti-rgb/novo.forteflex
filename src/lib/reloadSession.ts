const key = 'forteflex:reload';

type Credentials = { access_token: string; refresh_token: string };

export function saveForReload(session: Credentials | null) {
  try {
    if (!session) return sessionStorage.removeItem(key);
    const { access_token, refresh_token } = session;
    sessionStorage.setItem(key, JSON.stringify({ access_token, refresh_token, saved: Date.now() }));
  } catch {
    // Storage disabled. The next document will require login.
  }
}

export function takeReloadSession(): Credentials | null {
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    if (!raw || navigation?.type !== 'reload') return null;
    const { access_token, refresh_token, saved } = JSON.parse(raw);
    const age = Date.now() - saved;
    if (!(age >= 0 && age < 60_000) || !access_token || !refresh_token) return null;
    return { access_token, refresh_token };
  } catch {
    return null;
  }
}
