'use client';

import {
  AlertTriangle,
  CloudOff,
  Lock,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';

interface StatusBarProps {
  onOpenAccount: () => void;
  onSwitchDevice?: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function StatusBar({ onOpenAccount, onSwitchDevice, onNotify }: StatusBarProps) {
  const { mode, ledger, deviceConflictName } = useApp();
  const {
    isOnline,
    isSyncing,
    pendingSyncCount,
    failedSyncCount,
    deviceLocked,
    syncNow,
  } = ledger;

  const isLocal = mode === 'local';
  const showDeviceLock = Boolean(deviceLocked || deviceConflictName);

  return (
    <header className="sticky top-0 z-30 border-b-2 border-slate-200 bg-white/95 backdrop-blur-md pt-safe">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3 py-2.5">
        {/* Left: Connectivity + Pending count */}
        <div className="flex min-w-0 items-center gap-2">
          <div
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full border-2 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide',
              isOnline
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-amber-700 bg-amber-600 text-white'
            )}
            aria-live="polite"
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5 stroke-[2.5]" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 stroke-[2.5]" />
            )}
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </div>

          <button
            type="button"
            onClick={onOpenAccount}
            className={cn(
              'inline-flex min-w-0 items-center gap-1.5 rounded-full border-2 px-2.5 py-1 text-xs font-bold tabular-nums transition-colors active:scale-95',
              isLocal
                ? 'border-slate-300 bg-slate-100 text-slate-800'
                : failedSyncCount > 0
                  ? 'border-red-400 bg-red-50 text-red-900'
                  : pendingSyncCount > 0
                    ? 'border-amber-400 bg-amber-50 text-amber-950'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            )}
          >
            {isLocal ? (
              <>
                <CloudOff className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Local</span>
              </>
            ) : failedSyncCount > 0 ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-700" />
                <span className="truncate">{failedSyncCount} Failed</span>
              </>
            ) : pendingSyncCount > 0 ? (
              <span className="truncate">{pendingSyncCount} Pending</span>
            ) : (
              <span className="truncate">All Synced</span>
            )}
          </button>
        </div>

        {/* Right: Manual Sync Now button */}
        <button
          type="button"
          onClick={async () => {
            if (isLocal) {
              onOpenAccount();
            } else {
              const res = await syncNow();
              if (res.ok) {
                onNotify?.(
                  res.data.synced > 0
                    ? `Synced ${res.data.synced} record${res.data.synced === 1 ? '' : 's'}.`
                    : 'All records up to date.',
                  'success'
                );
              } else {
                onNotify?.(res.message, 'error');
              }
            }
          }}
          disabled={!isLocal && (isSyncing || !isOnline || showDeviceLock)}
          className={cn(
            'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-extrabold transition-all active:scale-95 disabled:opacity-50',
            isLocal
              ? 'border-slate-900 bg-slate-900 text-white'
              : pendingSyncCount > 0 && isOnline && !showDeviceLock
                ? 'border-emerald-800 bg-emerald-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
          )}
        >
          <RefreshCw className={cn('h-3.5 w-3.5 stroke-[2.5]', isSyncing && 'animate-spin')} />
          <span>{isLocal ? 'Cloud' : isSyncing ? 'Syncing' : 'Sync Now'}</span>
        </button>
      </div>

      {/* Single-Device Lock Alert Banner */}
      {showDeviceLock && (
        <div className="border-t-2 border-red-300 bg-red-50 px-3 py-2">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-red-900">
              <Lock className="h-4 w-4 shrink-0 text-red-700" />
              <span className="truncate">
                Locked to {deviceConflictName || 'another device'}
              </span>
            </div>
            {onSwitchDevice && (
              <button
                type="button"
                onClick={onSwitchDevice}
                className="shrink-0 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white active:scale-95"
              >
                Switch Here
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
