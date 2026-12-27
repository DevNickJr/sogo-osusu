'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Layers,
  Lock,
  MapPin,
  Minus,
  Phone,
  Plus,
  RotateCcw,
  Settings2,
  Undo2,
  X,
} from 'lucide-react';
import type { LocalTransaction, PaymentMethod, PayoutType } from '@/app/lib/db';
import { formatNaira, formatShortDate, formatTime } from '@/app/lib/format';
import { PLAN_DEFAULTS, splitBoxContribution } from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface DigitalCardModalProps {
  cardId: string | null;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function DigitalCardModal({
  cardId,
  onClose,
  onNotify,
}: DigitalCardModalProps) {
  const { ledger } = useApp();
  const {
    customersById,
    cardsById,
    summariesByCardId,
    markBox,
    markBoxesBulk,
    unmarkBox,
    recordPayout,
    startNextCycle,
  } = ledger;

  const [selectedPaidTx, setSelectedPaidTx] = useState<LocalTransaction | null>(null);
  const [unmarkTargetTx, setUnmarkTargetTx] = useState<LocalTransaction | null>(null);
  const [unmarkReason, setUnmarkReason] = useState('');
  const [unmarkError, setUnmarkError] = useState<string | null>(null);
  const [duplicateConfirmBox, setDuplicateConfirmBox] = useState<number | null>(null);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [showBulkForm, setShowBulkForm] = useState(false);
  const [bulkCount, setBulkCount] = useState(7);
  const [bulkPaymentMethod, setBulkPaymentMethod] = useState<PaymentMethod>('CASH');
  const [bulkNote, setBulkNote] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [payoutType, setPayoutType] = useState<PayoutType>('FULL_CYCLE');
  const [payoutAmountStr, setPayoutAmountStr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [payoutNote, setPayoutNote] = useState('');
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [inlineBanner, setInlineBanner] = useState<{
    message: string;
    tone: 'success' | 'warning' | 'error';
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const card = cardId ? cardsById.get(cardId) ?? null : null;
  const customer = card ? customersById.get(card.customerId) ?? null : null;
  const summary = cardId ? summariesByCardId.get(cardId) ?? null : null;

  const boxes = useMemo(() => {
    if (!card) return [];
    return Array.from({ length: card.totalBoxes }, (_, i) => i + 1);
  }, [card]);

  const unmarkedBoxes = useMemo(() => {
    if (!card || !summary) return [];
    return boxes.filter((b) => !summary.markedBoxesMap.has(b));
  }, [boxes, card, summary]);

  const bulkPresets = useMemo(() => {
    if (!card) return [];
    const max = unmarkedBoxes.length;
    if (max <= 0) return [];

    const candidates =
      card.planFrequency === 'DAILY'
        ? [
            { count: 3, label: '3 days' },
            { count: 5, label: '5 days' },
            { count: 7, label: '1 week (7)' },
            { count: 14, label: '2 wks (14)' },
          ]
        : card.planFrequency === 'WEEKLY'
          ? [
              { count: 2, label: '2 weeks' },
              { count: 3, label: '3 weeks' },
            ]
          : [
              { count: 2, label: '2 months' },
              { count: 3, label: '3 months' },
              { count: 6, label: '6 months' },
            ];

    const list = candidates.filter((p) => p.count < max);
    list.push({ count: max, label: `Rest (${max})` });
    return list;
  }, [card, unmarkedBoxes.length]);

  const bulkPreview = useMemo(() => {
    if (!card || !summary) {
      return { targetBoxes: [] as number[], totalAmount: 0, totalSavings: 0, totalCommission: 0 };
    }
    const clamped = Math.max(0, Math.min(bulkCount, unmarkedBoxes.length));
    const targetBoxes = unmarkedBoxes.slice(0, clamped);
    let runningComm = summary.totalCommissionCollected;
    let totalSavings = 0;
    let totalCommission = 0;
    for (const boxNum of targetBoxes) {
      const split = splitBoxContribution(card, boxNum, runningComm);
      runningComm += split.commissionAmount;
      totalSavings += split.savingsAmount;
      totalCommission += split.commissionAmount;
    }
    return {
      targetBoxes,
      totalAmount: targetBoxes.length * card.planAmount,
      totalSavings,
      totalCommission,
    };
  }, [card, summary, bulkCount, unmarkedBoxes]);

  function showBanner(message: string, tone: 'success' | 'warning' | 'error' = 'success') {
    setInlineBanner({ message, tone });
    onNotify(message, tone);
  }

  function handleClose() {
    setShowPayoutForm(false);
    setShowBulkForm(false);
    setBulkError(null);
    setSelectedPaidTx(null);
    setUnmarkTargetTx(null);
    setUnmarkReason('');
    setUnmarkError(null);
    setDuplicateConfirmBox(null);
    setPayoutError(null);
    setInlineBanner(null);
    onClose();
  }

  function openBulkMark() {
    if (!card || unmarkedBoxes.length === 0) return;
    const defaultCount =
      card.planFrequency === 'DAILY' ? 7 : card.planFrequency === 'WEEKLY' ? 2 : 2;
    setBulkCount(Math.min(defaultCount, unmarkedBoxes.length));
    setBulkPaymentMethod('CASH');
    setBulkNote('');
    setBulkError(null);
    setShowPayoutForm(false);
    setSelectedPaidTx(null);
    setUnmarkTargetTx(null);
    setUnmarkReason('');
    setUnmarkError(null);
    setDuplicateConfirmBox(null);
    setShowBulkForm(true);
  }

  async function handleSubmitBulkMark(e: FormEvent) {
    e.preventDefault();
    if (!card || !summary) return;
    setBulkError(null);

    if (bulkPreview.targetBoxes.length === 0) {
      setBulkError('Select at least 1 box to mark.');
      return;
    }

    setBusy(true);
    try {
      const res = await markBoxesBulk(card.id, {
        count: bulkPreview.targetBoxes.length,
        paymentMethod: bulkPaymentMethod,
        note: bulkNote,
      });

      if (!res.ok) {
        setBulkError(res.message);
        return;
      }

      setShowBulkForm(false);
      const boxesList = res.data.boxNumbers;
      const rangeLabel =
        boxesList.length === 1
          ? `Box #${boxesList[0]}`
          : `Boxes #${boxesList[0]}–#${boxesList[boxesList.length - 1]} (${boxesList.length})`;

      showBanner(
        `Marked ${rangeLabel} · ${formatNaira(res.data.totalAmount)}${
          res.data.totalCommission > 0
            ? ` (incl. ${formatNaira(res.data.totalCommission)} fee)`
            : ''
        }`,
        'success'
      );
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Unable to bulk mark boxes.');
    } finally {
      setBusy(false);
    }
  }

  function openPayout(mode: PayoutType) {
    if (!summary) return;
    if (summary.withdrawableBalance <= 0) {
      showBanner('No withdrawable balance yet. Mark customer savings boxes first.', 'warning');
      return;
    }
    setPayoutType(mode);
    setPayoutAmountStr(mode === 'FULL_CYCLE' ? String(summary.withdrawableBalance) : '');
    setPayoutNote('');
    setPayoutError(null);
    setSelectedPaidTx(null);
    setUnmarkTargetTx(null);
    setUnmarkReason('');
    setUnmarkError(null);
    setDuplicateConfirmBox(null);
    setShowBulkForm(false);
    setShowPayoutForm(true);
  }

  async function handleBoxTap(boxNumber: number, confirmDuplicateToday = false) {
    if (!card || !summary) return;

    const existing = summary.markedBoxesMap.get(boxNumber);
    if (existing) {
      setSelectedPaidTx(existing);
      setShowPayoutForm(false);
      return;
    }

    setBusy(true);
    try {
      const res = await markBox(card.id, {
        boxNumber,
        confirmDuplicateToday,
      });

      if (res.ok) {
        setDuplicateConfirmBox(null);
        setSelectedPaidTx(null);
        showBanner(
          `Marked Box #${boxNumber} (${formatNaira(res.data.amount)})${res.data.isCommissionBox ? ' · Commission' : ''}`,
          'success'
        );
        return;
      }

      if (res.code === 'ALREADY_MARKED_TODAY') {
        setDuplicateConfirmBox(boxNumber);
        return;
      }

      showBanner(res.message, res.code === 'CARD_FULL' ? 'warning' : 'error');
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'Unable to mark box right now.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleStartNextCycle() {
    if (!card || !summary) return;
    setBusy(true);
    try {
      const res = await startNextCycle(card.id);
      if (!res.ok) {
        showBanner(res.message, 'error');
        return;
      }
      setSelectedPaidTx(null);
      setDuplicateConfirmBox(null);
      showBanner(
        `Started Cycle #${res.data.newCycle}! ${formatNaira(res.data.carriedOverBalance)} carried over with no payout.`,
        'success'
      );
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'Unable to start next cycle.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmUnmark(e: FormEvent) {
    e.preventDefault();
    if (!card || !unmarkTargetTx || typeof unmarkTargetTx.boxNumber !== 'number') return;
    setUnmarkError(null);

    const trimmed = unmarkReason.trim();
    if (trimmed.length < 3) {
      setUnmarkError('Please enter a reason (at least 3 characters) for the audit trail.');
      return;
    }

    setBusy(true);
    try {
      const res = await unmarkBox(card.id, unmarkTargetTx.boxNumber, trimmed);
      if (!res.ok) {
        setUnmarkError(res.message);
        return;
      }
      const boxNo = unmarkTargetTx.boxNumber;
      const amt = unmarkTargetTx.amount;
      setUnmarkTargetTx(null);
      setUnmarkReason('');
      setSelectedPaidTx(null);
      showBanner(`Unmarked Box #${boxNo} (−${formatNaira(amt)}) · Reason logged.`, 'warning');
    } catch (err) {
      setUnmarkError(err instanceof Error ? err.message : 'Unable to unmark box.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitPayout(e: FormEvent) {
    e.preventDefault();
    if (!card || !summary) return;
    setPayoutError(null);

    const isFull = payoutType === 'FULL_CYCLE';
    const amount = isFull
      ? summary.withdrawableBalance
      : Math.round(Number(payoutAmountStr) || 0);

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
    if (!isFull && amount === summary.withdrawableBalance) {
      setPayoutError(
        'That is the full balance — switch to "Full Payout & Reset" to pay out everything and reset the card.'
      );
      return;
    }

    const shouldResetCycle = isFull;

    setBusy(true);
    try {
      const res = await recordPayout(card.id, {
        amount,
        payoutType,
        startsNewCycle: shouldResetCycle,
        paymentMethod,
        note: payoutNote,
      });

      if (!res.ok) {
        setPayoutError(res.message);
        return;
      }

      setShowPayoutForm(false);
      setSelectedPaidTx(null);
      showBanner(
        shouldResetCycle
          ? `Paid out ${formatNaira(amount)} & reset card for Cycle #${summary.currentCycle + 1}!`
          : `Recorded partial payout of ${formatNaira(amount)}. Remaining balance: ${formatNaira(summary.withdrawableBalance - amount)}.`,
        'success'
      );
    } catch (err) {
      setPayoutError(
        err instanceof Error ? err.message : 'Unable to record payout right now.'
      );
    } finally {
      setBusy(false);
    }
  }

  const gridColsClass =
    card && card.totalBoxes <= 5
      ? 'grid-cols-2 sm:grid-cols-3 gap-3'
      : card && card.totalBoxes <= 12
        ? 'grid-cols-4 gap-2.5'
        : 'grid-cols-5 sm:grid-cols-6 gap-2';

  const nextBoxIsCommission =
    Boolean(card && summary?.nextBoxNumber) &&
    card!.commissionMode === 'BOX' &&
    card!.commissionBoxNumbers.includes(summary!.nextBoxNumber!);

  return (
    <AnimatePresence>
      {card && customer && summary && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 sm:items-center sm:p-4"
          onClick={handleClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-[#f5f7f4] shadow-2xl sm:rounded-3xl"
          >
            {/* Top Header */}
            <div className="border-b-2 border-slate-200 bg-white px-5 py-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="truncate text-xl font-black text-slate-900">
                      {customer.name}
                    </h2>
                    <Badge variant="slate">{card.label}</Badge>
                    <Badge variant="emerald">Cycle #{summary.currentCycle}</Badge>
                    {(!customer.active || !card.active) && <Badge variant="red">Paused</Badge>}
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
                    {PLAN_DEFAULTS[card.planFrequency].label} ·{' '}
                    {formatNaira(card.planAmount)} / box · {card.totalBoxes} boxes
                    {card.commissionMode === 'BOX'
                      ? card.commissionBoxNumbers.length > 0
                        ? ` · Fee: ${card.commissionBoxNumbers.map((b) => `#${b}`).join(', ')}`
                        : ' · No fee'
                      : ` · Fee: ${formatNaira(card.commissionAmount)}`}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Link
                    href={`/customers/${customer.id}`}
                    onClick={handleClose}
                    className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-100"
                    title="Manage details & audit trail"
                  >
                    <Settings2 className="h-4 w-4" />
                    <span className="hidden sm:inline">Manage</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleClose}
                    aria-label="Close card"
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Balance Strip */}
              <div className="mt-3 grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
                    Withdrawable
                  </p>
                  <p className="mt-0.5 text-base font-black text-emerald-950">
                    {formatNaira(summary.withdrawableBalance)}
                  </p>
                  {summary.carriedOverBalance > 0 && (
                    <p className="text-[9px] font-bold text-emerald-700 leading-tight">
                      incl. {formatNaira(summary.carriedOverBalance)} prev
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-amber-900">
                    Cycle #{summary.currentCycle} Fee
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

              {summary.isCycleComplete && !showPayoutForm && !showBulkForm && (
                <div className="mt-2.5 flex items-start gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-950">
                  <CalendarPlus className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Cycle #{summary.currentCycle} is full ({summary.totalBoxes}/{summary.totalBoxes}). Start Cycle #{summary.currentCycle + 1} to keep their savings rolling, or tap Payout only when they ask for money.
                  </span>
                </div>
              )}

              {/* Always-visible inline status banner inside card */}
              <AnimatePresence>
                {inlineBanner && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div
                      className={cn(
                        'mt-2.5 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-extrabold',
                        inlineBanner.tone === 'success' &&
                          'border-emerald-300 bg-emerald-100 text-emerald-950',
                        inlineBanner.tone === 'warning' &&
                          'border-amber-400 bg-amber-100 text-amber-950',
                        inlineBanner.tone === 'error' &&
                          'border-red-300 bg-red-100 text-red-950'
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        {inlineBanner.tone === 'success' ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                        )}
                        {inlineBanner.message}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInlineBanner(null)}
                        className="shrink-0 opacity-70 hover:opacity-100"
                        aria-label="Dismiss message"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Body: switches cleanly between Visual Card Grid, Bulk Mark View, and Payout View */}
            {showBulkForm ? (
              <form
                onSubmit={(e) => void handleSubmitBulkMark(e)}
                className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowBulkForm(false);
                    setBulkError(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 hover:text-slate-900"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to Digital Card
                </button>

                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    Bulk Mark Boxes
                  </h3>
                  <p className="text-xs font-semibold text-slate-600 tabular-nums">
                    {unmarkedBoxes.length} box{unmarkedBoxes.length === 1 ? '' : 'es'} left in Cycle #{summary.currentCycle} · {formatNaira(card.planAmount)} each
                  </p>
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap gap-2">
                  {bulkPresets.map((preset) => (
                    <button
                      key={preset.count}
                      type="button"
                      onClick={() => {
                        setBulkCount(preset.count);
                        setBulkError(null);
                      }}
                      className={cn(
                        'min-h-10 rounded-xl border-2 px-3 text-xs font-extrabold tabular-nums transition-colors',
                        bulkCount === preset.count
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400'
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Stepper + Input */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease box count"
                    disabled={bulkCount <= 1}
                    onClick={() => setBulkCount((prev) => Math.max(1, prev - 1))}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-slate-300 bg-white text-slate-900 disabled:opacity-40 active:scale-95"
                  >
                    <Minus className="h-5 w-5" />
                  </button>
                  <Input
                    type="number"
                    min={1}
                    max={unmarkedBoxes.length}
                    inputMode="numeric"
                    value={bulkCount}
                    onChange={(e) => {
                      const val = Math.floor(Number(e.target.value) || 0);
                      setBulkCount(Math.max(0, Math.min(unmarkedBoxes.length, val)));
                      setBulkError(null);
                    }}
                    className="text-center text-lg font-black tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Increase box count"
                    disabled={bulkCount >= unmarkedBoxes.length}
                    onClick={() =>
                      setBulkCount((prev) => Math.min(unmarkedBoxes.length, prev + 1))
                    }
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-slate-300 bg-white text-slate-900 disabled:opacity-40 active:scale-95"
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                </div>

                {/* Live Exact Preview */}
                <div className="rounded-2xl border-2 border-emerald-700 bg-emerald-50 p-4 space-y-2 tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">
                      Total to Collect
                    </span>
                    <span className="text-2xl font-black text-emerald-950">
                      {formatNaira(bulkPreview.totalAmount)}
                    </span>
                  </div>
                  <div className="space-y-1 border-t border-emerald-200 pt-2 text-xs font-bold">
                    <div className="flex justify-between text-emerald-900">
                      <span>Customer Savings Share</span>
                      <span>{formatNaira(bulkPreview.totalSavings)}</span>
                    </div>
                    <div className="flex justify-between text-amber-800">
                      <span>Collector Commission Share</span>
                      <span>{formatNaira(bulkPreview.totalCommission)}</span>
                    </div>
                    {bulkPreview.targetBoxes.length > 0 && (
                      <div className="pt-1 text-[11px] font-semibold text-emerald-800">
                        Boxes:{' '}
                        {bulkPreview.targetBoxes.map((b) => `#${b}`).join(', ')}
                      </div>
                    )}
                  </div>
                </div>

                {/* Payment Method */}
                <div className="grid grid-cols-2 gap-2">
                  {(['CASH', 'TRANSFER'] as PaymentMethod[]).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setBulkPaymentMethod(method)}
                      className={cn(
                        'min-h-11 rounded-xl border-2 text-xs font-extrabold transition-colors',
                        bulkPaymentMethod === method
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      )}
                    >
                      {method === 'CASH' ? 'Cash (in Bag)' : 'Bank Transfer'}
                    </button>
                  ))}
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Optional Note
                  </span>
                  <Input
                    value={bulkNote}
                    onChange={(e) => setBulkNote(e.target.value)}
                    placeholder="e.g., 1 week upfront payment"
                    className="min-h-11 text-sm"
                  />
                </label>

                {bulkError && (
                  <div className="flex items-center gap-2 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-xs font-bold text-red-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
                    <span>{bulkError}</span>
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    className="flex-1"
                    onClick={() => setShowBulkForm(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    className="flex-[1.7] tabular-nums"
                    disabled={busy || bulkPreview.targetBoxes.length === 0}
                  >
                    <Layers className="h-4 w-4" />
                    {busy
                      ? 'Saving...'
                      : `Mark ${bulkPreview.targetBoxes.length} · ${formatNaira(bulkPreview.totalAmount)}`}
                  </Button>
                </div>
              </form>
            ) : showPayoutForm ? (
              <form
                onSubmit={(e) => void handleSubmitPayout(e)}
                className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowPayoutForm(false);
                    setPayoutError(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 hover:text-slate-900"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to Digital Card
                </button>

                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    Record Customer Payout
                  </h3>
                  <p className="text-xs font-semibold text-slate-600 tabular-nums">
                    Available to withdraw: {formatNaira(summary.withdrawableBalance)} (collector fee excluded)
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutType('FULL_CYCLE');
                      setPayoutAmountStr(String(summary.withdrawableBalance));
                      setPayoutError(null);
                    }}
                    className={cn(
                      'min-h-12 rounded-xl border-2 px-3 text-xs font-extrabold transition-colors',
                      payoutType === 'FULL_CYCLE'
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-300 bg-white text-slate-800'
                    )}
                  >
                    Full Payout &amp; Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutType('PARTIAL');
                      setPayoutAmountStr('');
                      setPayoutError(null);
                    }}
                    className={cn(
                      'min-h-12 rounded-xl border-2 px-3 text-xs font-extrabold transition-colors',
                      payoutType === 'PARTIAL'
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-slate-300 bg-white text-slate-800'
                    )}
                  >
                    Partial / Early
                  </button>
                </div>

                {payoutType === 'FULL_CYCLE' ? (
                  <div className="rounded-2xl border-2 border-emerald-700 bg-emerald-50 p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">
                        Exact Full Payout (Locked)
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-200 px-2 py-0.5 text-[10px] font-extrabold text-emerald-950">
                        <Lock className="h-3 w-3" /> Not Editable
                      </span>
                    </div>
                    <p className="text-3xl font-black text-emerald-950 tabular-nums">
                      {formatNaira(summary.withdrawableBalance)}
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-800">
                      Pays out 100% of withdrawable savings and resets card to Cycle #{summary.currentCycle + 1}.
                    </p>
                  </div>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700 tabular-nums">
                      Partial Amount (Less than {formatNaira(summary.withdrawableBalance)})
                    </span>
                    <Input
                      required
                      type="number"
                      min={1}
                      max={Math.max(1, summary.withdrawableBalance - 1)}
                      inputMode="numeric"
                      placeholder="Enter amount to withdraw"
                      value={payoutAmountStr}
                      onChange={(e) => {
                        setPayoutAmountStr(e.target.value);
                        setPayoutError(null);
                      }}
                      className="tabular-nums font-black text-lg"
                    />
                    {Number(payoutAmountStr) > 0 &&
                      Number(payoutAmountStr) < summary.withdrawableBalance && (
                        <p className="text-[11px] font-bold text-slate-600 tabular-nums">
                          Remaining balance after payout:{' '}
                          <span className="text-emerald-800">
                            {formatNaira(summary.withdrawableBalance - Math.round(Number(payoutAmountStr)))}
                          </span>
                        </p>
                      )}
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {(['CASH', 'TRANSFER'] as PaymentMethod[]).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={cn(
                        'min-h-11 rounded-xl border-2 text-xs font-extrabold transition-colors',
                        paymentMethod === method
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      )}
                    >
                      {method === 'CASH' ? 'Cash (from Bag)' : 'Bank Transfer'}
                    </button>
                  ))}
                </div>

                <div
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl border p-3 text-xs font-bold',
                    payoutType === 'FULL_CYCLE'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  )}
                >
                  <CheckCircle2
                    className={cn(
                      'h-4 w-4 shrink-0',
                      payoutType === 'FULL_CYCLE' ? 'text-emerald-700' : 'text-slate-400'
                    )}
                  />
                  <span>
                    {payoutType === 'FULL_CYCLE'
                      ? `Cycle #${summary.currentCycle} will close and reset automatically to Cycle #${summary.currentCycle + 1}.`
                      : `Cycle #${summary.currentCycle} stays open until the remaining balance is paid out.`}
                  </span>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Optional Note
                  </span>
                  <Input
                    value={payoutNote}
                    onChange={(e) => setPayoutNote(e.target.value)}
                    placeholder="e.g., collected by spouse, transfer ref"
                    className="min-h-11 text-sm"
                  />
                </label>

                {payoutError && (
                  <div className="flex items-center gap-2 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-xs font-bold text-red-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
                    <span>{payoutError}</span>
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    className="flex-1"
                    onClick={() => setShowPayoutForm(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="lg" className="flex-[1.6]" disabled={busy}>
                    <RotateCcw className="h-4 w-4" />
                    {busy ? 'Recording...' : 'Confirm Payout'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                {/* Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-3.5 w-3.5 rounded bg-emerald-700" />
                      Paid Savings
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-3.5 w-3.5 rounded bg-amber-500" />
                      Commission
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-3.5 w-3.5 rounded border-2 border-emerald-700 bg-white" />
                      Next
                    </span>
                  </div>
                  {unmarkedBoxes.length > 1 ? (
                    <button
                      type="button"
                      onClick={openBulkMark}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border-2 border-emerald-700 bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-900 hover:bg-emerald-100 active:scale-95"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Bulk Mark
                    </button>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-500">
                      Tap any box
                    </span>
                  )}
                </div>

                {/* Visual Savings Card Grid */}
                <div className={cn('grid', gridColsClass)}>
                  {boxes.map((boxNum) => {
                    const tx = summary.markedBoxesMap.get(boxNum);
                    const isPaid = Boolean(tx);
                    const isPlannedComm =
                      card.commissionMode === 'BOX' &&
                      card.commissionBoxNumbers.includes(boxNum);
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
                          'relative flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 p-1.5 text-center transition-all tabular-nums cursor-pointer',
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
                            {formatNaira(card.planAmount)}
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

                {/* Recent Activity Link */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                      Recent Events ({summary.allTransactions.length})
                    </h3>
                    <Link
                      href={`/customers/${customer.id}`}
                      onClick={handleClose}
                      className="text-xs font-extrabold text-emerald-800 underline decoration-emerald-300"
                    >
                      Full Audit Trail →
                    </Link>
                  </div>
                  {summary.allTransactions.length === 0 ? (
                    <p className="text-xs font-medium text-slate-500">
                      No activity recorded yet.
                    </p>
                  ) : (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                      {[...summary.allTransactions]
                        .reverse()
                        .slice(0, 10)
                        .map((tx) => (
                          <div
                            key={tx.id}
                            className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-2 text-xs tabular-nums"
                          >
                            <div className="flex items-center gap-1.5 font-bold text-slate-800">
                              {tx.type === 'CREATE_CUSTOMER' && (
                                <span>Enrolled (Cycle #{tx.cycle})</span>
                              )}
                              {tx.type === 'CREATE_CARD' && (
                                <span className="text-emerald-800">Hand Created</span>
                              )}
                              {tx.type === 'OPENING_BALANCE' && (
                                <span className="text-blue-900">Opening Balance</span>
                              )}
                              {tx.type === 'UPDATE_CARD' && (
                                <span className="text-blue-800">
                                  Hand Updated ({tx.changes?.length ?? 0})
                                </span>
                              )}
                              {tx.type === 'UPDATE_CUSTOMER' && (
                                <span className="text-blue-800">
                                  Info Updated ({tx.changes?.length ?? 0} field
                                  {tx.changes?.length === 1 ? '' : 's'})
                                </span>
                              )}
                              {tx.type === 'START_NEW_CYCLE' && (
                                <span className="text-amber-800">
                                  Started Cycle #{tx.cycle} (Rollover)
                                </span>
                              )}
                              {tx.type === 'MARK_BOX' && (
                                <span>
                                  Box #{tx.boxNumber} · C{tx.cycle}
                                  {tx.isCommissionBox ? ' (Fee)' : ''}
                                </span>
                              )}
                              {tx.type === 'UNMARK_BOX' && (
                                <span className="text-red-700">
                                  Unmarked #{tx.boxNumber} · C{tx.cycle}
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
                                tx.type === 'PAYOUT' || tx.type === 'UNMARK_BOX'
                                  ? 'text-red-700'
                                  : tx.type === 'UPDATE_CUSTOMER' ||
                                      tx.type === 'START_NEW_CYCLE' ||
                                      tx.type === 'CREATE_CARD' ||
                                      tx.type === 'UPDATE_CARD'
                                    ? 'text-slate-500'
                                    : 'text-emerald-800'
                              )}
                            >
                              {tx.type === 'CREATE_CUSTOMER' ||
                              tx.type === 'UPDATE_CUSTOMER' ||
                              tx.type === 'CREATE_CARD' ||
                              tx.type === 'UPDATE_CARD' ||
                              tx.type === 'START_NEW_CYCLE'
                                ? formatShortDate(tx.localDate)
                                : `${tx.type === 'PAYOUT' || tx.type === 'UNMARK_BOX' ? '−' : '+'}${formatNaira(tx.amount)}`}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Floating Paid-Box Receipt Bar (always visible right above bottom buttons!) */}
            <AnimatePresence>
              {selectedPaidTx && !showPayoutForm && !showBulkForm && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  className="border-t-2 border-slate-300 bg-slate-50 px-4 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-slate-900">
                      Box #{selectedPaidTx.boxNumber} Receipt ·{' '}
                      {formatNaira(selectedPaidTx.amount)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setUnmarkTargetTx(selectedPaidTx);
                          setUnmarkReason('');
                          setUnmarkError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-extrabold text-red-800 hover:bg-red-100"
                      >
                        <Undo2 className="h-3 w-3" />
                        Unmark Box
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedPaidTx(null)}
                        className="rounded-lg px-2 py-1 font-bold text-slate-600 hover:bg-slate-200"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-600 tabular-nums">
                    <span>
                      Savings {formatNaira(selectedPaidTx.savingsAmount)} · Fee{' '}
                      {formatNaira(selectedPaidTx.commissionAmount)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      {formatShortDate(selectedPaidTx.localDate)}{' '}
                      {formatTime(selectedPaidTx.timestamp)} ·{' '}
                      {selectedPaidTx.synced ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-amber-700" />
                      )}
                    </span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Bottom Sticky Thumb Action Bar (only on card grid view) */}
            {!showPayoutForm && !showBulkForm && (
              <div className="border-t-2 border-slate-200 bg-white px-4 py-3 pb-safe">
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="lg"
                    className={cn(
                      'flex-1',
                      summary.withdrawableBalance <= 0 && 'opacity-60'
                    )}
                    onClick={() =>
                      openPayout(summary.isCycleComplete ? 'FULL_CYCLE' : 'PARTIAL')
                    }
                  >
                    <ArrowUpRight className="h-4 w-4" />
                    Payout
                  </Button>

                  {summary.isCycleComplete ? (
                    <Button
                      variant="amber"
                      size="lg"
                      className="flex-[1.7]"
                      disabled={busy}
                      onClick={() => void handleStartNextCycle()}
                    >
                      <CalendarPlus className="h-5 w-5" />
                      {busy ? 'Opening...' : `Start Cycle #${summary.currentCycle + 1}`}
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
                      {busy
                        ? 'Saving...'
                        : `Mark #${summary.nextBoxNumber} · ${formatNaira(card.planAmount)}`}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Centered Overlay for Unmarking a Mistaken Box (Reason Required) */}
            <AnimatePresence>
              {unmarkTargetTx && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4"
                  onClick={() => setUnmarkTargetTx(null)}
                >
                  <motion.form
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.94, opacity: 0 }}
                    onSubmit={(e) => void handleConfirmUnmark(e)}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm rounded-3xl border-2 border-red-400 bg-white p-5 shadow-2xl space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="rounded-2xl bg-red-100 p-2.5 text-red-800">
                        <Undo2 className="h-6 w-6" />
                      </div>
                      <div>
                        <h3 className="text-lg font-black text-slate-900">
                          Unmark Box #{unmarkTargetTx.boxNumber}?
                        </h3>
                        <p className="mt-1 text-xs font-semibold text-slate-600 tabular-nums">
                          Removes {formatNaira(unmarkTargetTx.amount)} from {customer.name}&apos;s card and logs an audit reversal entry.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {['Wrong customer', 'Accidental tap', 'Customer did not pay'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setUnmarkReason(preset);
                            setUnmarkError(null);
                          }}
                          className={cn(
                            'rounded-lg border px-2.5 py-1 text-[11px] font-bold',
                            unmarkReason === preset
                              ? 'border-red-700 bg-red-50 text-red-900'
                              : 'border-slate-200 bg-slate-50 text-slate-700'
                          )}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                        Reason (Required) *
                      </span>
                      <Input
                        required
                        minLength={3}
                        value={unmarkReason}
                        onChange={(e) => {
                          setUnmarkReason(e.target.value);
                          setUnmarkError(null);
                        }}
                        placeholder="Why are you unmarking this box?"
                      />
                    </label>

                    {unmarkError && (
                      <p className="rounded-xl border border-red-300 bg-red-50 p-2.5 text-xs font-bold text-red-900">
                        {unmarkError}
                      </p>
                    )}

                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="flex-1"
                        onClick={() => setUnmarkTargetTx(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        variant="destructive"
                        className="flex-[1.4]"
                        disabled={busy || unmarkReason.trim().length < 3}
                      >
                        {busy ? 'Removing...' : 'Confirm Unmark'}
                      </Button>
                    </div>
                  </motion.form>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Centered Overlay Confirmation for Same-Day Duplicate Protection */}
            <AnimatePresence>
              {duplicateConfirmBox !== null && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4"
                  onClick={() => setDuplicateConfirmBox(null)}
                >
                  <motion.div
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.94, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm rounded-3xl border-2 border-amber-400 bg-white p-5 shadow-2xl space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="rounded-2xl bg-amber-100 p-2.5 text-amber-800">
                        <AlertTriangle className="h-6 w-6" />
                      </div>
                      <div>
                        <h3 className="text-lg font-black text-slate-900">
                          Already Paid Today!
                        </h3>
                        <p className="mt-1 text-sm font-medium text-slate-700">
                          {customer.name} already paid today. Confirm to mark Box #{duplicateConfirmBox} as an extra or catch-up payment.
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        className="flex-1"
                        onClick={() => setDuplicateConfirmBox(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="amber"
                        className="flex-[1.4]"
                        disabled={busy}
                        onClick={() => void handleBoxTap(duplicateConfirmBox, true)}
                      >
                        Yes, Mark #{duplicateConfirmBox}
                      </Button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
