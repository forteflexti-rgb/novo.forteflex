import { saveForReload } from './reloadSession';
import {recoveryToken} from './loginIdentity';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://hnvstowiivzvbqaekhxo.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhudnN0b3dpaXZ6dmJxYWVraHhvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwMjU2NzMsImV4cCI6MjExMDYwMTY3M30.iQE9H_H4jNyQCrSKnot6p-QmspN7_YTwAlkUenvtOX4';

export const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) || DEFAULT_SUPABASE_URL;
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || DEFAULT_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

// Capture before Supabase consumes the URL fragment. Never use a previous session for a reset.
let incoming=typeof window==='undefined'?null:recoveryToken(window.location.hash)
export function takeRecoveryToken(){
 const token=incoming
 incoming=null
 return token
}
// Discard credentials saved by older portal versions, without touching other apps.
if (typeof window !== 'undefined' && isSupabaseConfigured) {
  const key = 'sb-' + new URL(supabaseUrl).hostname.split('.')[0] + '-auth-token';
  try {
    for (const name of ['novo_forteflex_token', key, key + '-user', key + '-code-verifier']) {
      window.localStorage.removeItem(name);
    }
  } catch {
    // Storage can be disabled. Authentication still works in memory.
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, detectSessionInUrl: Boolean(incoming) },
    })
  : null;

// Track refreshes synchronously so pagehide never has to await getSession().
let activeSession: { access_token: string; refresh_token: string } | null = null;
export function prepareReload() {
  saveForReload(activeSession);
}
supabase?.auth.onAuthStateChange((_event, session) => {
  activeSession = session;
});

export function endPortalSession() {
  saveForReload(null);
  const token = activeSession?.access_token;
  activeSession = null;
  if (!token) return;
  // Closing the tab can interrupt ordinary requests. A fresh document always
  // starts signed out, even if the network is unavailable during teardown.
  void fetch(new URL('/auth/v1/logout?scope=local', supabaseUrl), {
    method: 'POST',
    keepalive: true,
    headers: { apikey: supabaseAnonKey, Authorization: 'Bearer ' + token },
  }).catch(() => {});
}
