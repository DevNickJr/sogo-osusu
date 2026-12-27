'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
  Crown,
  Undo2,
  Wallet,
} from 'lucide-react';
import {
  formatFullDateLabel,
  formatNaira,
  formatTime,
  toLocalDateString,
} from '@/app/lib/format';
import { PLAN_DEFAULTS } from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { Badge } from './ui/badge';
import { Card } from './ui/card';

export function EndOfDaySummary() {
  const { ledger } = useApp();
  const { getDailyReconciliation, customersById, cardsById, today } = ledger;

  const [selectedDateOverride, setSelectedDateOverride] = useState<string | null>(null);
  const selectedDate = selectedDateOverride ?? today;

  const summary = useMemo(
    () => getDailyReconciliation(selectedDate),
    [getDailyReconciliation, selectedDate]
  );

  function shiftDate(deltaDays: number) {
    if (!selectedDate) return;
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + deltaDays);
    const next = toLocalDateString(dt);
    if (next <= today) setSelectedDateOverride(next);
  }

  return (
    <div className="space-y-4 pb-28">
      {/* Date Selector */}
      <Card className="flex items-center justify-between gap-2 p-2.5">
        <button
          type="button"
          onClick={() => shiftDate(-1)}
          aria-label="Previous day"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-900 active:scale-95"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center">
          <span className="text-sm font-black text-slate-900">
            {formatFullDateLabel(selectedDate)}
          </span>
          <label className="relative flex cursor-pointer items-center gap-1 text-xs font-bold text-emerald-800">
            <Calendar className="h-3.5 w-3.5" />
            <span className="tabular-nums">{selectedDate}</span>
            <input
              type="date"
              max={today}
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDateOverride(e.target.value);
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={() => shiftDate(1)}
          disabled={selectedDate >= today}
          aria-label="Next day"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-900 active:scale-95 disabled:opacity-40"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </Card>

      {/* Main Cash Bag Reconciliation Card */}
      <div className="rounded-3xl border-2 border-slate-900 bg-slate-900 p-5 text-white shadow-md">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
          <Wallet className="h-4 w-4" />
          <span>Expected Cash in Bag</span>
        </div>
        <p className="mt-1 text-4xl font-black tracking-tight tabular-nums">
          {formatNaira(summary.expectedCashInBag)}
        </p>
        <p className="mt-1 text-xs font-medium text-slate-300">
          {summary.boxesMarkedCount} box{summary.boxesMarkedCount === 1 ? '' : 'es'} from{' '}
          {summary.uniqueCustomersPaid} customer{summary.uniqueCustomersPaid === 1 ? '' : 's'}
          {summary.cashPaidOut > 0
            ? ` · minus ${formatNaira(summary.cashPaidOut)} cash payouts`
            : ''}
        </p>

        {/* Breakdown Pills */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-emerald-700/90 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-100">
              Customer Savings
            </p>
            <p className="mt-0.5 text-xl font-black tabular-nums">
              {formatNaira(summary.customerSavingsCollected)}
            </p>
          </div>
          <div className="rounded-2xl bg-amber-600/95 p-3">
            <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-amber-50">
              <Crown className="h-3.5 w-3.5" />
              <span>Your Commission</span>
            </div>
            <p className="mt-0.5 text-xl font-black tabular-nums">
              {formatNaira(summary.collectorCommissionCollected)}
            </p>
          </div>
        </div>
      </div>

      {/* Physical Cash Math Summary */}
      <Card className="p-4 space-y-2.5 text-sm tabular-nums">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
          End-of-Day Cash Breakdown
        </h2>
        <div className="flex justify-between font-bold text-slate-700">
          <span>Gross Cash Collected</span>
          <span className="text-slate-900">{formatNaira(summary.totalCashCollected)}</span>
        </div>
        <div className="flex justify-between font-semibold text-slate-600">
          <span>• Customer Withdrawable Share</span>
          <span>{formatNaira(summary.customerSavingsCollected)}</span>
        </div>
        <div className="flex justify-between font-semibold text-amber-800">
          <span>• Collector Commission Share</span>
          <span>{formatNaira(summary.collectorCommissionCollected)}</span>
        </div>
        {summary.transferCollected > 0 && (
          <div className="flex justify-between text-xs font-semibold text-slate-500">
            <span>Bank Transfer Deposits (not in bag)</span>
            <span>{formatNaira(summary.transferCollected)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-red-800">
          <span>Cash Payouts Given Today</span>
          <span>− {formatNaira(summary.cashPaidOut)}</span>
        </div>
        {summary.transferPaidOut > 0 && (
          <div className="flex justify-between text-xs font-semibold text-slate-500">
            <span>Bank Transfer Payouts (not from bag)</span>
            <span>{formatNaira(summary.transferPaidOut)}</span>
          </div>
        )}
        <div className="flex justify-between border-t-2 border-slate-900 pt-2 text-base font-black text-slate-900">
          <span>Net Physical Cash to Count</span>
          <span>{formatNaira(summary.expectedCashInBag)}</span>
        </div>
      </Card>

      {/* Breakdown by Plan Frequency */}
      <Card className="p-4 space-y-2.5">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
          By Plan Type
        </h2>
        <div className="grid grid-cols-3 gap-2 tabular-nums">
          {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((freq) => {
            const bucket = summary.byFrequency[freq];
            return (
              <div
                key={freq}
                className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center"
              >
                <p className="text-[11px] font-extrabold text-slate-600">
                  {PLAN_DEFAULTS[freq].label}
                </p>
                <p className="mt-0.5 text-sm font-black text-slate-900">
                  {formatNaira(bucket.total)}
                </p>
                <p className="text-[10px] font-bold text-slate-500">
                  {bucket.count} box{bucket.count === 1 ? '' : 'es'}
                </p>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Chronological Ledger */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Transactions ({summary.entries.length})
          </h2>
        </div>

        {summary.entries.length === 0 ? (
          <div className="p-6 text-center text-sm font-semibold text-slate-500">
            No collections or payouts recorded for {formatFullDateLabel(selectedDate).toLowerCase()}.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {summary.entries.map((tx) => {
              const customer = customersById.get(tx.customerId);
              const card = cardsById.get(tx.cardId ?? tx.customerId);
              const isPayout = tx.type === 'PAYOUT';
              const isUnmark = tx.type === 'UNMARK_BOX';
              const isComm = tx.isCommissionBox || tx.commissionAmount > 0;
              return (
                <div key={tx.id} className="flex items-center gap-3 px-4 py-3">
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      isPayout || isUnmark
                        ? 'bg-red-100 text-red-700'
                        : isComm
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                    )}
                  >
                    {isUnmark ? (
                      <Undo2 className="h-5 w-5 stroke-[2.5]" />
                    ) : isPayout ? (
                      <ArrowUpRight className="h-5 w-5 stroke-[2.5]" />
                    ) : (
                      <ArrowDownLeft className="h-5 w-5 stroke-[2.5]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold text-slate-900">
                      {customer?.name ?? 'Unknown Customer'}
                      {card && (
                        <span className="ml-1.5 text-xs font-bold text-emerald-800">
                          · {card.label}
                        </span>
                      )}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-500">
                      <span>
                        {isPayout
                          ? `${tx.payoutType === 'FULL_CYCLE' ? 'Full Payout' : 'Partial Payout'} (${tx.paymentMethod || 'CASH'})`
                          : isUnmark
                            ? `Unmarked Box #${tx.boxNumber} · ${tx.note || 'Reversal'}`
                            : `Box #${tx.boxNumber} · Cycle #${tx.cycle}`}
                      </span>
                      <span>• {formatTime(tx.timestamp)}</span>
                      {tx.synced ? (
                        <span className="inline-flex items-center gap-0.5 text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-amber-700">
                          <Clock className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right tabular-nums">
                    <p
                      className={cn(
                        'text-sm font-black',
                        isPayout || isUnmark ? 'text-red-700' : 'text-emerald-800'
                      )}
                    >
                      {isPayout || isUnmark ? '−' : '+'}
                      {formatNaira(tx.amount)}
                    </p>
                    {!isPayout && !isUnmark && tx.commissionAmount > 0 && (
                      <Badge variant="amber" className="text-[9px] px-1.5 py-0">
                        Fee {formatNaira(tx.commissionAmount)}
                      </Badge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
