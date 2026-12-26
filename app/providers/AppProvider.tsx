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
import { getDeviceName, getOrCreateDeviceId } from '@/app/lib/device';
import { useOfflineLedger } from '@/app/hooks/useOfflineLedger';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  activeDeviceId: string | null;
  activeDeviceName: string | null;
  lastSyncAt: string | null;
}

export type AppMode = 'loading' | 'unauthenticated' | 'cloud' | 'local';

interface AppContextValue {
  mode: AppMode;
  user: AuthUser | null;
  deviceId: string;
  deviceName: string;
  ledger: ReturnType<typeof useOfflineLedger>;
  authError: string | null;
  deviceConflictName: string | null;
  signIn: (
    email: string,
    password: string,
    switchDevice?: boolean
  ) => Promise<{ ok: boolean; error?: string; code?: string; activeDeviceName?: string }>;
  register: (input: {
    name: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  switchToThisDevice: (password: string) => Promise<{ ok: boolean; error?: string }>;
  enterLocalMode: () => void;
  exitLocalMode: () => void;
  clearAuthError: () => void;
}

const LOCAL_MODE_KEY = 'sogo_osusu_local_mode';
const CACHED_USER_KEY = 'sogo_osusu_cached_user';

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<AppMode>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [deviceId, setDeviceId] = useState<string>('');
  const [deviceName, setDeviceName] = useState<string>('This Phone');
  const [authError, setAuthError] = useState<string | null>(null);
  const [deviceConflictName, setDeviceConflictName] = useState<string | null>(null);

  const ownerId = mode === 'cloud' && user ? user.id : 'local';
  const isCloudEnabled = mode === 'cloud' && Boolean(user);

  const handleDeviceMismatch = useCallback((name?: string) => {
    setDeviceConflictName(name ?? 'Another device');
  }, []);

  const ledger = useOfflineLedger({
    ownerId,
    isCloudEnabled,
    onDeviceMismatch: handleDeviceMismatch,
  });

  // Boot sequence: restore offline cached session immediately so collector works with zero network
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const dId = getOrCreateDeviceId();
    const dName = getDeviceName();

    const savedLocal = window.localStorage.getItem(LOCAL_MODE_KEY) === 'true';
    const cachedUserRaw = window.localStorage.getItem(CACHED_USER_KEY);
    let cachedUser: AuthUser | null = null;
    if (cachedUserRaw) {
      try {
        cachedUser = JSON.parse(cachedUserRaw) as AuthUser;
      } catch {
        cachedUser = null;
      }
    }

    // Apply hydrated client state asynchronously to avoid cascading sync renders inside effect
    Promise.resolve().then(() => {
      if (cancelled) return;
      setDeviceId(dId);
      setDeviceName(dName);
      if (cachedUser) {
        setUser(cachedUser);
        setMode('cloud');
      } else if (savedLocal) {
        setMode('local');
      } else {
        setMode('unauthenticated');
      }
    });

    // Revalidate session in background if online
    if (window.navigator.onLine) {
      fetch('/api/auth/me', {
        headers: { 'x-device-id': dId },
        cache: 'no-store',
      })
        .then(async (res) => {
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as {
            authenticated: boolean;
            user: AuthUser | null;
            deviceLocked?: boolean;
            activeDeviceName?: string | null;
          };
          if (cancelled) return;
          if (data.authenticated && data.user) {
            setUser(data.user);
            window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(data.user));
            window.localStorage.removeItem(LOCAL_MODE_KEY);
            setMode('cloud');
            if (data.deviceLocked) {
              setDeviceConflictName(data.activeDeviceName ?? 'Another device');
            } else {
              setDeviceConflictName(null);
            }
          } else if (!savedLocal && cachedUser) {
            window.localStorage.removeItem(CACHED_USER_KEY);
            setUser(null);
            setMode('unauthenticated');
          }
        })
        .catch(() => {
          // Stay in cached offline mode silently
        });
    }

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string, switchDevice = false) => {
      setAuthError(null);
      try {
        const dId = deviceId || getOrCreateDeviceId();
        const dName = deviceName || getDeviceName();
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            deviceId: dId,
            deviceName: dName,
            switchDevice,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          user?: AuthUser;
          error?: string;
          message?: string;
          activeDeviceName?: string;
        };

        if (!res.ok) {
          if (res.status === 409 && data.error === 'DEVICE_MISMATCH') {
            setDeviceConflictName(data.activeDeviceName ?? 'Another device');
            return {
              ok: false,
              code: 'DEVICE_MISMATCH',
              error: data.message ?? 'Locked to another device.',
              activeDeviceName: data.activeDeviceName,
            };
          }
          const msg = data.message ?? 'Unable to sign in.';
          setAuthError(msg);
          return { ok: false, error: msg };
        }

        if (data.user) {
          setUser(data.user);
          setDeviceConflictName(null);
          ledger.clearDeviceLock();
          window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(data.user));
          window.localStorage.removeItem(LOCAL_MODE_KEY);
          setMode('cloud');
        }
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error. Try Local-Only Mode while offline.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [deviceId, deviceName, ledger]
  );

  const register = useCallback(
    async (input: { name: string; email: string; phone: string; password: string }) => {
      setAuthError(null);
      try {
        const dId = deviceId || getOrCreateDeviceId();
        const dName = deviceName || getDeviceName();
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...input,
            deviceId: dId,
            deviceName: dName,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          user?: AuthUser;
          message?: string;
        };

        if (!res.ok) {
          const msg = data.message ?? 'Could not register account.';
          setAuthError(msg);
          return { ok: false, error: msg };
        }

        if (data.user) {
          setUser(data.user);
          setDeviceConflictName(null);
          ledger.clearDeviceLock();
          window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(data.user));
          window.localStorage.removeItem(LOCAL_MODE_KEY);
          setMode('cloud');
        }
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error. Please try again.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [deviceId, deviceName, ledger]
  );

  const switchToThisDevice = useCallback(
    async (password: string) => {
      try {
        const dId = deviceId || getOrCreateDeviceId();
        const dName = deviceName || getDeviceName();
        const res = await fetch('/api/auth/switch-device', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId: dId, deviceName: dName, password }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          user?: AuthUser;
          message?: string;
        };

        if (!res.ok) {
          return { ok: false, error: data.message ?? 'Could not switch device.' };
        }

        if (data.user) {
          setUser(data.user);
          window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(data.user));
        }
        setDeviceConflictName(null);
        ledger.clearDeviceLock();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error while switching device.',
        };
      }
    },
    [deviceId, deviceName, ledger]
  );

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Allow offline sign-out cleanly
    }
    window.localStorage.removeItem(CACHED_USER_KEY);
    window.localStorage.removeItem(LOCAL_MODE_KEY);
    setUser(null);
    setDeviceConflictName(null);
    setMode('unauthenticated');
  }, []);

  const enterLocalMode = useCallback(() => {
    window.localStorage.setItem(LOCAL_MODE_KEY, 'true');
    setMode('local');
  }, []);

  const exitLocalMode = useCallback(() => {
    window.localStorage.removeItem(LOCAL_MODE_KEY);
    setMode('unauthenticated');
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  // Automatically bootstrap once when transitioning into cloud mode online
  useEffect(() => {
    if (mode !== 'cloud' || !user || !ledger.isOnline || deviceConflictName) return;
    if (ledger.customers.length === 0) {
      void ledger.pullBootstrap();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, user?.id, deviceConflictName]);

  const value = useMemo<AppContextValue>(
    () => ({
      mode,
      user,
      deviceId,
      deviceName,
      ledger,
      authError,
      deviceConflictName,
      signIn,
      register,
      signOut,
      switchToThisDevice,
      enterLocalMode,
      exitLocalMode,
      clearAuthError,
    }),
    [
      mode,
      user,
      deviceId,
      deviceName,
      ledger,
      authError,
      deviceConflictName,
      signIn,
      register,
      signOut,
      switchToThisDevice,
      enterLocalMode,
      exitLocalMode,
      clearAuthError,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
