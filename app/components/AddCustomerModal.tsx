'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, Crown, X } from 'lucide-react';
import type {
  CommissionBoxPosition,
  CommissionMode,
  PlanFrequency,
} from '@/app/lib/db';
import { formatNaira } from '@/app/lib/format';
import {
  calculatePlannedCycleCommission,
  PLAN_DEFAULTS,
  resolveCommissionBoxes,
} from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { Button } from './ui/button';
import { Input, Textarea } from './ui/input';

interface AddCustomerModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (name: string) => void;
}

const AMOUNT_PRESETS = [500, 1000, 2000, 5000, 10000];

export function AddCustomerModal({
  open,
  onClose,
  onCreated,
}: AddCustomerModalProps) {
  const { ledger } = useApp();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [handLabel, setHandLabel] = useState('');
  const [planFrequency, setPlanFrequency] = useState<PlanFrequency>('DAILY');
  const [planAmountStr, setPlanAmountStr] = useState('2000');
  const [totalBoxesStr, setTotalBoxesStr] = useState('31');
  const [commissionMode, setCommissionMode] = useState<CommissionMode>('BOX');
  const [commissionPos, setCommissionPos] = useState<CommissionBoxPosition>('LAST');
  const [commissionBoxCountStr, setCommissionBoxCountStr] = useState('1');
  const [customBoxesInput, setCustomBoxesInput] = useState('1');
  const [fixedFeeStr, setFixedFeeStr] = useState('2000');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const planAmount = Math.max(0, Math.round(Number(planAmountStr) || 0));
  const totalBoxes = Math.max(1, Math.min(366, Math.floor(Number(totalBoxesStr) || 1)));
  const commissionBoxCount = Math.max(0, Math.floor(Number(commissionBoxCountStr) || 0));
  const fixedFee = Math.max(0, Math.round(Number(fixedFeeStr) || 0));

  const parsedCustomBoxes = useMemo(
    () =>
      customBoxesInput
        .split(/[,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= totalBoxes),
    [customBoxesInput, totalBoxes]
  );

  const resolvedBoxes = useMemo(
    () =>
      resolveCommissionBoxes(
        totalBoxes,
        commissionMode,
        commissionPos,
        parsedCustomBoxes,
        commissionBoxCount
      ),
    [totalBoxes, commissionMode, commissionPos, parsedCustomBoxes, commissionBoxCount]
  );

  const plannedCommission = useMemo(
    () =>
      calculatePlannedCycleCommission({
        planAmount,
        totalBoxes,
        commissionMode,
        commissionBoxNumbers: resolvedBoxes,
        commissionAmount: fixedFee,
      }),
    [planAmount, totalBoxes, commissionMode, resolvedBoxes, fixedFee]
  );

  const cyclePool = planAmount * totalBoxes;
  const customerTakeHome = Math.max(0, cyclePool - plannedCommission);

  function handleSelectFrequency(freq: PlanFrequency) {
    setPlanFrequency(freq);
    setTotalBoxesStr(String(PLAN_DEFAULTS[freq].defaultBoxes));
    if (commissionPos === 'CUSTOM') {
      setCustomBoxesInput(String(PLAN_DEFAULTS[freq].defaultBoxes));
    }
  }

  function resetForm() {
    setName('');
    setPhone('');
    setAddress('');
    setHandLabel('');
    setPlanFrequency('DAILY');
    setPlanAmountStr('2000');
    setTotalBoxesStr('31');
    setCommissionMode('BOX');
    setCommissionPos('LAST');
    setCommissionBoxCountStr('1');
    setCustomBoxesInput('1');
    setFixedFeeStr('2000');
    setNotes('');
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);

    const res = await ledger.createCustomer({
      name,
      phone,
      address,
      label: handLabel.trim() || undefined,
      planFrequency,
      planAmount,
      totalBoxes,
      commissionMode,
      commissionBoxPosition: commissionPos,
      commissionBoxCount,
      customCommissionBoxes: parsedCustomBoxes,
      fixedCommissionAmount: fixedFee,
      customerNotes: notes,
    });

    setSaving(false);

    if (!res.ok) {
      setError(res.message);
      return;
    }

    onCreated(res.data.customer.name);
    resetForm();
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b-2 border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Register Customer
                </h2>
                <p className="text-xs font-semibold text-slate-500">
                  Saved instantly offline to your ledger
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Form */}
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
            >
              <label className="block space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Full Name *
                </span>
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Mama Ngozi Okeke"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Phone Number *
                  </span>
                  <Input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0803 456 7890"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Shop / Market Note
                  </span>
                  <Input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Line B, Shop 14"
                  />
                </label>
              </div>

              {/* Hand Label + Plan Frequency */}
              <label className="block space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  First Hand Label (Optional)
                </span>
                <Input
                  value={handLabel}
                  onChange={(e) => setHandLabel(e.target.value)}
                  placeholder="e.g., Daily Shop Hand, School Fees"
                />
              </label>

              {/* Plan Frequency */}
              <div className="space-y-1.5">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Savings Frequency
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(['DAILY', 'WEEKLY', 'MONTHLY'] as PlanFrequency[]).map((freq) => (
                    <button
                      key={freq}
                      type="button"
                      onClick={() => handleSelectFrequency(freq)}
                      className={cn(
                        'min-h-12 rounded-xl border-2 text-sm font-extrabold transition-all active:scale-95',
                        planFrequency === freq
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-800'
                      )}
                    >
                      {PLAN_DEFAULTS[freq].label}
                    </button>
                  ))}
                </div>
                {planFrequency === 'WEEKLY' && (
                  <div className="flex gap-2 pt-1">
                    {[4, 5].map((wks) => (
                      <button
                        key={wks}
                        type="button"
                        onClick={() => setTotalBoxesStr(String(wks))}
                        className={cn(
                          'flex-1 rounded-lg border py-1.5 text-xs font-bold',
                          totalBoxes === wks
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 text-slate-600'
                        )}
                      >
                        {wks} Weeks in Month
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Amount & Boxes */}
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Amount per Box (₦) *
                  </span>
                  <Input
                    required
                    type="number"
                    min={100}
                    step={50}
                    inputMode="numeric"
                    value={planAmountStr}
                    onChange={(e) => setPlanAmountStr(e.target.value)}
                    className="tabular-nums font-extrabold"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Boxes in Cycle *
                  </span>
                  <Input
                    required
                    type="number"
                    min={1}
                    max={366}
                    inputMode="numeric"
                    value={totalBoxesStr}
                    onChange={(e) => setTotalBoxesStr(e.target.value)}
                    className="tabular-nums font-extrabold"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {AMOUNT_PRESETS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setPlanAmountStr(String(amt))}
                    className={cn(
                      'rounded-lg border px-2.5 py-1.5 text-xs font-bold tabular-nums',
                      planAmount === amt
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    )}
                  >
                    {formatNaira(amt)}
                  </button>
                ))}
              </div>

              {/* Per-Person Commission Settings */}
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-3.5 space-y-3">
                <div className="flex items-center gap-2">
                  <Crown className="h-4 w-4 text-amber-700" />
                  <span className="text-xs font-extrabold uppercase tracking-wide text-amber-950">
                    Collector&apos;s Commission (Custom per Person)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-amber-100/80 p-1">
                  <button
                    type="button"
                    onClick={() => setCommissionMode('BOX')}
                    className={cn(
                      'min-h-10 rounded-lg text-xs font-extrabold',
                      commissionMode === 'BOX'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-amber-900'
                    )}
                  >
                    By Box (Classic)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCommissionMode('FIXED')}
                    className={cn(
                      'min-h-10 rounded-lg text-xs font-extrabold',
                      commissionMode === 'FIXED'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-amber-900'
                    )}
                  >
                    Fixed Amount (₦)
                  </button>
                </div>

                {commissionMode === 'BOX' ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'FIRST', label: 'Box #1' },
                          { id: 'LAST', label: `Box #${totalBoxes}` },
                          { id: 'CUSTOM', label: 'Custom #' },
                        ] as Array<{ id: CommissionBoxPosition; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCommissionPos(opt.id)}
                          className={cn(
                            'min-h-10 rounded-lg border-2 text-xs font-extrabold tabular-nums',
                            commissionPos === opt.id
                              ? 'border-amber-600 bg-amber-600 text-white'
                              : 'border-amber-300 bg-white text-slate-800'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {commissionPos === 'CUSTOM' ? (
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold text-amber-950">
                          Commission box number(s), comma-separated
                        </span>
                        <Input
                          value={customBoxesInput}
                          onChange={(e) => setCustomBoxesInput(e.target.value)}
                          placeholder="e.g., 1, 16"
                          className="min-h-11 bg-white tabular-nums"
                        />
                      </label>
                    ) : (
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold text-amber-950">
                          Number of Commission Boxes (0 = waive fee)
                        </span>
                        <Input
                          type="number"
                          min={0}
                          max={totalBoxes}
                          value={commissionBoxCountStr}
                          onChange={(e) => setCommissionBoxCountStr(e.target.value)}
                          className="min-h-11 bg-white tabular-nums"
                        />
                      </label>
                    )}

                    {resolvedBoxes.length > 0 && (
                      <p className="text-[11px] font-bold text-amber-900">
                        Fee box{resolvedBoxes.length > 1 ? 'es' : ''}:{' '}
                        {resolvedBoxes.map((b) => `#${b}`).join(', ')}
                      </p>
                    )}
                  </div>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-amber-950">
                      Flat Commission Fee per Cycle (₦)
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={cyclePool}
                      inputMode="numeric"
                      value={fixedFeeStr}
                      onChange={(e) => setFixedFeeStr(e.target.value)}
                      className="min-h-11 bg-white tabular-nums font-extrabold"
                    />
                  </label>
                )}
              </div>

              {/* Live Cycle Breakdown Preview */}
              <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5 tabular-nums">
                <div className="flex justify-between font-bold text-slate-600">
                  <span>Full Cycle Pool ({totalBoxes} × {formatNaira(planAmount)})</span>
                  <span className="text-slate-900">{formatNaira(cyclePool)}</span>
                </div>
                <div className="flex justify-between font-bold text-amber-800">
                  <span>Collector&apos;s Commission</span>
                  <span>− {formatNaira(plannedCommission)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-black text-emerald-800">
                  <span>Customer Take-Home</span>
                  <span>{formatNaira(customerTakeHome)}</span>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Optional Notes
                </span>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferred visit time, guarantor note, etc."
                  className="min-h-16"
                />
              </label>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-xs font-bold text-red-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex gap-2 pb-4 pt-1">
                <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" size="lg" className="flex-[1.6]" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Customer'}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
