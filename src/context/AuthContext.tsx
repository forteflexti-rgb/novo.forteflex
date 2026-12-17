import { supabase, takeRecoveryToken } from '../lib/supabase';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../lib/api';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<UserProfile>;
  logout: () => void;
  recovery: boolean;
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
    if (!incoming || !supabase) {
      void refreshUser();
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
  }, [refreshUser]);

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
        if (!alive || error || !data) return;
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

  const logout = useCallback(() => {
    setRecovery(false);
    void supabase?.auth.signOut({ scope: 'local' });
    setStoredToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser, recovery }}>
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
