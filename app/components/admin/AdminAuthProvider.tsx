'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN';
}

interface AdminContextValue {
  status: 'loading' | 'unauthenticated' | 'authenticated';
  admin: AdminUser | null;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading');
  const [admin, setAdmin] = useState<AdminUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/auth/me', { cache: 'no-store' })
      .then(async (res) => {
        if (cancelled) return;
        const data = (await res.json().catch(() => ({}))) as {
          authenticated?: boolean;
          admin?: AdminUser | null;
        };
        if (data.authenticated && data.admin) {
          setAdmin(data.admin);
          setStatus('authenticated');
        } else {
          setAdmin(null);
          setStatus('unauthenticated');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAdmin(null);
          setStatus('unauthenticated');
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        admin?: AdminUser;
        message?: string;
      };
      if (!res.ok || !data.admin) {
        return { ok: false, error: data.message || 'Invalid admin credentials.' };
      }
      setAdmin(data.admin);
      setStatus('authenticated');
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error.',
      };
    }
  }, []);

  const signOut = useCallback(async () => {
    await fetch('/api/admin/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAdmin(null);
    setStatus('unauthenticated');
  }, []);

  const value = useMemo(
    () => ({ status, admin, signIn, signOut }),
    [status, admin, signIn, signOut]
  );

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used inside AdminAuthProvider');
  return ctx;
}
