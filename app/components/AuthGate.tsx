'use client';

import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CloudOff,
  Lock,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { useApp } from '@/app/providers/AppProvider';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card } from './ui/card';

const SIGNUP_DISABLED = process.env.NEXT_PUBLIC_DISABLE_SIGNUP === 'true';

export function AuthGate() {
  const {
    deviceName,
    authError,
    signIn,
    register,
    enterLocalMode,
    clearAuthError,
  } = useApp();

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [conflictDevice, setConflictDevice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent, forceSwitch = false) {
    e.preventDefault();
    setSubmitting(true);
    clearAuthError();

    if (tab === 'login') {
      const result = await signIn(email, password, forceSwitch);
      if (!result.ok && result.code === 'DEVICE_MISMATCH') {
        setConflictDevice(result.activeDeviceName ?? 'another device');
      } else if (result.ok) {
        setConflictDevice(null);
      }
    } else {
      await register({ name, email, phone, password });
    }
    setSubmitting(false);
  }

  return (
    <div className="min-h-dvh bg-[#f5f7f4] px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto w-full max-w-md space-y-5"
      >
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
            <Wallet className="h-8 w-8 stroke-[2.2]" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">
            Sogo Osusu
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-600">
            Offline-first Ajo &amp; Esusu collector ledger
          </p>
        </div>

        {/* Single-Device Lock Confirmation */}
        {conflictDevice ? (
          <Card className="border-amber-400 bg-amber-50 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-amber-600 p-2 text-white">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Account Active on Another Device
                </h2>
                <p className="mt-1 text-sm font-medium text-slate-700">
                  Locked to <strong className="text-slate-900">{conflictDevice}</strong>.
                  To prevent split-brain cash conflicts, only one phone can collect at a time.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-300 bg-white p-3 text-xs font-semibold text-slate-700">
              Make sure you have synced all offline entries on the previous device before switching.
            </div>

            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="amber"
                size="lg"
                disabled={submitting}
                onClick={(e) => void handleSubmit(e as unknown as FormEvent, true)}
              >
                <Smartphone className="h-5 w-5" />
                {submitting ? 'Switching Device...' : 'Switch to This Device'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setConflictDevice(null)}
              >
                Cancel
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-5 space-y-4">
            {/* Mode Switch */}
            {!SIGNUP_DISABLED && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    clearAuthError();
                  }}
                  className={`min-h-11 rounded-lg text-sm font-extrabold transition-all ${
                    tab === 'login'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    clearAuthError();
                  }}
                  className={`min-h-11 rounded-lg text-sm font-extrabold transition-all ${
                    tab === 'register'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  New Collector
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              {tab === 'register' && (
                <>
                  <label className="block space-y-1">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                      Full Name
                    </span>
                    <Input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Sogo Adeola"
                      autoComplete="name"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                      Phone Number
                    </span>
                    <Input
                      required
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g., 0803 000 0000"
                      autoComplete="tel"
                    />
                  </label>
                </>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Email Address
                </span>
                <Input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="collector@example.com"
                  autoComplete="email"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Password / Collector PIN
                </span>
                <Input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password or 4+ digit PIN"
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                />
              </label>

              {authError && (
                <div className="flex items-start gap-2 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <span>{authError}</span>
                </div>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                <ShieldCheck className="h-5 w-5" />
                {submitting
                  ? 'Please wait...'
                  : tab === 'login'
                    ? 'Sign In & Lock This Device'
                    : 'Create Collector Account'}
              </Button>
            </form>

            <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500">
              <Smartphone className="h-3.5 w-3.5" />
              <span>Device: {deviceName}</span>
            </div>
          </Card>
        )}

        {/* Local-Only Mode Option */}
        <Card className="border-dashed border-slate-300 bg-white/80 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
            <CloudOff className="h-4 w-4 text-amber-700" />
            <span>No Network or Testing Locally?</span>
          </div>
          <p className="text-xs font-medium text-slate-600">
            All writes save directly to IndexedDB (Dexie) on this phone. You can test every card, payout, and cash reconciliation screen right now without cloud sync.
          </p>
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={enterLocalMode}
          >
            Continue in Local-Only Mode
          </Button>
        </Card>
      </motion.div>
    </div>
  );
}
