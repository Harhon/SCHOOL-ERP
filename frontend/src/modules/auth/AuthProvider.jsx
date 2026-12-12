import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshSession, setAccessToken, setUnauthorizedHandler } from '../../services/api';

const AuthContext = createContext(null);

async function loadProfile(token) {
  setAccessToken(token);
  return api('/me', { skipAuthRefresh: true });
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAccessToken(null);
      setUser(null);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const refreshed = await refreshSession();
        if (cancelled || !refreshed?.access_token) return;
        const profile = await loadProfile(refreshed.access_token);
        if (!cancelled) setUser(profile);
      } catch {
        if (!cancelled) {
          setAccessToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(() => ({
    user,
    ready,
    can(permission) {
      return Boolean(user?.permissions?.includes(permission));
    },
    async login(mobile, password) {
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ mobile, password }),
        skipAuthRefresh: true,
      });
      const profile = await loadProfile(data.access_token);
      setUser(profile);
    },
    async logout() {
      try {
        await api('/auth/logout', { method: 'POST', skipAuthRefresh: true });
      } catch {
        /* local session still ends */
      }
      setAccessToken(null);
      setUser(null);
    },
  }), [user, ready]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
