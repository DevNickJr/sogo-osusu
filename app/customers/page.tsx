'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronRight,
  History,
  Layers,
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

type SortKey = 'name' | 'balance' | 'hands' | 'recent';

export default function CustomersManagementPage() {
  const { mode, ledger } = useApp();
  const { customers, cards, cardsByCustomerId, customerAggregatesById } = ledger;

  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(true);
  const [sortBy, setSortBy] = useState<SortKey>('name');
  const [showAdd, setShowAdd] = useState(false);

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalActiveSavings = 0;
    let totalEdits = 0;

    for (const c of customers) {
      if (c.active) activeCount += 1;
      const agg = customerAggregatesById.get(c.id);
      if (agg) {
        totalActiveSavings += agg.totalWithdrawableBalance;
        totalEdits += agg.allTransactions.filter(
          (t) => t.type === 'UPDATE_CUSTOMER' || t.type === 'UPDATE_CARD'
        ).length;
      }
    }

    return { activeCount, totalHands: cards.length, totalActiveSavings, totalEdits };
  }, [customers, cards.length, customerAggregatesById]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = customers
      .filter((c) => (showArchived ? true : c.active))
      .filter((c) => {
        if (!q) return true;
        const handLabels = (cardsByCustomerId.get(c.id) ?? [])
          .map((card) => card.label.toLowerCase())
          .join(' ');
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q) ||
          handLabels.includes(q)
        );
      });

    return [...list].sort((a, b) => {
      const aa = customerAggregatesById.get(a.id);
      const ab = customerAggregatesById.get(b.id);
      if (sortBy === 'balance') {
        return (ab?.totalWithdrawableBalance ?? 0) - (aa?.totalWithdrawableBalance ?? 0);
      }
      if (sortBy === 'hands') {
        return (ab?.totalCardsCount ?? 0) - (aa?.totalCardsCount ?? 0);
      }
      if (sortBy === 'recent') {
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      }
      return a.name.localeCompare(b.name);
    });
  }, [customers, cardsByCustomerId, customerAggregatesById, query, showArchived, sortBy]);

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
                People, multiple hands &amp; audit trails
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
        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <Card className="p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
              People / Hands
            </p>
            <p className="mt-0.5 text-lg font-black text-slate-900">
              {stats.activeCount}
              <span className="text-sm font-bold text-slate-400"> / {stats.totalHands}</span>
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

        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search customer, phone, shop, or hand name..."
              className="pl-10"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'name', label: 'A-Z' },
                  { id: 'balance', label: 'Balance' },
                  { id: 'hands', label: 'Most Hands' },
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
              Show paused
            </label>
          </div>
        </div>

        {rows.length === 0 ? (
          <Card className="p-8 text-center">
            <Settings2 className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-bold text-slate-700">No customers found.</p>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {rows.map((customer) => {
              const agg = customerAggregatesById.get(customer.id);
              const customerCards = cardsByCustomerId.get(customer.id) ?? [];
              const editCount =
                agg?.allTransactions.filter(
                  (t) => t.type === 'UPDATE_CUSTOMER' || t.type === 'UPDATE_CARD'
                ).length ?? 0;

              return (
                <Link key={customer.id} href={`/customers/${customer.id}`} className="block">
                  <Card
                    className={cn(
                      'p-4 transition-all hover:border-emerald-500 active:scale-[0.99]',
                      !customer.active && 'bg-slate-50 border-slate-300 opacity-85'
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="truncate text-base font-black text-slate-900">
                            {customer.name}
                          </h2>
                          <Badge variant={customer.active ? 'emerald' : 'red'}>
                            {customer.active ? 'Active' : 'Paused'}
                          </Badge>
                          <Badge variant="slate" className="tabular-nums">
                            <Layers className="h-3 w-3" />
                            {customerCards.length} hand{customerCards.length === 1 ? '' : 's'}
                          </Badge>
                          {editCount > 0 && (
                            <Badge variant="outline" className="border-blue-300 bg-blue-50 text-blue-800">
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

                        {customerCards.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {customerCards.map((card) => (
                              <span
                                key={card.id}
                                className={cn(
                                  'rounded-lg border px-2 py-0.5 text-[11px] font-bold tabular-nums',
                                  card.active
                                    ? 'border-slate-200 bg-slate-50 text-slate-800'
                                    : 'border-red-200 bg-red-50 text-red-700 line-through'
                                )}
                              >
                                {card.label}: {formatNaira(card.planAmount)} /{' '}
                                {PLAN_DEFAULTS[card.planFrequency].boxUnit.toLowerCase()}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs font-bold tabular-nums">
                          <span className="text-emerald-800">
                            Total Balance: {formatNaira(agg?.totalWithdrawableBalance ?? 0)}
                          </span>
                          <span className="text-slate-500">
                            Lifetime: {formatNaira(agg?.lifetimeCollected ?? 0)}
                          </span>
                          <span className="text-[11px] font-medium text-slate-400">
                            Updated {formatShortDate(customer.updatedAt)}
                          </span>
                        </div>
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
