'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatNaira, formatShortDate, formatTime } from '@/app/lib/format';
import { useAdmin } from '@/app/components/admin/AdminAuthProvider';
import { AdminLogin } from '@/app/components/admin/AdminLogin';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Card } from '@/app/components/ui/card';
import { Input } from '@/app/components/ui/input';

interface CollectorSummary {
  id: string;
  name: string;
  email: string;
  phone: string;
  activeDeviceName: string | null;
  hasDeviceLock: boolean;
  lastSyncAt: string | null;
  createdAt: string;
  customersCount: number;
  handsCount: number;
  totalWithdrawableBalance: number;
  totalCommissionEarned: number;
  totalPaidOut: number;
}

export default function AdminDashboardPage() {
  const { status, admin, signOut } = useAdmin();
  const [collectors, setCollectors] = useState<CollectorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadCollectors = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/collectors', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        collectors?: CollectorSummary[];
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || 'Failed to load collectors.');
      setCollectors(data.collectors ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch collectors.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadCollectors();
    });
    return () => {
      cancelled = true;
    };
  }, [status, loadCollectors]);

  async function handleCreateCollector(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch('/api/admin/collectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        collector?: CollectorSummary;
        message?: string;
      };
      if (!res.ok || !data.collector) {
        setCreateError(data.message || 'Could not create collector.');
        return;
      }

      setCollectors((prev) => [data.collector!, ...prev]);
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setShowCreate(false);
      setToast(`Created collector "${data.collector.name}". Open their profile to upload customers JSON.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setCreating(false);
    }
  }

  if (status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#f5f7f4]">
        <p className="text-sm font-extrabold text-slate-600">Checking admin session...</p>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <AdminLogin />;
  }

  const grandBalance = collectors.reduce((acc, c) => acc + c.totalWithdrawableBalance, 0);
  const grandCustomers = collectors.reduce((acc, c) => acc + c.customersCount, 0);
  const grandHands = collectors.reduce((acc, c) => acc + c.handsCount, 0);

  return (
    <div className="min-h-dvh bg-[#f5f7f4] pb-16">
      <header className="sticky top-0 z-30 border-b-2 border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-black">Sogo Osusu Admin</h1>
              <p className="truncate text-xs font-medium text-slate-400">{admin?.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800"
              onClick={() => void loadCollectors()}
            >
              <RefreshCw className="h-4 w-4" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => void signOut()}
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-5">
        {toast && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-emerald-400 bg-emerald-50 px-4 py-3 text-sm font-extrabold text-emerald-950">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
              {toast}
            </span>
            <button type="button" onClick={() => setToast(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Platform Summary */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
          <Card className="p-4">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
              Collectors
            </p>
            <p className="mt-1 text-2xl font-black text-slate-900">{collectors.length}</p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
              Customers
            </p>
            <p className="mt-1 text-2xl font-black text-slate-900">{grandCustomers}</p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
              Active Hands
            </p>
            <p className="mt-1 text-2xl font-black text-slate-900">{grandHands}</p>
          </Card>
          <Card className="border-emerald-300 bg-emerald-50 p-4">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800">
              Customer Money Held
            </p>
            <p className="mt-1 text-2xl font-black text-emerald-950">
              {formatNaira(grandBalance)}
            </p>
          </Card>
        </div>

        {/* Collectors Header & Create Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">Collector Accounts</h2>
            <p className="text-xs font-semibold text-slate-600">
              Create accounts and click any collector to upload their JSON customer ledger &amp; balances
            </p>
          </div>
          <Button onClick={() => setShowCreate((prev) => !prev)}>
            <Plus className="h-4 w-4" />
            {showCreate ? 'Close Form' : 'Onboard Collector'}
          </Button>
        </div>

        {/* Inline Create Collector Form */}
        {showCreate && (
          <Card className="border-2 border-emerald-700 p-5">
            <form onSubmit={(e) => void handleCreateCollector(e)} className="space-y-4">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Create Collector Account
                </h3>
                <p className="text-xs font-semibold text-slate-500">
                  Device lock stays open until the collector signs in on their own phone.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Full Name *
                  </span>
                  <Input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Sogo Adeola"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Phone Number *
                  </span>
                  <Input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0803 123 4567"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Login Email *
                  </span>
                  <Input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="sogo@example.com"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Temporary Password / PIN *
                  </span>
                  <Input
                    required
                    type="text"
                    minLength={4}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="e.g., 4+ char password or PIN"
                  />
                </label>
              </div>

              {createError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-bold text-red-900">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Collector'}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {error && (
          <Card className="border-red-300 bg-red-50 p-4 text-sm font-bold text-red-900">
            {error}
          </Card>
        )}

        {loading ? (
          <Card className="p-8 text-center text-sm font-bold text-slate-500">
            Loading collectors...
          </Card>
        ) : collectors.length === 0 ? (
          <Card className="p-8 text-center space-y-3">
            <Users className="mx-auto h-10 w-10 text-slate-400" />
            <p className="text-sm font-bold text-slate-700">
              No collectors onboarded yet.
            </p>
            <Button onClick={() => setShowCreate(true)}>
              <Plus className="h-4 w-4" /> Onboard First Collector
            </Button>
          </Card>
        ) : (
          <div className="space-y-3">
            {collectors.map((c) => (
              <Link key={c.id} href={`/admin/collectors/${c.id}`} className="block">
                <Card className="p-4 transition-all hover:border-emerald-600 active:scale-[0.995]">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-black text-slate-900">{c.name}</h3>
                        <Badge variant={c.hasDeviceLock ? 'emerald' : 'slate'}>
                          <Smartphone className="h-3 w-3" />
                          {c.hasDeviceLock ? c.activeDeviceName || 'Device Locked' : 'Unclaimed'}
                        </Badge>
                      </div>
                      <p className="text-xs font-semibold text-slate-600">
                        {c.email} · {c.phone}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs font-bold tabular-nums">
                        <span className="inline-flex items-center gap-1 text-emerald-800">
                          <Wallet className="h-3.5 w-3.5" />
                          Holding: {formatNaira(c.totalWithdrawableBalance)}
                        </span>
                        <span className="text-slate-700">
                          {c.customersCount} customers · {c.handsCount} hands
                        </span>
                        <span className="text-slate-500">
                          {c.lastSyncAt
                            ? `Last sync: ${formatShortDate(c.lastSyncAt)} ${formatTime(c.lastSyncAt)}`
                            : 'Never synced'}
                        </span>
                      </div>
                    </div>

                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
