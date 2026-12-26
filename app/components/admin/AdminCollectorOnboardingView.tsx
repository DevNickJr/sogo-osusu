'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileJson,
  KeyRound,
  LockOpen,
  RefreshCw,
  Smartphone,
  Upload,
  Wallet,
} from 'lucide-react';
import { formatNaira, formatShortDate, formatTime } from '@/app/lib/format';
import { PLAN_DEFAULTS } from '@/app/lib/ledger';
import {
  ONBOARDING_JSON_TEMPLATE,
  type ImportAnalysis,
} from '@/app/lib/onboarding-import';
import { cn } from '@/app/lib/utils';
import { useAdmin } from './AdminAuthProvider';
import { AdminLogin } from './AdminLogin';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input, Textarea } from '../ui/input';

interface CollectorDetailResponse {
  collector: {
    id: string;
    name: string;
    email: string;
    phone: string;
    activeDeviceId: string | null;
    activeDeviceName: string | null;
    lastSyncAt: string | null;
    createdAt: string;
  };
  totals: {
    customersCount: number;
    handsCount: number;
    totalCustomerMoneyWithCollector: number;
    openingBalanceTotal: number;
    markedBoxSavingsTotal: number;
    totalCommissionEarned: number;
    totalPaidOut: number;
  };
  customers: Array<{
    id: string;
    name: string;
    phone: string;
    address: string;
    active: boolean;
    totalWithdrawableBalance: number;
    totalCommissionEarned: number;
    hands: Array<{
      id: string;
      label: string;
      planFrequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
      planAmount: number;
      totalBoxes: number;
      currentCycle: number;
      markedInCurrentCycle: number;
      openingBalance: number;
      withdrawableBalance: number;
      commissionEarned: number;
      active: boolean;
    }>;
  }>;
}

