'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  Plus,
  Search,
  Settings2,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type { Customer, PlanFrequency, SavingsCard } from '@/app/lib/db';
import { formatNaira, getInitials } from '@/app/lib/format';
import { PLAN_DEFAULTS } from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';

type StatusFilter = 'ALL' | 'UNPAID' | 'PAID' | 'COMPLETE';
type FreqFilter = 'ALL' | PlanFrequency;

interface HandEntry {
  card: SavingsCard;
  customer: Customer;
  totalHandsForCustomer: number;
}

interface CustomerListProps {
  onSelectCard: (cardId: string) => void;
  onAddCustomer: () => void;
  onNotify: (msg: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function CustomerList({
  onSelectCard,
  onAddCustomer,
  onNotify,
}: CustomerListProps) {
  const { mode, ledger } = useApp();
  const {
    customers,
    customersById,
    cards,
    cardsByCustomerId,
    summariesByCardId,
    markBox,
    getDailyReconciliation,
    seedDemoCustomers,
  } = ledger;

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [freqFilter, setFreqFilter] = useState<FreqFilter>('ALL');
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    entry: HandEntry;
    boxNumber: number;
    message: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const todaySummary = useMemo(
    () => getDailyReconciliation(ledger.today),
    [getDailyReconciliation, ledger.today]
  );

  // Walking list renders 1 fast row per active hand so a customer with multiple hands
  // (e.g., Daily ₦2k + Weekly ₦10k) can be marked independently in one tap!
  const activeHands = useMemo<HandEntry[]>(() => {
    const list: HandEntry[] = [];
    for (const card of cards) {
      if (card.active === false) continue;
      const customer = customersById.get(card.customerId);
      if (!customer || customer.active === false) continue;
      const totalHandsForCustomer =
        cardsByCustomerId.get(customer.id)?.filter((c) => c.active !== false).length ?? 1;
      list.push({ card, customer, totalHandsForCustomer });
    }
    return list.sort((a, b) => {
      const nameDiff = a.customer.name.localeCompare(b.customer.name);
      if (nameDiff !== 0) return nameDiff;
      return a.card.label.localeCompare(b.card.label);
    });
  }, [cards, customersById, cardsByCustomerId]);

  const counts = useMemo(() => {
    let unpaid = 0;
    let paid = 0;
    let complete = 0;
    for (const { card } of activeHands) {
      const s = summariesByCardId.get(card.id);
      if (!s) continue;
      if (s.isCycleComplete) complete += 1;
      if (s.isPaidToday) paid += 1;
      else unpaid += 1;
    }
    return { all: activeHands.length, unpaid, paid, complete };
  }, [activeHands, summariesByCardId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeHands.filter(({ card, customer }) => {
      const s = summariesByCardId.get(card.id);
      if (freqFilter !== 'ALL' && card.planFrequency !== freqFilter) return false;
      if (statusFilter === 'PAID' && !s?.isPaidToday) return false;
      if (statusFilter === 'UNPAID' && s?.isPaidToday) return false;
      if (statusFilter === 'COMPLETE' && !s?.isCycleComplete) return false;
      if (!q) return true;
      return (
        customer.name.toLowerCase().includes(q) ||
        customer.phone.toLowerCase().includes(q) ||
        customer.address.toLowerCase().includes(q) ||
        card.label.toLowerCase().includes(q)
      );
    });
  }, [activeHands, summariesByCardId, query, statusFilter, freqFilter]);

  async function handleQuickMark(entry: HandEntry, confirmDuplicateToday = false) {
    setBusyId(entry.card.id);
    const res = await markBox(entry.card.id, { confirmDuplicateToday });
    setBusyId(null);

    if (res.ok) {
      setDuplicatePrompt(null);
      const isFee = res.data.isCommissionBox;
      onNotify(
        `Marked Box #${res.data.boxNumber} (${formatNaira(res.data.amount)})${isFee ? ' · Commission' : ''} for ${entry.customer.name}${entry.totalHandsForCustomer > 1 ? ` · ${entry.card.label}` : ''}`,
        'success'
      );
      return;
    }

    if (res.code === 'ALREADY_MARKED_TODAY') {
      setDuplicatePrompt({
        entry,
        boxNumber: Number(res.meta?.boxNumber ?? 1),
        message: res.message,
      });
      return;
    }

    onNotify(res.message, res.code === 'CARD_FULL' ? 'warning' : 'error');
  }

  return (
    <div className="space-y-4 pb-28">
      {/* High-contrast Today's Collection Strip */}
      <div className="rounded-2xl border-2 border-emerald-800 bg-emerald-800 p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
              Collected Today
            </p>
            <p className="mt-0.5 text-3xl font-black tracking-tight tabular-nums">
              {formatNaira(todaySummary.totalCashCollected)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold text-emerald-100">
              <span className="tabular-nums">
                Savings: {formatNaira(todaySummary.customerSavingsCollected)}
              </span>
              <span className="tabular-nums text-amber-300">
                Fee: {formatNaira(todaySummary.collectorCommissionCollected)}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-white/15 px-3 py-2 text-right">
            <p className="text-[11px] font-bold uppercase text-emerald-100">Boxes</p>
            <p className="text-xl font-black tabular-nums">{todaySummary.boxesMarkedCount}</p>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, hand, phone, or shop..."
          className="pl-11 pr-10"
          aria-label="Search customers and hands"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Status Filter Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'ALL', label: `All Hands (${counts.all})` },
            { id: 'UNPAID', label: `Unpaid Today (${counts.unpaid})` },
            { id: 'PAID', label: `Paid (${counts.paid})` },
            { id: 'COMPLETE', label: `Full Card (${counts.complete})` },
          ] as Array<{ id: StatusFilter; label: string }>
        ).map((chip) => {
          const active = statusFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setStatusFilter(chip.id)}
              className={cn(
                'min-h-10 shrink-0 rounded-full border-2 px-3.5 text-xs font-extrabold transition-all active:scale-95 tabular-nums',
                active
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400'
              )}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Frequency Filter Chips + Manage Gateway */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(['ALL', 'DAILY', 'WEEKLY', 'MONTHLY'] as FreqFilter[]).map((f) => {
            const active = freqFilter === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFreqFilter(f)}
                className={cn(
                  'min-h-9 shrink-0 rounded-lg border px-3 text-xs font-bold transition-colors',
                  active
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600'
                )}
              >
                {f === 'ALL' ? 'Any Plan' : PLAN_DEFAULTS[f].label}
              </button>
            );
          })}
        </div>

        <Link
          href="/customers"
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          title="Manage customers, add extra hands & view audit trail"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span>Manage</span>
        </Link>
      </div>

      {/* Hands List */}
      {customers.length === 0 ? (
        <Card className="p-6 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
            <UserPlus className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              No customers yet
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-600">
              Register your first market customer to start marking digital savings cards offline.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Button size="lg" onClick={onAddCustomer} className="w-full">
              <Plus className="h-5 w-5" />
              Add First Customer
            </Button>
            {mode === 'local' && (
              <Button
                variant="secondary"
                disabled={seeding}
                onClick={async () => {
                  setSeeding(true);
                  await seedDemoCustomers();
                  setSeeding(false);
                  onNotify(
                    'Loaded sample customers (including Mama Ngozi with 2 hands!).',
                    'success'
                  );
                }}
              >
                <Sparkles className="h-4 w-4 text-amber-600" />
                {seeding ? 'Loading Sample Data...' : 'Load Sample Market Customers'}
              </Button>
            )}
          </div>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-6 text-center">
          <p className="text-sm font-bold text-slate-700">
            No savings hands match your filter.
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => {
              setQuery('');
              setStatusFilter('ALL');
              setFreqFilter('ALL');
            }}
          >
            Reset Filters
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((entry) => {
            const { card, customer, totalHandsForCustomer } = entry;
            const summary = summariesByCardId.get(card.id);
            if (!summary) return null;

            const pct = Math.min(
              100,
              Math.round((summary.completedBoxesCount / Math.max(1, summary.totalBoxes)) * 100)
            );
            const nextIsCommission =
              summary.nextBoxNumber !== null &&
              card.commissionMode === 'BOX' &&
              card.commissionBoxNumbers.includes(summary.nextBoxNumber);

            return (
              <Card
                key={card.id}
                className={cn(
                  'overflow-hidden transition-all',
                  summary.isCycleComplete
                    ? 'border-amber-400 bg-amber-50/30'
                    : summary.isPaidToday
                      ? 'border-emerald-300'
                      : 'border-slate-200'
                )}
              >
                <div className="p-3.5">
                  <button
                    type="button"
                    onClick={() => onSelectCard(card.id)}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <div
                      className={cn(
                        'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-black',
                        summary.isPaidToday
                          ? 'bg-emerald-700 text-white'
                          : summary.isCycleComplete
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-900 text-white'
                      )}
                    >
                      {summary.isPaidToday ? (
                        <Check className="h-6 w-6 stroke-[3]" />
                      ) : (
                        getInitials(customer.name)
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-base font-extrabold text-slate-900">
                          {customer.name}
                        </h3>
                        <Badge variant={summary.isCycleComplete ? 'amber' : 'slate'}>
                          {PLAN_DEFAULTS[card.planFrequency].shortLabel}
                        </Badge>
                        {totalHandsForCustomer > 1 && (
                          <Badge variant="emerald" className="text-[10px] px-2 py-0">
                            {card.label}
                          </Badge>
                        )}
                        {summary.unsyncedCount > 0 && (
                          <Badge variant="amber" className="text-[10px] px-1.5 py-0">
                            <Clock className="h-3 w-3" />
                            Local
                          </Badge>
                        )}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-semibold text-slate-600">
                        {totalHandsForCustomer === 1 && card.label !== `${PLAN_DEFAULTS[card.planFrequency].label} Hand` && (
                          <span className="font-bold text-emerald-800">{card.label}</span>
                        )}
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Phone className="h-3 w-3" />
                          {customer.phone}
                        </span>
                        {customer.address && (
                          <span className="inline-flex min-w-0 items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span className="truncate">{customer.address}</span>
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5 space-y-1">
                        <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                          <span className="text-slate-700">
                            Box {summary.completedBoxesCount}/{summary.totalBoxes} · Cycle #{summary.currentCycle}
                          </span>
                          <span className="text-emerald-800">
                            {formatNaira(summary.withdrawableBalance)} saved
                            {summary.carriedOverBalance > 0 ? ' (rolled over)' : ''}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all duration-300',
                              summary.isCycleComplete ? 'bg-amber-500' : 'bg-emerald-600'
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </button>

                  <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-11 flex-1"
                      onClick={() => onSelectCard(card.id)}
                    >
                      Open Card
                    </Button>

                    {summary.isCycleComplete ? (
                      <Button
                        variant="amber"
                        size="sm"
                        className="min-h-11 flex-[1.4] font-extrabold"
                        onClick={() => onSelectCard(card.id)}
                      >
                        Full · Start Cycle #{summary.currentCycle + 1}
                      </Button>
                    ) : (
                      <Button
                        variant={summary.isPaidToday ? 'subtle' : nextIsCommission ? 'amber' : 'default'}
                        size="sm"
                        disabled={busyId === card.id}
                        className="min-h-11 flex-[1.4] font-extrabold tabular-nums"
                        onClick={() => void handleQuickMark(entry)}
                      >
                        {summary.isPaidToday ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Plus className="h-4 w-4 stroke-[3]" />
                        )}
                        {summary.isPaidToday
                          ? `Paid · Mark #${summary.nextBoxNumber}`
                          : `Mark #${summary.nextBoxNumber} · ${formatNaira(card.planAmount)}`}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Floating Add Customer Button */}
      <button
        type="button"
        onClick={onAddCustomer}
        aria-label="Add new customer"
        className="fixed bottom-24 right-4 z-20 flex h-14 items-center gap-2 rounded-2xl border-2 border-emerald-900 bg-emerald-700 px-4 text-sm font-extrabold text-white shadow-lg transition-transform active:scale-95"
      >
        <Plus className="h-5 w-5 stroke-[3]" />
        <span>New Customer</span>
      </button>

      {/* Double-Tap Same-Day Warning Confirmation */}
      <AnimatePresence>
        {duplicatePrompt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-3 sm:items-center"
            onClick={() => setDuplicatePrompt(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl border-2 border-amber-400 bg-white p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="rounded-2xl bg-amber-100 p-2.5 text-amber-800">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    Already Marked Today!
                  </h3>
                  <p className="mt-1 text-sm font-medium text-slate-700">
                    {duplicatePrompt.message}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => setDuplicatePrompt(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="amber"
                  className="flex-[1.4]"
                  onClick={() =>
                    void handleQuickMark(duplicatePrompt.entry, true)
                  }
                >
                  Yes, Mark Box #{duplicatePrompt.boxNumber}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
