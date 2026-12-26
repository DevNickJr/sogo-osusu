'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  MapPin,
  Phone,
  RotateCcw,
  X,
} from 'lucide-react';
import type { LocalTransaction, PaymentMethod, PayoutType } from '@/app/lib/db';
import {
  formatNaira,
  formatShortDate,
  formatTime,
} from '@/app/lib/format';
import { PLAN_DEFAULTS } from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface DigitalCardModalProps {
  customerId: string | null;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function DigitalCardModal({
  customerId,
  onClose,
  onNotify,
}: DigitalCardModalProps) {
  const { ledger } = useApp();
  const { customersById, summariesByCustomerId, markBox, recordPayout } = ledger;

  const [selectedPaidTx, setSelectedPaidTx] = useState<LocalTransaction | null>(null);
  const [duplicateConfirmBox, setDuplicateConfirmBox] = useState<number | null>(null);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [payoutType, setPayoutType] = useState<PayoutType>('FULL_CYCLE');
  const [payoutAmountStr, setPayoutAmountStr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [startsNewCycle, setStartsNewCycle] = useState(true);
  const [payoutNote, setPayoutNote] = useState('');
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const customer = customerId ? customersById.get(customerId) ?? null : null;
  const summary = customerId ? summariesByCustomerId.get(customerId) ?? null : null;

  const boxes = useMemo(() => {
    if (!customer) return [];
    return Array.from({ length: customer.totalBoxes }, (_, i) => i + 1);
  }, [customer]);

  function openPayout(mode: PayoutType) {
    if (!summary) return;
    setPayoutType(mode);
    setStartsNewCycle(mode === 'FULL_CYCLE');
    setPayoutAmountStr(String(summary.withdrawableBalance));
    setPayoutNote('');
    setPayoutError(null);
    setShowPayoutForm(true);
    setSelectedPaidTx(null);
  }

  async function handleBoxTap(boxNumber: number, confirmDuplicateToday = false) {
    if (!customer || !summary) return;

    const existing = summary.markedBoxesMap.get(boxNumber);
    if (existing) {
      setSelectedPaidTx(existing);
      setShowPayoutForm(false);
      return;
    }

    setBusy(true);
    const res = await markBox(customer.id, {
      boxNumber,
      confirmDuplicateToday,
    });
    setBusy(false);

    if (res.ok) {
      setDuplicateConfirmBox(null);
      setSelectedPaidTx(null);
      onNotify(
        `Box #${boxNumber} marked (${formatNaira(res.data.amount)})${res.data.isCommissionBox ? ' · Commission' : ''}`,
        'success'
      );
      return;
    }

    if (res.code === 'ALREADY_MARKED_TODAY') {
      setDuplicateConfirmBox(boxNumber);
      return;
    }

    onNotify(res.message, res.code === 'CARD_FULL' ? 'warning' : 'error');
  }

  async function handleSubmitPayout(e: FormEvent) {
    e.preventDefault();
    if (!customer || !summary) return;
    setPayoutError(null);

    const amount = Math.round(Number(payoutAmountStr) || 0);
    if (amount <= 0) {
      setPayoutError('Enter a payout amount greater than ₦0.');
      return;
    }
    if (amount > summary.withdrawableBalance) {
      setPayoutError(
        `Cannot exceed withdrawable balance of ${formatNaira(summary.withdrawableBalance)}.`
      );
      return;
    }

    setBusy(true);
    const res = await recordPayout(customer.id, {
      amount,
      payoutType,
      startsNewCycle,
      paymentMethod,
      note: payoutNote,
    });
    setBusy(false);

    if (!res.ok) {
      setPayoutError(res.message);
      return;
    }

    setShowPayoutForm(false);
    setSelectedPaidTx(null);
    onNotify(
      startsNewCycle
        ? `Paid out ${formatNaira(amount)} & reset card for Cycle #${summary.currentCycle + 1}!`
        : `Recorded partial payout of ${formatNaira(amount)}.`,
      'success'
    );
  }

  // Grid columns tuned for mobile one-handed legibility
  const gridColsClass =
    customer && customer.totalBoxes <= 5
      ? 'grid-cols-2 sm:grid-cols-3 gap-3'
      : customer && customer.totalBoxes <= 12
        ? 'grid-cols-4 gap-2.5'
        : 'grid-cols-5 sm:grid-cols-6 gap-2';

  const nextBoxIsCommission =
    Boolean(customer && summary?.nextBoxNumber) &&
    customer!.commissionMode === 'BOX' &&
    customer!.commissionBoxNumbers.includes(summary!.nextBoxNumber!);

  return (
    <AnimatePresence>
      {customer && summary && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 sm:items-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-[#f5f7f4] shadow-2xl sm:rounded-3xl"
          >
            {/* Top Header */}
            <div className="border-b-2 border-slate-200 bg-white px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="truncate text-xl font-black text-slate-900">
                      {customer.name}
                    </h2>
                    <Badge variant="emerald">Cycle #{summary.currentCycle}</Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-bold text-slate-600">
                    <a
                      href={`tel:${customer.phone}`}
                      className="inline-flex items-center gap-1 text-emerald-800 underline decoration-emerald-300 tabular-nums"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {customer.phone}
                    </a>
                    {customer.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {customer.address}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-500 tabular-nums">
                    {PLAN_DEFAULTS[customer.planFrequency].label} ·{' '}
                    {formatNaira(customer.planAmount)} / box · {customer.totalBoxes} boxes
                    {customer.commissionMode === 'BOX'
                      ? customer.commissionBoxNumbers.length > 0
                        ? ` · Fee box: ${customer.commissionBoxNumbers.map((b) => `#${b}`).join(', ')}`
                        : ' · No fee'
                      : ` · Fixed fee: ${formatNaira(customer.commissionAmount)}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close card"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Balance Strip */}
              <div className="mt-3.5 grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
                    Withdrawable
                  </p>
                  <p className="mt-0.5 text-base font-black text-emerald-950">
                    {formatNaira(summary.withdrawableBalance)}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-amber-900">
                    Collector Fee
                  </p>
                  <p className="mt-0.5 text-base font-black text-amber-950">
                    {formatNaira(summary.totalCommissionCollected)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-100 p-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                    Progress
                  </p>
                  <p className="mt-0.5 text-base font-black text-slate-900">
                    {summary.completedBoxesCount}/{summary.totalBoxes}
                  </p>
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {/* Legend */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded bg-emerald-700" />
                  Paid Savings
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded bg-amber-500" />
                  Commission Box
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded border-2 border-emerald-700 bg-white" />
                  Next Box
                </span>
              </div>

              {/* Visual Savings Card Grid */}
              <div className={cn('grid', gridColsClass)}>
                {boxes.map((boxNum) => {
                  const tx = summary.markedBoxesMap.get(boxNum);
                  const isPaid = Boolean(tx);
                  const isPlannedComm =
                    customer.commissionMode === 'BOX' &&
                    customer.commissionBoxNumbers.includes(boxNum);
                  const isNext = !isPaid && summary.nextBoxNumber === boxNum;
                  const isSelected = selectedPaidTx?.boxNumber === boxNum;

                  return (
                    <motion.button
                      key={boxNum}
                      type="button"
                      whileTap={{ scale: 0.93 }}
                      disabled={busy}
                      onClick={() => void handleBoxTap(boxNum)}
                      aria-label={`Box ${boxNum}${isPaid ? ', paid' : ''}${isPlannedComm ? ', collector commission' : ''}`}
                      className={cn(
                        'relative flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 p-1.5 text-center transition-all tabular-nums',
                        isPaid && isPlannedComm
                          ? 'border-amber-700 bg-amber-500 text-white shadow-sm'
                          : isPaid
                            ? 'border-emerald-800 bg-emerald-700 text-white shadow-sm'
                            : isNext && isPlannedComm
                              ? 'border-amber-600 bg-amber-50 text-amber-950 ring-2 ring-amber-400'
                              : isNext
                                ? 'border-emerald-700 bg-white text-emerald-900 ring-2 ring-emerald-500/40'
                                : isPlannedComm
                                  ? 'border-dashed border-amber-500 bg-amber-50/70 text-amber-900'
                                  : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400',
                        isSelected && 'ring-4 ring-slate-900/30'
                      )}
                    >
                      <span className="text-sm font-black leading-none">
                        {boxNum}
                      </span>
                      {isPaid ? (
                        <span className="mt-1 flex items-center gap-0.5 text-[9px] font-extrabold uppercase tracking-tight">
                          {isPlannedComm ? (
                            <>
                              <Crown className="h-3 w-3" /> Fee
                            </>
                          ) : (
                            <>
                              <Check className="h-3 w-3 stroke-[3]" /> Paid
                            </>
                          )}
                        </span>
                      ) : isPlannedComm ? (
                        <span className="mt-1 flex items-center gap-0.5 text-[9px] font-extrabold uppercase text-amber-800">
                          <Crown className="h-3 w-3" /> Fee
                        </span>
                      ) : isNext ? (
                        <span className="mt-1 text-[9px] font-extrabold uppercase text-emerald-700">
                          Next
                        </span>
                      ) : (
                        <span className="mt-1 text-[9px] font-semibold text-slate-400">
                          {formatNaira(customer.planAmount)}
                        </span>
                      )}
                      {tx && !tx.synced && (
                        <span
                          title="Saved locally, pending sync"
                          className="absolute right-1 top-1 h-2 w-2 rounded-full bg-white ring-1 ring-amber-600"
                        />
                      )}
                    </motion.button>
                  );
                })}
              </div>

              {/* Selected Paid Box Receipt Details */}
              <AnimatePresence>
                {selectedPaidTx && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="rounded-2xl border-2 border-slate-300 bg-white p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-slate-900">
                        Box #{selectedPaidTx.boxNumber} Receipt
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedPaidTx(null)}
                        className="font-bold text-slate-500"
                      >
                        Close
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-semibold text-slate-600 tabular-nums">
                      <span>Amount: {formatNaira(selectedPaidTx.amount)}</span>
                      <span>Savings: {formatNaira(selectedPaidTx.savingsAmount)}</span>
                      <span className="text-amber-800">
                        Fee: {formatNaira(selectedPaidTx.commissionAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1 text-[11px] font-bold text-slate-500">
                      <span>
                        {formatShortDate(selectedPaidTx.localDate)} ·{' '}
                        {formatTime(selectedPaidTx.timestamp)}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1',
                          selectedPaidTx.synced ? 'text-emerald-700' : 'text-amber-700'
                        )}
                      >
                        {selectedPaidTx.synced ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Synced
                          </>
                        ) : (
                          <>
                            <Clock className="h-3.5 w-3.5" /> Pending sync
                          </>
                        )}
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Inline Double-Tap Confirmation */}
              <AnimatePresence>
                {duplicateConfirmBox !== null && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 space-y-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
                      <div className="text-xs font-bold text-amber-950">
                        <p className="text-sm font-black">Already Marked Today</p>
                        <p className="mt-0.5 font-semibold">
                          Confirm if {customer.name} is making an extra/catch-up payment for Box #{duplicateConfirmBox}.
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="flex-1"
                        onClick={() => setDuplicateConfirmBox(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="amber"
                        size="sm"
                        className="flex-1"
                        disabled={busy}
                        onClick={() => void handleBoxTap(duplicateConfirmBox, true)}
                      >
                        Confirm Box #{duplicateConfirmBox}
                      </Button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Payout / Cycle Reset Panel */}
              <AnimatePresence>
                {showPayoutForm && (
                  <motion.form
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 10 }}
                    onSubmit={(e) => void handleSubmitPayout(e)}
                    className="rounded-2xl border-2 border-slate-900 bg-white p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-black text-slate-900">
                        Record Customer Payout
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowPayoutForm(false)}
                        className="text-xs font-bold text-slate-500"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPayoutType('FULL_CYCLE');
                          setStartsNewCycle(true);
                          setPayoutAmountStr(String(summary.withdrawableBalance));
                        }}
                        className={cn(
                          'min-h-11 rounded-xl border-2 px-2 text-xs font-extrabold',
                          payoutType === 'FULL_CYCLE'
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 text-slate-700'
                        )}
                      >
                        Full Payout &amp; Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPayoutType('PARTIAL');
                          setStartsNewCycle(false);
                        }}
                        className={cn(
                          'min-h-11 rounded-xl border-2 px-2 text-xs font-extrabold',
                          payoutType === 'PARTIAL'
                            ? 'border-amber-600 bg-amber-50 text-amber-950'
                            : 'border-slate-200 text-slate-700'
                        )}
                      >
                        Partial / Early
                      </button>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs font-extrabold text-slate-700">
                        Payout Amount (Max {formatNaira(summary.withdrawableBalance)})
                      </span>
                      <Input
                        required
                        type="number"
                        min={1}
                        max={summary.withdrawableBalance}
                        inputMode="numeric"
                        value={payoutAmountStr}
                        onChange={(e) => setPayoutAmountStr(e.target.value)}
                        className="tabular-nums font-black"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      {(['CASH', 'TRANSFER'] as PaymentMethod[]).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={cn(
                            'min-h-10 rounded-lg border-2 text-xs font-extrabold',
                            paymentMethod === method
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          )}
                        >
                          {method === 'CASH' ? 'Paid Cash (from Bag)' : 'Bank Transfer'}
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={startsNewCycle}
                        onChange={(e) => setStartsNewCycle(e.target.checked)}
                        className="h-4 w-4 accent-emerald-700"
                      />
                      <span>Close Cycle #{summary.currentCycle} &amp; reset card to Cycle #{summary.currentCycle + 1}</span>
                    </label>

                    <Input
                      value={payoutNote}
                      onChange={(e) => setPayoutNote(e.target.value)}
                      placeholder="Optional note (e.g., collected by spouse)"
                      className="min-h-11 text-sm"
                    />

                    {payoutError && (
                      <p className="rounded-xl bg-red-50 p-2.5 text-xs font-bold text-red-800 border border-red-300">
                        {payoutError}
                      </p>
                    )}

                    <Button type="submit" size="lg" className="w-full" disabled={busy}>
                      <RotateCcw className="h-4 w-4" />
                      {busy ? 'Recording...' : 'Confirm Payout'}
                    </Button>
                  </motion.form>
                )}
              </AnimatePresence>

              {/* Cycle History */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Recent Events ({summary.allTransactions.length})
                </h3>
                {summary.allTransactions.length === 0 ? (
                  <p className="text-xs font-medium text-slate-500">No activity recorded yet.</p>
                ) : (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {[...summary.allTransactions]
                      .reverse()
                      .slice(0, 15)
                      .map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-2 text-xs tabular-nums"
                        >
                          <div className="flex items-center gap-1.5 font-bold text-slate-800">
                            {tx.type === 'CREATE_CUSTOMER' && <span>Enrolled (Cycle #{tx.cycle})</span>}
                            {tx.type === 'MARK_BOX' && (
                              <span>
                                Box #{tx.boxNumber} · C{tx.cycle}
                                {tx.isCommissionBox ? ' (Fee)' : ''}
                              </span>
                            )}
                            {tx.type === 'PAYOUT' && (
                              <span className="text-red-700">
                                Payout · C{tx.cycle}
                                {tx.startsNewCycle ? ' (Reset)' : ''}
                              </span>
                            )}
                            {!tx.synced && <Clock className="h-3 w-3 text-amber-600" />}
                          </div>
                          <span
                            className={cn(
                              'font-black',
                              tx.type === 'PAYOUT' ? 'text-red-700' : 'text-emerald-800'
                            )}
                          >
                            {tx.type === 'CREATE_CUSTOMER'
                              ? formatShortDate(tx.localDate)
                              : `${tx.type === 'PAYOUT' ? '−' : '+'}${formatNaira(tx.amount)}`}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Sticky Thumb Action Bar */}
            <div className="border-t-2 border-slate-200 bg-white px-4 py-3 pb-safe">
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  className="flex-1"
                  disabled={summary.withdrawableBalance <= 0}
                  onClick={() => openPayout(summary.isCycleComplete ? 'FULL_CYCLE' : 'PARTIAL')}
                >
                  <ArrowUpRight className="h-4 w-4" />
                  Payout
                </Button>

                {summary.isCycleComplete ? (
                  <Button
                    variant="amber"
                    size="lg"
                    className="flex-[1.6]"
                    onClick={() => openPayout('FULL_CYCLE')}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reset Card ({formatNaira(summary.withdrawableBalance)})
                  </Button>
                ) : (
                  <Button
                    variant={nextBoxIsCommission ? 'amber' : 'default'}
                    size="lg"
                    className="flex-[1.6] tabular-nums"
                    disabled={busy || summary.nextBoxNumber === null}
                    onClick={() =>
                      summary.nextBoxNumber !== null &&
                      void handleBoxTap(summary.nextBoxNumber)
                    }
                  >
                    <Check className="h-5 w-5 stroke-[2.5]" />
                    Mark #{summary.nextBoxNumber} · {formatNaira(customer.planAmount)}
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
