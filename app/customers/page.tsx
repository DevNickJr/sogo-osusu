'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronRight,
  Crown,
  History,
  MapPin,
  Phone,
  Plus,
  Search,
  Settings2,
} from 'lucide-react';
import { formatNaira, formatShortDate } from '@/app/lib/format';
import { PLAN_DEFAULTS } from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { AuthGate } from '@/app/components/AuthGate';
import { AddCustomerModal } from '@/app/components/AddCustomerModal';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Card } from '@/app/components/ui/card';
import { Input } from '@/app/components/ui/input';

type SortKey = 'name' | 'balance' | 'recent' | 'lifetime';

export default function CustomersManagementPage() {
  const { mode, ledger } = useApp();
  const { customers, summariesByCustomerId } = ledger;

  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(true);
  const [sortBy, setSortBy] = useState<SortKey>('name');
  const [showAdd, setShowAdd] = useState(false);

  const stats = useMemo(() => {
    let activeCount = 0;
    let archivedCount = 0;
    let totalActiveSavings = 0;
    let totalEdits = 0;

    for (const c of customers) {
      if (c.active) activeCount += 1;
      else archivedCount += 1;
      const s = summariesByCustomerId.get(c.id);
      if (s) {
        totalActiveSavings += s.withdrawableBalance;
        totalEdits += s.allTransactions.filter((t) => t.type === 'UPDATE_CUSTOMER').length;
      }
    }

    return { activeCount, archivedCount, totalActiveSavings, totalEdits };
  }, [customers, summariesByCustomerId]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = customers
      .filter((c) => (showArchived ? true : c.active))
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q)
        );
      });

    return [...list].sort((a, b) => {
      const sa = summariesByCustomerId.get(a.id);
      const sb = summariesByCustomerId.get(b.id);
      if (sortBy === 'balance') {
        return (sb?.withdrawableBalance ?? 0) - (sa?.withdrawableBalance ?? 0);
      }
      if (sortBy === 'lifetime') {
        return (sb?.lifetimeCollected ?? 0) - (sa?.lifetimeCollected ?? 0);
      }
      if (sortBy === 'recent') {
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      }
      return a.name.localeCompare(b.name);
    });
  }, [customers, summariesByCustomerId, query, showArchived, sortBy]);

  if (mode === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#f5f7f4]">
        <p className="text-sm font-extrabold text-slate-600">Loading customers...</p>
      </div>
    );
  }

  if (mode === 'unauthenticated') {
    return <AuthGate />;
  }

  return (
    <div className="min-h-dvh bg-[#f5f7f4] pb-16">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b-2 border-slate-200 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-3 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/"
              aria-label="Back to collection list"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-black text-slate-900">
                Manage Customers
              </h1>
              <p className="truncate text-xs font-semibold text-slate-500">
                Edit plans, archive accounts &amp; view audit trails
              </p>
            </div>
          </div>

          <Button size="sm" onClick={() => setShowAdd(true)}>
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-3 pt-4">
        {/* Portfolio Summary Strip */}
        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <Card className="p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
              Active / Paused
            </p>
            <p className="mt-0.5 text-lg font-black text-slate-900">
              {stats.activeCount}
              <span className="text-sm font-bold text-slate-400">
                {' '}
                / {stats.archivedCount}
              </span>
            </p>
          </Card>
          <Card className="p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
              Open Balances
            </p>
            <p className="mt-0.5 text-lg font-black text-emerald-900">
              {formatNaira(stats.totalActiveSavings)}
            </p>
          </Card>
          <Card className="p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-blue-800">
              Audit Edits
            </p>
            <p className="mt-0.5 text-lg font-black text-blue-900">{stats.totalEdits}</p>
          </Card>
        </div>

        {/* Search + Sort + Archived toggle */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search customers by name, phone, or shop..."
              className="pl-10"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'name', label: 'A–Z' },
                  { id: 'balance', label: 'Balance' },
                  { id: 'lifetime', label: 'Lifetime' },
                  { id: 'recent', label: 'Updated' },
                ] as Array<{ id: SortKey; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className={cn(
                    'min-h-9 rounded-lg border px-3 text-xs font-extrabold',
                    sortBy === opt.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
              Show paused/archived
            </label>
          </div>
        </div>

        {/* Management Table / Cards */}
        {rows.length === 0 ? (
          <Card className="p-8 text-center">
            <Settings2 className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-bold text-slate-700">No customers found.</p>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {rows.map((customer) => {
              const s = summariesByCustomerId.get(customer.id);
              const editCount =
                s?.allTransactions.filter((t) => t.type === 'UPDATE_CUSTOMER').length ?? 0;

              return (
                <Link
                  key={customer.id}
                  href={`/customers/${customer.id}`}
                  className="block"
                >
                  <Card
                    className={cn(
                      'p-4 transition-all hover:border-emerald-500 active:scale-[0.99]',
                      !customer.active && 'bg-slate-50 border-slate-300 opacity-85'
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="truncate text-base font-black text-slate-900">
                            {customer.name}
                          </h2>
                          <Badge variant={customer.active ? 'emerald' : 'red'}>
                            {customer.active ? 'Active' : 'Paused'}
                          </Badge>
                          <Badge variant="slate">
                            {PLAN_DEFAULTS[customer.planFrequency].label}
                          </Badge>
                          {editCount > 0 && (
                            <Badge variant="outline" className="text-blue-800 border-blue-300 bg-blue-50">
                              <History className="h-3 w-3" />
                              {editCount} edit{editCount === 1 ? '' : 's'}
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-semibold text-slate-600">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="h-3 w-3" />
                            {customer.phone}
                          </span>
                          {customer.address && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {customer.address}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs font-bold tabular-nums">
                          <span className="text-slate-800">
                            {formatNaira(customer.planAmount)} × {customer.totalBoxes}
                          </span>
                          <span className="inline-flex items-center gap-1 text-amber-800">
                            <Crown className="h-3 w-3" />
                            {customer.commissionMode === 'BOX'
                              ? customer.commissionBoxNumbers.length > 0
                                ? `Box ${customer.commissionBoxNumbers.map((b) => `#${b}`).join(',')}`
                                : 'No fee'
                              : `${formatNaira(customer.commissionAmount)} flat`}
                          </span>
                          <span className="text-emerald-800">
                            Balance: {formatNaira(s?.withdrawableBalance ?? 0)}
                          </span>
                          <span className="text-slate-500">
                            Lifetime: {formatNaira(s?.lifetimeCollected ?? 0)}
                          </span>
                        </div>

                        <p className="text-[11px] font-medium text-slate-400">
                          Updated {formatShortDate(customer.updatedAt)} · Cycle #
                          {s?.currentCycle ?? customer.currentCycle} (
                          {s?.completedCyclesCount ?? 0} completed)
                        </p>
                      </div>

                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                        <ChevronRight className="h-5 w-5" />
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </main>

      <AddCustomerModal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onCreated={() => undefined}
      />
    </div>
  );
}