export function AdminCollectorOnboardingView({ collectorId }: { collectorId: string }) {
  const { status } = useAdmin();

  const [detail, setDetail] = useState<CollectorDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  const [jsonText, setJsonText] = useState('');
  const [preview, setPreview] = useState<ImportAnalysis | null>(null);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [newPassword, setNewPassword] = useState('');
  const [updatingAccount, setUpdatingAccount] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/collectors/${collectorId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as CollectorDetailResponse & {
        message?: string;
      };
      if (!res.ok) throw new Error(data.message || 'Unable to load collector.');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load collector.');
    } finally {
      setLoading(false);
    }
  }, [collectorId]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadDetail();
    });
    return () => {
      cancelled = true;
    };
  }, [status, loadDetail]);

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

  function handleDownloadTemplate() {
    const blob = new Blob([JSON.stringify(ONBOARDING_JSON_TEMPLATE, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sogo-osusu-onboarding-template.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleLoadSample() {
    setJsonText(JSON.stringify(ONBOARDING_JSON_TEMPLATE, null, 2));
    setPreview(null);
    setPreviewErrors([]);
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setJsonText(text);
    setPreview(null);
    setPreviewErrors([]);
    e.target.value = '';
  }

  async function runImport(dryRun: boolean) {
    setPreviewErrors([]);
    setBanner(null);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(jsonText);
    } catch (err) {
      setPreview(null);
      setPreviewErrors([
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Could not parse JSON.'}`,
      ]);
      return;
    }

    if (dryRun) setValidating(true);
    else setImporting(true);

    try {
      const res = await fetch(`/api/admin/collectors/${collectorId}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun, data: parsedJson }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        analysis?: ImportAnalysis;
        errors?: string[];
        message?: string;
        imported?: {
          customersCreated: number;
          handsCreated: number;
          eventsCreated: number;
          totalCustomerMoneyWithCollector: number;
        };
      };

      if (data.analysis) {
        setPreview(data.analysis);
        setPreviewErrors(data.analysis.errors);
      } else if (data.errors && data.errors.length > 0) {
        setPreview(null);
        setPreviewErrors(data.errors);
      } else if (!res.ok) {
        setPreviewErrors([data.message || 'Import validation failed.']);
      }

      if (!dryRun && res.ok && data.imported) {
        setBanner({
          msg: `Imported ${data.imported.customersCreated} customer(s), ${data.imported.handsCreated} hand(s), and ${data.imported.eventsCreated} ledger event(s) (${formatNaira(data.imported.totalCustomerMoneyWithCollector)} customer balance loaded).`,
          tone: 'success',
        });
        setPreview(null);
        setJsonText('');
        await loadDetail();
      }
    } catch (err) {
      setPreviewErrors([err instanceof Error ? err.message : 'Network error during import.']);
    } finally {
      setValidating(false);
      setImporting(false);
    }
  }

  async function handleReleaseDevice() {
    setUpdatingAccount(true);
    setBanner(null);
    const res = await fetch(`/api/admin/collectors/${collectorId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ releaseDeviceLock: true }),
    });
    setUpdatingAccount(false);
    if (res.ok) {
      setBanner({
        msg: 'Device lock released. The collector can now sign in on a new phone.',
        tone: 'success',
      });
      await loadDetail();
    } else {
      setBanner({ msg: 'Could not release device lock.', tone: 'error' });
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 4) return;
    setUpdatingAccount(true);
    setBanner(null);
    const res = await fetch(`/api/admin/collectors/${collectorId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword }),
    });
    setUpdatingAccount(false);
    if (res.ok) {
      setNewPassword('');
      setBanner({ msg: 'Password / PIN updated successfully.', tone: 'success' });
    } else {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setBanner({ msg: data.message || 'Could not update password.', tone: 'error' });
    }
  }

  return (
    <div className="min-h-dvh bg-[#f5f7f4] pb-16">
      <header className="sticky top-0 z-30 border-b-2 border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/admin"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-black">
                {detail?.collector.name ?? 'Collector Onboarding'}
              </h1>
              <p className="truncate text-xs font-medium text-slate-400">
                {detail?.collector.email ?? collectorId}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800"
            onClick={() => void loadDetail()}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-5">
        {banner && (
          <div
            className={cn(
              'flex items-center gap-2 rounded-2xl border-2 px-4 py-3 text-sm font-extrabold',
              banner.tone === 'success'
                ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
                : 'border-red-400 bg-red-50 text-red-950'
            )}
          >
            {banner.tone === 'success' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0 text-red-700" />
            )}
            <span>{banner.msg}</span>
          </div>
        )}

        {loading ? (
          <Card className="p-8 text-center text-sm font-bold text-slate-500">
            Loading collector snapshot...
          </Card>
        ) : error || !detail ? (
          <Card className="border-red-300 bg-red-50 p-6 text-sm font-bold text-red-900">
            {error || 'Collector not found.'}
          </Card>
        ) : (
          <>
            <div className="rounded-3xl border-2 border-slate-900 bg-slate-900 p-5 text-white shadow-md">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                    <Wallet className="h-4 w-4" />
                    Customers&apos; Money With {detail.collector.name}
                  </p>
                  <p className="mt-1 text-4xl font-black tabular-nums">
                    {formatNaira(detail.totals.totalCustomerMoneyWithCollector)}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-300 tabular-nums">
                    Marked boxes: {formatNaira(detail.totals.markedBoxSavingsTotal)} · Opening balances:{' '}
                    {formatNaira(detail.totals.openingBalanceTotal)} · Payouts given:{' '}
                    {formatNaira(detail.totals.totalPaidOut)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-right tabular-nums">
                    <p className="text-[10px] font-bold uppercase text-slate-300">Customers</p>
                    <p className="text-xl font-black">{detail.totals.customersCount}</p>
                  </div>
                  <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-right tabular-nums">
                    <p className="text-[10px] font-bold uppercase text-slate-300">Hands</p>
                    <p className="text-xl font-black">{detail.totals.handsCount}</p>
                  </div>
                  <div className="rounded-2xl bg-amber-500/20 px-4 py-2.5 text-right tabular-nums">
                    <p className="text-[10px] font-bold uppercase text-amber-200">Collector Fee</p>
                    <p className="text-xl font-black text-amber-300">
                      {formatNaira(detail.totals.totalCommissionEarned)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-black text-slate-900">
                    <FileJson className="h-5 w-5 text-emerald-700" />
                    Bring Account Up to Speed (JSON Import)
                  </h2>
                  <p className="mt-0.5 text-xs font-semibold text-slate-600">
                    Upload or paste a JSON file with existing customers, hands, marked boxes, and opening balances. Always previews conflicts before writing to MongoDB.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={handleDownloadTemplate}>
                    <Download className="h-4 w-4" />
                    Template
                  </Button>
                  <Button size="sm" variant="subtle" onClick={handleLoadSample}>
                    Load Sample
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" />
                    Upload .json
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleFileSelect(e)}
                    className="hidden"
                  />
                </div>
              </div>

              <Textarea
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setPreview(null);
                  setPreviewErrors([]);
                }}
                placeholder='Paste JSON here or click "Upload .json" / "Load Sample"...'
                className="min-h-56 font-mono text-xs leading-relaxed"
              />

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={!jsonText.trim() || validating || importing}
                  onClick={() => void runImport(true)}
                >
                  {validating ? 'Checking...' : 'Validate & Preview Balances'}
                </Button>

                {preview && preview.errors.length === 0 && (
                  <Button disabled={importing} onClick={() => void runImport(false)}>
                    <Upload className="h-4 w-4" />
                    {importing
                      ? 'Importing to MongoDB...'
                      : `Confirm & Import (${preview.totals.customersCount} customers · ${formatNaira(preview.totals.totalCustomerMoneyWithCollector)})`}
                  </Button>
                )}
              </div>

              {previewErrors.length > 0 && (
                <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-4 space-y-2">
                  <p className="flex items-center gap-1.5 text-sm font-black text-red-900">
                    <AlertTriangle className="h-4 w-4" />
                    {previewErrors.length} Blocking Issue{previewErrors.length === 1 ? '' : 's'} Found (Import Blocked)
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-xs font-bold text-red-800">
                    {previewErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {preview && (
                <div className="space-y-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-emerald-950">Reconciliation Preview</h3>
                    <Badge variant={preview.errors.length === 0 ? 'emerald' : 'red'}>
                      {preview.errors.length === 0 ? 'Ready to Import' : 'Conflicts Found'}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs tabular-nums">
                    <div className="rounded-xl border border-emerald-200 bg-white p-2.5">
                      <p className="font-bold text-slate-500">Customers / Hands</p>
                      <p className="text-base font-black text-slate-900">
                        {preview.totals.customersCount} / {preview.totals.handsCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-white p-2.5">
                      <p className="font-bold text-slate-500">Marked Box Savings</p>
                      <p className="text-base font-black text-emerald-900">
                        {formatNaira(preview.totals.boxSavingsTotal)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-white p-2.5">
                      <p className="font-bold text-slate-500">Opening Balances</p>
                      <p className="text-base font-black text-blue-900">
                        {formatNaira(preview.totals.openingBalanceTotal)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-emerald-700 p-2.5 text-white">
                      <p className="font-bold text-emerald-100">Total Money Held</p>
                      <p className="text-base font-black">
                        {formatNaira(preview.totals.totalCustomerMoneyWithCollector)}
                      </p>
                    </div>
                  </div>

                  {preview.warnings.length > 0 && (
                    <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-950">
                      {preview.warnings.map((w, i) => (
                        <p key={i}>Note: {w}</p>
                      ))}
                    </div>
                  )}

                  <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-emerald-200 bg-white">
                    {preview.customers.map((c, idx) => (
                      <div key={idx} className="space-y-1.5 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-slate-900">
                            {c.name}{' '}
                            <span className="font-semibold text-slate-500">({c.phone})</span>
                          </span>
                          <span className="font-black text-emerald-800 tabular-nums">
                            {formatNaira(c.totalWithdrawableBalance)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {c.hands.map((h, hIdx) => (
                            <span
                              key={hIdx}
                              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 tabular-nums"
                            >
                              {h.label} ({PLAN_DEFAULTS[h.planFrequency].shortLabel}{' '}
                              {formatNaira(h.planAmount)} · C{h.currentCycle} · {h.markedBoxes.length}/
                              {h.totalBoxes} marked
                              {h.openingBalanceAmount > 0
                                ? ` + ${formatNaira(h.openingBalanceAmount)} open`
                                : ''}
                              )
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card className="space-y-3 p-4">
                <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                  <Smartphone className="h-4 w-4 text-emerald-700" />
                  Single-Device Lock
                </h3>
                <p className="text-xs font-semibold text-slate-600">
                  {detail.collector.activeDeviceId
                    ? `Currently locked to "${detail.collector.activeDeviceName || 'Active Phone'}".`
                    : 'Not locked yet - first phone to sign in becomes active.'}
                </p>
                <p className="text-[11px] font-medium text-slate-500">
                  Last sync:{' '}
                  {detail.collector.lastSyncAt
                    ? `${formatShortDate(detail.collector.lastSyncAt)} ${formatTime(detail.collector.lastSyncAt)}`
                    : 'Never'}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!detail.collector.activeDeviceId || updatingAccount}
                  onClick={() => void handleReleaseDevice()}
                >
                  <LockOpen className="h-4 w-4" />
                  Release Device Lock
                </Button>
              </Card>

              <Card className="space-y-3 p-4">
                <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                  <KeyRound className="h-4 w-4 text-amber-700" />
                  Reset Password / PIN
                </h3>
                <form onSubmit={(e) => void handleResetPassword(e)} className="flex gap-2">
                  <Input
                    required
                    minLength={4}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password or PIN"
                    className="min-h-10"
                  />
                  <Button type="submit" size="sm" disabled={updatingAccount}>
                    Update
                  </Button>
                </form>
              </Card>
            </div>

            <Card className="overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Onboarded Customers ({detail.customers.length})
                </h3>
              </div>
              {detail.customers.length === 0 ? (
                <div className="p-6 text-center text-sm font-semibold text-slate-500">
                  No customers imported yet. Upload a JSON above or let the collector register them on mobile.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {detail.customers.map((c) => (
                    <div key={c.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-black text-slate-900">{c.name}</p>
                          <p className="text-xs font-semibold text-slate-500">
                            {c.phone}
                            {c.address ? ` · ${c.address}` : ''}
                          </p>
                        </div>
                        <p className="text-sm font-black text-emerald-800 tabular-nums">
                          {formatNaira(c.totalWithdrawableBalance)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {c.hands.map((h) => (
                          <span
                            key={h.id}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 tabular-nums"
                          >
                            {h.label}: {PLAN_DEFAULTS[h.planFrequency].shortLabel}{' '}
                            {formatNaira(h.planAmount)} · C{h.currentCycle} ({h.markedInCurrentCycle}/
                            {h.totalBoxes}) · Bal {formatNaira(h.withdrawableBalance)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
