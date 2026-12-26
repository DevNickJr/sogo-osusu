'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CloudDownload,
  CloudOff,
  Lock,
  LogOut,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import { formatShortDate, formatTime } from '@/app/lib/format';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';

interface AccountPanelProps {
  onNotify: (msg: string, tone?: 'success' | 'warning' | 'error') => void;
  showSwitchPromptInitially?: boolean;
}

export function AccountPanel({
  onNotify,
  showSwitchPromptInitially = false,
}: AccountPanelProps) {
  const {
    mode,
    user,
    deviceId,
    deviceName,
    deviceConflictName,
    ledger,
    signOut,
    switchToThisDevice,
    exitLocalMode,
  } = useApp();

  const {
    isOnline,
    isSyncing,
    syncQueue,
    pendingSyncCount,
    failedSyncCount,
    localOrphanCount,
    syncFeedback,
    customers,
    cards,
    transactions,
    syncNow,
    pullBootstrap,
    retryFailedItems,
    claimLocalRecords,
    seedDemoCustomers,
  } = ledger;

  const stuckSyncingCount = syncQueue.filter((q) => q.status === 'SYNCING').length;

  const [showSwitchForm, setShowSwitchForm] = useState(showSwitchPromptInitially);
  const [switchPassword, setSwitchPassword] = useState('');
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);

  async function handleSwitchDevice(e: FormEvent) {
    e.preventDefault();
    setSwitchError(null);
    setSwitching(true);
    const res = await switchToThisDevice(switchPassword);
    setSwitching(false);
    if (!res.ok) {
      setSwitchError(res.error ?? 'Failed to switch device.');
      return;
    }
    setSwitchPassword('');
    setShowSwitchForm(false);
    onNotify('This device is now locked as your active collector phone.', 'success');
  }

  async function handlePullBootstrap() {
    setPulling(true);
    const res = await pullBootstrap();
    setPulling(false);
    if (res.ok) {
      onNotify(
        `Refreshed ${res.data.customers} customers, ${res.data.cards} hands & ${res.data.transactions} events from cloud.`,
        'success'
      );
    } else {
      onNotify(res.message, 'error');
    }
  }

  return (
    <div className="space-y-4 pb-28">
      {/* Collector Account Card */}
      <Card className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
              {mode === 'local' ? 'Offline Storage Mode' : 'Collector Account'}
            </p>
            <h2 className="mt-0.5 text-xl font-black text-slate-900">
              {mode === 'local' ? 'Local-Only Ledger' : user?.name ?? 'Collector'}
            </h2>
            {mode === 'cloud' && user && (
              <p className="text-xs font-semibold text-slate-600">
                {user.email} · {user.phone}
              </p>
            )}
          </div>
          <Badge variant={mode === 'local' ? 'amber' : 'emerald'}>
            {mode === 'local' ? (
              <>
                <CloudOff className="h-3 w-3" /> Local
              </>
            ) : (
              <>
                <ShieldCheck className="h-3 w-3" /> Cloud
              </>
            )}
          </Badge>
        </div>

        {/* Single-Device Lock Info */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
            <Smartphone className="h-4 w-4 text-emerald-700" />
            <span>{deviceName}</span>
          </div>
          <p className="font-mono text-[11px] font-semibold text-slate-500 break-all">
            ID: {deviceId || 'Initializing...'}
          </p>
          {mode === 'cloud' && (
            <p className="text-[11px] font-bold text-slate-600">
              Single-Device Lock:{' '}
              {deviceConflictName ? (
                <span className="text-red-700">
                  Locked to {deviceConflictName}
                </span>
              ) : (
                <span className="text-emerald-700">Active on this device</span>
              )}
            </p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
          <div className="rounded-xl bg-slate-100 p-2.5">
            <p className="text-[11px] font-bold text-slate-600">Customers</p>
            <p className="text-lg font-black text-slate-900">{customers.length}</p>
          </div>
          <div className="rounded-xl bg-emerald-50 p-2.5">
            <p className="text-[11px] font-bold text-emerald-800">Hands</p>
            <p className="text-lg font-black text-emerald-950">{cards.length}</p>
          </div>
          <div className="rounded-xl bg-slate-100 p-2.5">
            <p className="text-[11px] font-bold text-slate-600">Events</p>
            <p className="text-lg font-black text-slate-900">{transactions.length}</p>
          </div>
        </div>
      </Card>

      {/* Switch Device Flow */}
      {mode === 'cloud' && (deviceConflictName || showSwitchForm) && (
        <Card className="border-amber-400 bg-amber-50 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Switch Active Collector Device
              </h3>
              <p className="mt-0.5 text-xs font-medium text-slate-700">
                Enter your password/PIN while online to move the single-device lock to{' '}
                <strong>{deviceName}</strong>.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSwitchDevice(e)} className="space-y-2.5">
            <Input
              required
              type="password"
              value={switchPassword}
              onChange={(e) => setSwitchPassword(e.target.value)}
              placeholder="Confirm password or PIN"
              className="bg-white"
            />
            {switchError && (
              <p className="text-xs font-bold text-red-700">{switchError}</p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => setShowSwitchForm(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="amber"
                className="flex-[1.4]"
                disabled={switching || !isOnline}
              >
                {switching ? 'Switching...' : 'Activate This Device'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Sync Controls */}
      {mode === 'cloud' ? (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              Cloud Sync Engine
            </h3>
            {syncFeedback.lastSyncedAt && (
              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                Last: {formatShortDate(syncFeedback.lastSyncedAt)}{' '}
                {formatTime(syncFeedback.lastSyncedAt)}
              </span>
            )}
          </div>

          {syncFeedback.message && (
            <div
              className={cn(
                'flex items-center gap-2 rounded-xl border p-2.5 text-xs font-bold',
                syncFeedback.status === 'error' || syncFeedback.status === 'locked'
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : syncFeedback.status === 'success'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              )}
            >
              {syncFeedback.status === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{syncFeedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button
              disabled={isSyncing || !isOnline || Boolean(deviceConflictName)}
              onClick={async () => {
                const res = await syncNow();
                if (res.ok) {
                  onNotify(
                    res.data.synced > 0
                      ? `Synced ${res.data.synced} queued event(s).`
                      : 'All events already synced.',
                    'success'
                  );
                } else {
                  onNotify(res.message, 'error');
                }
              }}
            >
              <RefreshCw className={cn('h-4 w-4', isSyncing && 'animate-spin')} />
              Sync Now ({pendingSyncCount})
            </Button>

            <Button
              variant="secondary"
              disabled={pulling || !isOnline || Boolean(deviceConflictName)}
              onClick={() => void handlePullBootstrap()}
            >
              <CloudDownload className={cn('h-4 w-4', pulling && 'animate-pulse')} />
              Pull Latest
            </Button>
          </div>

          {(failedSyncCount > 0 || stuckSyncingCount > 0) && (
            <Button
              variant="amber"
              className="w-full"
              disabled={isSyncing || !isOnline}
              onClick={async () => {
                const res = await retryFailedItems();
                if (res.ok) {
                  onNotify(`Retried queue — synced ${res.data.synced} event(s).`, 'success');
                } else {
                  onNotify(res.message, 'error');
                }
              }}
            >
              Reset &amp; Retry {failedSyncCount + stuckSyncingCount} Stuck/Failed Event
              {failedSyncCount + stuckSyncingCount === 1 ? '' : 's'}
            </Button>
          )}
        </Card>
      ) : (
        <Card className="border-amber-300 bg-amber-50/60 p-4 space-y-3">
          <p className="text-xs font-semibold text-amber-950">
            You are working in <strong>Local-Only Mode</strong>. All data is safely stored in Dexie (IndexedDB) on this phone. Sign in to a MongoDB-backed collector account whenever you want cloud backup and single-device protection.
          </p>
          <div className="flex flex-col gap-2">
            <Button onClick={exitLocalMode}>Sign In / Connect Cloud Sync</Button>
            {customers.length === 0 && (
              <Button
                variant="secondary"
                onClick={async () => {
                  await seedDemoCustomers();
                  onNotify('Sample market customers loaded into IndexedDB.', 'success');
                }}
              >
                <Sparkles className="h-4 w-4 text-amber-600" />
                Load Sample Market Customers
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Import Local-Only Records if present when signed into Cloud */}
      {mode === 'cloud' && localOrphanCount > 0 && (
        <Card className="border-amber-400 bg-amber-50 p-4 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <Upload className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
            <div className="text-xs">
              <p className="font-black text-slate-900">
                Found {localOrphanCount} local-only record{localOrphanCount === 1 ? '' : 's'}
              </p>
              <p className="mt-0.5 font-semibold text-slate-700">
                Import records created in Local-Only Mode into this cloud account so they sync to MongoDB.
              </p>
            </div>
          </div>
          <Button
            variant="amber"
            className="w-full"
            onClick={async () => {
              const res = await claimLocalRecords();
              if (res.ok) {
                onNotify(
                  `Imported ${res.data.claimed} local customer(s). Syncing now...`,
                  'success'
                );
              } else {
                onNotify(res.message, 'error');
              }
            }}
          >
            Import Local Records into Account
          </Button>
        </Card>
      )}

      {/* Advanced Management Gateway */}
      <Link href="/customers" className="block">
        <Card className="flex items-center justify-between gap-3 p-4 transition-colors hover:border-emerald-500">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Settings2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-black text-slate-900">
                Manage Customers &amp; Audit Trail
              </p>
              <p className="text-xs font-semibold text-slate-500">
                Edit plans, archive customers &amp; review full change history
              </p>
            </div>
          </div>
          <ChevronRight className="h-5 w-5 text-slate-500" />
        </Card>
      </Link>

      {/* Sync Queue Inspector */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Offline Sync Queue ({syncQueue.length})
          </h3>
          {mode === 'local' && syncQueue.length > 0 && (
            <Badge variant="slate">Queued locally</Badge>
          )}
        </div>

        {syncQueue.length === 0 ? (
          <div className="p-5 text-center text-xs font-semibold text-slate-500">
            Queue is empty — all local events are synced.
          </div>
        ) : (
          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {syncQueue.slice(0, 40).map((item) => (
              <div key={item.transactionId} className="px-4 py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">
                    {item.action.replace('_', ' ')}
                  </span>
                  <Badge
                    variant={
                      item.status === 'FAILED'
                        ? 'red'
                        : item.status === 'SYNCING'
                          ? 'emerald'
                          : 'amber'
                    }
                    className="text-[10px]"
                  >
                    {item.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                  <span className="font-mono truncate">tx: {item.transactionId}</span>
                  <span className="shrink-0 font-bold tabular-nums">
                    {item.attempts ?? 0} attempt{item.attempts === 1 ? '' : 's'}
                  </span>
                </div>
                {item.lastError && (
                  <p className="rounded bg-red-50 px-2 py-1 text-[11px] font-bold text-red-800">
                    {item.lastError}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Sign Out / Device Switch trigger */}
      {mode === 'cloud' && (
        <div className="flex gap-2">
          {!showSwitchForm && (
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setShowSwitchForm(true)}
            >
              <Lock className="h-4 w-4" />
              Manage Device Lock
            </Button>
          )}
          <Button
            variant="destructive"
            className="flex-1"
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      )}
    </div>
  );
}
