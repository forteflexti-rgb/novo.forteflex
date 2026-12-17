import { takeReloadSession } from '../lib/reloadSession';
import { originalRecoveryHash } from '../lib/loginIdentity';
import { prepareReload, endPortalSession, supabase, supabaseUrl, takeRecoveryToken } from '../lib/supabase';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../lib/api';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<UserProfile>;
  logout: () => void;
  recovery: boolean;
  redeemLink: (raw: string, email: string) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [recovery, setRecovery] = useState(false);
  const refreshUser = useCallback(async () => {
    setRecovery(false);
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const res = await api.me();
      setUser(res.user);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const incoming = takeRecoveryToken();
    const saved = takeReloadSession();
    if (!incoming && saved && supabase) {
      void (async () => {
        try {
          const { data, error } = await supabase.auth.setSession(saved);
          if (error || !data.session) throw new Error();
          setStoredToken(data.session.access_token);
          await refreshUser();
        } catch {
          endPortalSession();
          setStoredToken(null);
          setLoading(false);
        }
      })();
      return;
    }
    if (!incoming || !supabase) {
      setLoading(false);
      return;
    }
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token !== incoming) throw new Error();
        const res = await api.me();
        if (res.user.id !== data.session.user.id) throw new Error();
        setStoredToken(incoming);
        setRecovery(true);
        setUser(res.user);
      } catch {
        setStoredToken(null);
        setUser(null);
        window.history.replaceState(null, '', '/?recovery=expired');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!user || !supabase) return;
    let alive = true,
      busy = false;
    async function sync() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const { data, error } = await supabase!
          .from('profiles')
          .select('role,permissions,is_active,sector_id,password_required_at')
          .eq('id', user!.id)
          .single();
        if (!alive) return;
        if (error?.code === 'PT401') {
          setStoredToken(null);
          setUser(null);
          void supabase!.auth.signOut({scope:'local'});
          return;
        }
        if (error || !data) return;
        if (!data.is_active) {
          setUser(null);
          setStoredToken(null);
          void supabase!.auth.signOut({ scope: 'local' });
        } else if (
          data.password_required_at !== user!.password_required_at ||
          data.role !== user!.role ||
          data.sector_id !== user!.sector_id ||
          JSON.stringify(data.permissions) !== JSON.stringify(user!.permissions)
        ) {
          const res = await api.me();
          if (alive && res.user.id === user!.id) setUser(res.user);
        }
      } catch {
        /* Tentar novamente ao recuperar a conexão. */
      } finally {
        busy = false;
      }
    }
    const timer = setInterval(sync, 30000);
    window.addEventListener('focus', sync);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', sync);
    };
  }, [user]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await api.login(identifier, password);
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  async function redeemLink(raw: string, email: string) {
    const hash = originalRecoveryHash(raw, supabaseUrl);
    if (!hash || !supabase)
      throw new Error(
        'Copie o link original do botão no e-mail, sem abri-lo. O endereço da página de erro não é válido.',
      );
    const { data, error } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: hash });
    if (error || !data.session)
      throw new Error(
        error?.status === 429
          ? 'Aguarde antes de repetir.'
          : 'Link inválido, expirado ou já utilizado. Solicite outro e copie o link sem abrir.',
      );
    try {
      if (data.user?.email?.toLowerCase() !== email.trim().toLowerCase())
        throw new Error('O endereço não corresponde ao destinatário do link.');
      const res = await api.me();
      if (res.user.id !== data.user.id) throw new Error('Sessão inválida.');
      setStoredToken(data.session.access_token);
      setRecovery(true);
      setUser(res.user);
    } catch (e) {
      await supabase.auth.signOut({ scope: 'local' });
      throw e;
    }
  }

  useEffect(() => {
    function leave() {
      // Never show a snapshot of the authenticated workspace on Back/Forward.
      document.documentElement.hidden = true;
      if (user && !recovery && getStoredToken()) prepareReload();
      else endPortalSession();
      setStoredToken(null);
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.replace('/');
    }
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', restore);
    };
  }, [user, recovery]);

  const logout = useCallback(() => {
    setRecovery(false);
    setStoredToken(null);
    setUser(null);
    endPortalSession();
    // Dispose of the entire in-memory client and all user-specific UI state.
    window.location.replace('/');
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser, recovery, redeemLink }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider');
  }
  return ctx;
}
