'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { getFirebaseAuth } from '@/lib/firebase/client';
import { apiFetch, ApiRequestError } from '@/lib/apiClient';
import type { UserProfile } from '@/types/portal';

interface AuthContextValue {
  user: UserProfile | null;
  mode: 'firebase' | 'local-test' | 'unconfigured' | null;
  missingEnvKeys: string[];
  loading: boolean;
  serverOffsetMs: number;
  refreshUser: () => Promise<UserProfile | null>;
  login: (params: {
    username: string;
    password: string;
    loginMode: 'admin' | 'member';
  }) => Promise<{ user: UserProfile; redirectTo: string }>;
  logout: () => Promise<void>;
  getServerNow: () => number;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [mode, setMode] = useState<AuthContextValue['mode']>(null);
  const [missingEnvKeys, setMissingEnvKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const syncServerClock = useCallback((serverNow?: number) => {
    if (typeof serverNow === 'number') {
      setServerOffsetMs(serverNow - Date.now());
    }
  }, []);

  const getServerNow = useCallback(() => Date.now() + serverOffsetMs, [serverOffsetMs]);

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    try {
      const data = await apiFetch<{
        user: UserProfile;
        mode: 'firebase' | 'local-test';
        serverNow: number;
      }>('/api/auth/me');
      setUser(data.user);
      setMode(data.mode);
      syncServerClock(data.serverNow);
      return data.user;
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setUser(null);
      }
      return null;
    }
  }, [syncServerClock]);

  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;

    async function bootstrap() {
      try {
        const health = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.json());
        if (!active) return;
        setMode(health.mode);
        setMissingEnvKeys(health.missingEnvKeys || []);
        syncServerClock(health.serverNow);

        if (health.mode === 'unconfigured') {
          setLoading(false);
          return;
        }

        if (health.mode === 'firebase') {
          const fbAuth = getFirebaseAuth();
          if (!fbAuth) {
            setLoading(false);
            return;
          }
          unsub = onAuthStateChanged(fbAuth, async (fbUser) => {
            if (!active) return;
            if (!fbUser) {
              setUser(null);
              setLoading(false);
              return;
            }
            await refreshUser();
            if (active) setLoading(false);
          });
          return;
        }

        // local-test mode (strictly non-production)
        await refreshUser();
        if (active) setLoading(false);
      } catch {
        if (active) setLoading(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [refreshUser, syncServerClock]);

  const login = useCallback(
    async (params: { username: string; password: string; loginMode: 'admin' | 'member' }) => {
      const res = await apiFetch<{
        mode: 'firebase' | 'local-test';
        customToken?: string;
        user: UserProfile;
        redirectTo: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(params),
      });

      if (res.mode === 'firebase' && res.customToken) {
        const fbAuth = getFirebaseAuth();
        if (!fbAuth) {
          throw new Error('Firebase client SDK is not configured.');
        }
        await signInWithCustomToken(fbAuth, res.customToken);
      }
      setUser(res.user);
      setMode(res.mode);
      return { user: res.user, redirectTo: res.redirectTo };
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    const fbAuth = getFirebaseAuth();
    if (fbAuth?.currentUser) {
      await signOut(fbAuth).catch(() => {});
    }
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        mode,
        missingEnvKeys,
        loading,
        serverOffsetMs,
        refreshUser,
        login,
        logout,
        getServerNow,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
