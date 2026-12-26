'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Crown,
  History,
  PencilLine,
  Phone,
  Save,
  UserCheck,
  UserX,
} from 'lucide-react';
import type {
  CommissionBoxPosition,
  CommissionMode,
  Customer,
  PlanFrequency,
} from '@/app/lib/db';
import { formatNaira, formatShortDate, formatTime } from '@/app/lib/format';
import {
  calculatePlannedCycleCommission,
  PLAN_DEFAULTS,
  resolveCommissionBoxes,
} from '@/app/lib/ledger';
import { cn } from '@/app/lib/utils';
import { useApp } from '@/app/providers/AppProvider';
import { AuthGate } from './AuthGate';
import { DigitalCardModal } from './DigitalCardModal';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input, Textarea } from './ui/input';

type AuditFilter = 'ALL' | 'CHANGES' | 'PAYMENTS' | 'PAYOUTS';

interface CustomerDetailViewProps {
  customerId: string;
}

export function CustomerDetailView({ customerId }: CustomerDetailViewProps) {
  const { mode, ledger } = useApp();
  const customer = ledger.customersById.get(customerId) ?? null;
  const summary = ledger.summariesByCustomerId.get(customerId) ?? null;

  const [showCardModal, setShowCardModal] = useState(false);
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('ALL');
  const [banner, setBanner] = useState<{ message: string; tone: 'success' | 'warning' | 'error' } | null>(null);

  if (mode === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#f5f7f4]">
        <p className="text-sm font-extrabold text-slate-600">Loading customer details...</p>
      </div>
    );
  }

  if (mode === 'unauthenticated') {
    return <AuthGate />;
  }

  if (!customer || !summary) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#f5f7f4] px-6 text-center space-y-4">
        <Card className="max-w-sm p-6 space-y-3">
          <h1 className="text-xl font-black text-slate-900">Customer not found</h1>
          <p className="text-sm font-medium text-slate-600">
            This customer record is not stored on this device yet. If it belongs to your cloud account, pull latest data from Sync &amp; ID.
          </p>
          <div className="flex flex-col gap-2">
            <Link href="/customers">
              <Button className="w-full">Back to Customers</Button>
            </Link>
            <Link href="/">
              <Button variant="secondary" className="w-full">
                Home Ledger
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const auditEvents = [...summary.allTransactions]
    .reverse()
    .filter((tx) => {
      if (auditFilter === 'CHANGES') {
        return tx.type === 'UPDATE_CUSTOMER' || tx.type === 'CREATE_CUSTOMER';
      }
      if (auditFilter === 'PAYMENTS') return tx.type === 'MARK_BOX';
      if (auditFilter === 'PAYOUTS') return tx.type === 'PAYOUT';
      return true;
    });

  const editsCount = summary.allTransactions.filter(
    (t) => t.type === 'UPDATE_CUSTOMER'
  ).length;

  return (
    <div className="min-h-dvh bg-[#f5f7f4] pb-16">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b-2 border-slate-200 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-3 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/customers"
              aria-label="Back to manage customers"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate text-lg font-black text-slate-900">
                  {customer.name}
                </h1>
                <Badge variant={customer.active ? 'emerald' : 'red'}>
                  {customer.active ? 'Active' : 'Paused'}
                </Badge>
              </div>
              <a
                href={`tel:${customer.phone}`}
                className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 tabular-nums"
              >
                <Phone className="h-3 w-3" />
                {customer.phone}
              </a>
            </div>
          </div>

          <Button size="sm" onClick={() => setShowCardModal(true)}>
            Open Card
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-3 pt-4">
        {banner && (
          <div
            className={cn(
              'flex items-center gap-2 rounded-2xl border-2 px-4 py-3 text-sm font-extrabold',
              banner.tone === 'success' && 'border-emerald-400 bg-emerald-50 text-emerald-950',
              banner.tone === 'warning' && 'border-amber-400 bg-amber-50 text-amber-950',
              banner.tone === 'error' && 'border-red-400 bg-red-50 text-red-950'
            )}
          >
            {banner.tone === 'success' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
        )}

        {/* Lifetime & Cycle Snapshot */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
          <Card className="p-3 border-emerald-200 bg-emerald-50/60">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
              Current Balance
            </p>
            <p className="mt-0.5 text-lg font-black text-emerald-950">
              {formatNaira(summary.withdrawableBalance)}
            </p>
            <p className="text-[10px] font-bold text-emerald-700">
              Box {summary.completedBoxesCount}/{summary.totalBoxes} · C{summary.currentCycle}
              {summary.carriedOverBalance > 0
                ? ` · +${formatNaira(summary.carriedOverBalance)} prev`
                : ''}
            </p>
          </Card>

          <Card className="p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
              Lifetime Saved
            </p>
            <p className="mt-0.5 text-lg font-black text-slate-900">
              {formatNaira(summary.lifetimeCollected)}
            </p>
            <p className="text-[10px] font-bold text-slate-500">
              {summary.completedCyclesCount} completed cycle
              {summary.completedCyclesCount === 1 ? '' : 's'}
            </p>
          </Card>

          <Card className="p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
              Lifetime Payouts
            </p>
            <p className="mt-0.5 text-lg font-black text-slate-900">
              {formatNaira(summary.lifetimePaidOut)}
            </p>
            <p className="text-[10px] font-bold text-slate-500">
              Enrolled {formatShortDate(customer.createdAt)}
            </p>
          </Card>

          <Card className="p-3 border-blue-200 bg-blue-50/60">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-blue-800">
              Profile Edits
            </p>
            <p className="mt-0.5 text-lg font-black text-blue-950">{editsCount}</p>
            <p className="text-[10px] font-bold text-blue-700">
              {summary.allTransactions.length} total events
            </p>
          </Card>
        </div>

        {/* Editable Customer Details Form (keyed by updatedAt to stay fresh after save) */}
        <EditCustomerForm
          key={`${customer.id}-${customer.updatedAt}`}
          customer={customer}
          completedBoxesCount={summary.completedBoxesCount}
          onSave={async (payload) => {
            const res = await ledger.updateCustomer(customer.id, payload);
            if (!res.ok) {
              setBanner({ message: res.message, tone: 'error' });
              return false;
            }
            if (res.data.changesCount === 0) {
              setBanner({ message: 'No changes detected.', tone: 'warning' });
              return true;
            }
            setBanner({
              message: `Saved ${res.data.changesCount} change${res.data.changesCount === 1 ? '' : 's'} and logged to the audit trail.`,
              tone: 'success',
            });
            return true;
          }}
        />

        {/* Audit Trail & Full Activity Timeline */}
        <Card className="overflow-hidden">
          <div className="border-b-2 border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-blue-700" />
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    Audit Trail &amp; History
                  </h2>
                  <p className="text-xs font-semibold text-slate-500">
                    Immutable log of every profile change, payment &amp; payout
                  </p>
                </div>
              </div>
              <Badge variant="slate">{auditEvents.length}</Badge>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'All Events' },
                  { id: 'CHANGES', label: `Info Changes (${editsCount + 1})` },
                  { id: 'PAYMENTS', label: 'Payments' },
                  { id: 'PAYOUTS', label: 'Payouts' },
                ] as Array<{ id: AuditFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAuditFilter(tab.id)}
                  className={cn(
                    'min-h-9 rounded-lg border px-3 text-xs font-extrabold',
                    auditFilter === tab.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {auditEvents.length === 0 ? (
            <div className="p-6 text-center text-sm font-semibold text-slate-500">
              No events match this filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {auditEvents.map((tx) => {
                const isUpdate = tx.type === 'UPDATE_CUSTOMER';
                const isCreate = tx.type === 'CREATE_CUSTOMER';
                const isRollover = tx.type === 'START_NEW_CYCLE';
                const isPayout = tx.type === 'PAYOUT';
                const isComm = tx.isCommissionBox || tx.commissionAmount > 0;

                return (
                  <div key={tx.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={cn(
                            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                            isUpdate
                              ? 'bg-blue-100 text-blue-800'
                              : isRollover
                                ? 'bg-amber-100 text-amber-800'
                                : isCreate
                                  ? 'bg-slate-200 text-slate-800'
                                  : isPayout
                                    ? 'bg-red-100 text-red-700'
                                    : isComm
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                          )}
                        >
                          {isUpdate ? (
                            <PencilLine className="h-4 w-4" />
                          ) : isRollover ? (
                            <CalendarPlus className="h-4 w-4" />
                          ) : isCreate ? (
                            <UserCheck className="h-4 w-4" />
                          ) : isPayout ? (
                            <ArrowUpRight className="h-4 w-4 stroke-[2.5]" />
                          ) : (
                            <ArrowDownLeft className="h-4 w-4 stroke-[2.5]" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-sm font-black text-slate-900">
                            {isUpdate && 'Customer Details Changed'}
                            {isRollover && `Started Cycle #${tx.cycle} (Carried Over Savings)`}
                            {isCreate && 'Customer Enrolled'}
                            {tx.type === 'MARK_BOX' &&
                              `Marked Box #${tx.boxNumber} (Cycle #${tx.cycle})`}
                            {isPayout &&
                              `${tx.payoutType === 'FULL_CYCLE' ? 'Full Payout' : 'Partial Payout'} (Cycle #${tx.cycle})`}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold text-slate-500 tabular-nums">
                            <span>
                              {formatShortDate(tx.localDate)} · {formatTime(tx.timestamp)}
                            </span>
                            {tx.synced ? (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" /> Synced
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-amber-700">
                                <Clock className="h-3 w-3" /> Pending sync
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {!isUpdate && !isCreate && !isRollover && (
                        <div className="text-right tabular-nums shrink-0">
                          <p
                            className={cn(
                              'text-sm font-black',
                              isPayout ? 'text-red-700' : 'text-emerald-800'
                            )}
                          >
                            {isPayout ? '−' : '+'}
                            {formatNaira(tx.amount)}
                          </p>
                          {tx.type === 'MARK_BOX' && tx.commissionAmount > 0 && (
                            <Badge variant="amber" className="text-[9px] px-1.5 py-0">
                              Fee {formatNaira(tx.commissionAmount)}
                            </Badge>
                          )}
                          {isPayout && tx.startsNewCycle && (
                            <Badge variant="slate" className="text-[9px] px-1.5 py-0">
                              Card Reset
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Field-by-field Diffs for UPDATE_CUSTOMER */}
                    {isUpdate && tx.changes && tx.changes.length > 0 && (
                      <div className="ml-11 rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 space-y-1.5 text-xs">
                        {tx.changes.map((diff, idx) => (
                          <div
                            key={`${tx.id}-${diff.field}-${idx}`}
                            className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
                          >
                            <span className="font-extrabold text-slate-800">
                              {diff.label}:
                            </span>
                            <span className="rounded bg-white px-1.5 py-0.5 font-semibold text-red-700 line-through">
                              {diff.from}
                            </span>
                            <ArrowRight className="h-3 w-3 text-slate-500" />
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-extrabold text-emerald-950">
                              {diff.to}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {tx.note && (
                      <p className="ml-11 text-xs font-semibold text-slate-600">
                        Note: {tx.note}
                      </p>
                    )}

                    <p className="ml-11 font-mono text-[10px] text-slate-400 truncate">
                      Event ID: {tx.id}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </main>

      <DigitalCardModal
        customerId={showCardModal ? customer.id : null}
        onClose={() => setShowCardModal(false)}
        onNotify={(msg, tone) => setBanner({ message: msg, tone: tone ?? 'success' })}
      />
    </div>
  );
}

function EditCustomerForm({
  customer,
  completedBoxesCount,
  onSave,
}: {
  customer: Customer;
  completedBoxesCount: number;
  onSave: (input: {
    name: string;
    phone: string;
    address?: string;
    planFrequency: PlanFrequency;
    planAmount: number;
    totalBoxes: number;
    commissionMode: CommissionMode;
    commissionBoxPosition: CommissionBoxPosition;
    commissionBoxCount?: number;
    customCommissionBoxes?: number[];
    fixedCommissionAmount?: number;
    active: boolean;
    notes?: string;
    changeReason?: string;
  }) => Promise<boolean>;
}) {
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone);
  const [address, setAddress] = useState(customer.address);
  const [planFrequency, setPlanFrequency] = useState<PlanFrequency>(customer.planFrequency);
  const [planAmountStr, setPlanAmountStr] = useState(String(customer.planAmount));
  const [totalBoxesStr, setTotalBoxesStr] = useState(String(customer.totalBoxes));
  const [commissionMode, setCommissionMode] = useState<CommissionMode>(customer.commissionMode);
  const [commissionPos, setCommissionPos] = useState<CommissionBoxPosition>(
    customer.commissionBoxPosition
  );
  const [commissionBoxCountStr, setCommissionBoxCountStr] = useState(
    String(customer.commissionBoxNumbers.length || 1)
  );
  const [customBoxesInput, setCustomBoxesInput] = useState(
    customer.commissionBoxNumbers.join(', ')
  );
  const [fixedFeeStr, setFixedFeeStr] = useState(String(customer.commissionAmount));
  const [active, setActive] = useState(customer.active);
  const [notes, setNotes] = useState(customer.notes ?? '');
  const [changeReason, setChangeReason] = useState('');
  const [saving, setSaving] = useState(false);

  const planAmount = Math.max(0, Math.round(Number(planAmountStr) || 0));
  const totalBoxes = Math.max(1, Math.min(366, Math.floor(Number(totalBoxesStr) || 1)));
  const parsedCustom = useMemo(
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
        parsedCustom,
        Math.max(0, Math.floor(Number(commissionBoxCountStr) || 0))
      ),
    [totalBoxes, commissionMode, commissionPos, parsedCustom, commissionBoxCountStr]
  );

  const plannedCommission = useMemo(
    () =>
      calculatePlannedCycleCommission({
        planAmount,
        totalBoxes,
        commissionMode,
        commissionBoxNumbers: resolvedBoxes,
        commissionAmount: Math.max(0, Math.round(Number(fixedFeeStr) || 0)),
      }),
    [planAmount, totalBoxes, commissionMode, resolvedBoxes, fixedFeeStr]
  );

  const planChangedMidCycle =
    completedBoxesCount > 0 &&
    (planAmount !== customer.planAmount ||
      totalBoxes !== customer.totalBoxes ||
      commissionMode !== customer.commissionMode ||
      plannedCommission !== customer.commissionAmount);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    await onSave({
      name,
      phone,
      address,
      planFrequency,
      planAmount,
      totalBoxes,
      commissionMode,
      commissionBoxPosition: commissionPos,
      commissionBoxCount: Math.max(0, Math.floor(Number(commissionBoxCountStr) || 0)),
      customCommissionBoxes: parsedCustom,
      fixedCommissionAmount: Math.max(0, Math.round(Number(fixedFeeStr) || 0)),
      active,
      notes,
      changeReason,
    });
    setSaving(false);
    setChangeReason('');
  }

  return (
    <Card className="p-4 sm:p-5">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-slate-900">
              Edit Customer Details &amp; Plan
            </h2>
            <p className="text-xs font-semibold text-slate-500">
              Every save records a before/after entry in the audit trail
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActive((prev) => !prev)}
            className={cn(
              'inline-flex min-h-10 items-center gap-1.5 rounded-xl border-2 px-3 text-xs font-extrabold',
              active
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-red-300 bg-red-50 text-red-900'
            )}
          >
            {active ? (
              <>
                <UserCheck className="h-4 w-4" /> Active
              </>
            ) : (
              <>
                <UserX className="h-4 w-4" /> Paused / Archived
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Full Name
            </span>
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Phone Number
            </span>
            <Input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
            Shop / Address Note
          </span>
          <Input value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>

        {/* Plan Frequency */}
        <div className="space-y-1.5">
          <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
            Plan Frequency
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(['DAILY', 'WEEKLY', 'MONTHLY'] as PlanFrequency[]).map((freq) => (
              <button
                key={freq}
                type="button"
                onClick={() => setPlanFrequency(freq)}
                className={cn(
                  'min-h-11 rounded-xl border-2 text-xs font-extrabold',
                  planFrequency === freq
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-300 bg-white text-slate-800'
                )}
              >
                {PLAN_DEFAULTS[freq].label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Amount / Box (₦)
            </span>
            <Input
              required
              type="number"
              min={1}
              inputMode="numeric"
              value={planAmountStr}
              onChange={(e) => setPlanAmountStr(e.target.value)}
              className="tabular-nums font-extrabold"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Total Boxes
            </span>
            <Input
              required
              type="number"
              min={Math.max(1, completedBoxesCount)}
              max={366}
              inputMode="numeric"
              value={totalBoxesStr}
              onChange={(e) => setTotalBoxesStr(e.target.value)}
              className="tabular-nums font-extrabold"
            />
          </label>
        </div>

        {/* Commission Controls */}
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-950">
              <Crown className="h-4 w-4 text-amber-700" />
              Commission Rule
            </span>
            <span className="text-xs font-black text-amber-900 tabular-nums">
              {formatNaira(plannedCommission)} / cycle
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-amber-100/80 p-1">
            <button
              type="button"
              onClick={() => setCommissionMode('BOX')}
              className={cn(
                'min-h-10 rounded-lg text-xs font-extrabold',
                commissionMode === 'BOX' ? 'bg-white text-slate-900 shadow-xs' : 'text-amber-900'
              )}
            >
              By Box
            </button>
            <button
              type="button"
              onClick={() => setCommissionMode('FIXED')}
              className={cn(
                'min-h-10 rounded-lg text-xs font-extrabold',
                commissionMode === 'FIXED' ? 'bg-white text-slate-900 shadow-xs' : 'text-amber-900'
              )}
            >
              Fixed Fee (₦)
            </button>
          </div>

          {commissionMode === 'BOX' ? (
            <div className="space-y-2">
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
                <Input
                  value={customBoxesInput}
                  onChange={(e) => setCustomBoxesInput(e.target.value)}
                  placeholder="e.g., 1, 16"
                  className="bg-white tabular-nums"
                />
              ) : (
                <Input
                  type="number"
                  min={0}
                  max={totalBoxes}
                  value={commissionBoxCountStr}
                  onChange={(e) => setCommissionBoxCountStr(e.target.value)}
                  className="bg-white tabular-nums"
                />
              )}
            </div>
          ) : (
            <Input
              type="number"
              min={0}
              max={planAmount * totalBoxes}
              inputMode="numeric"
              value={fixedFeeStr}
              onChange={(e) => setFixedFeeStr(e.target.value)}
              className="bg-white tabular-nums font-extrabold"
            />
          )}
        </div>

        {planChangedMidCycle && (
          <div className="flex items-start gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              {completedBoxesCount} box{completedBoxesCount === 1 ? ' is' : 'es are'} already marked in this cycle. Previous payments keep their original recorded amounts so your cash bag math stays exact.
            </span>
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
            Customer Notes
          </span>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16" />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-extrabold uppercase tracking-wide text-blue-800">
            Reason for Change (Audit Note, Optional)
          </span>
          <Input
            value={changeReason}
            onChange={(e) => setChangeReason(e.target.value)}
            placeholder="e.g., Moved shop, increased daily savings from ₦2k to ₦3k"
          />
        </label>

        <Button type="submit" size="lg" className="w-full" disabled={saving}>
          <Save className="h-4 w-4" />
          {saving ? 'Saving & Logging Audit Entry...' : 'Save Changes'}
        </Button>
      </form>
    </Card>
  );
}
