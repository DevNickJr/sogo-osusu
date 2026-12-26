'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertTriangle, Wallet } from 'lucide-react';
import { cn } from './lib/utils';
import { useApp } from './providers/AppProvider';
import { AuthGate } from './components/AuthGate';
import { StatusBar } from './components/StatusBar';
import { BottomNav, type AppTab } from './components/BottomNav';
import { CustomerList } from './components/CustomerList';
import { AddCustomerModal } from './components/AddCustomerModal';
import { DigitalCardModal } from './components/DigitalCardModal';
import { EndOfDaySummary } from './components/EndOfDaySummary';
import { AccountPanel } from './components/AccountPanel';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'warning' | 'error';
}

export default function HomePage() {
  const { mode, ledger } = useApp();
  const [activeTab, setActiveTab] = useState<AppTab>('customers');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const notify = useCallback(
    (message: string, tone: 'success' | 'warning' | 'error' = 'success') => {
      setToast({ id: Date.now(), message, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (mode === 'loading') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#f5f7f4] gap-3">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
          <Wallet className="h-7 w-7 animate-pulse" />
        </div>
        <p className="text-sm font-extrabold text-slate-700">Loading offline ledger...</p>
      </div>
    );
  }

  if (mode === 'unauthenticated') {
    return <AuthGate />;
  }

  return (
    <div className="min-h-dvh bg-[#f5f7f4]">
      <StatusBar
        onOpenAccount={() => setActiveTab('account')}
        onSwitchDevice={() => setActiveTab('account')}
        onNotify={notify}
      />

      <main className="mx-auto max-w-2xl px-3 pt-3">
        <AnimatePresence mode="wait">
          {activeTab === 'customers' && (
            <motion.section
              key="customers"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              <CustomerList
                onSelectCustomer={(id) => setSelectedCustomerId(id)}
                onAddCustomer={() => setShowAddCustomer(true)}
                onNotify={notify}
              />
            </motion.section>
          )}

          {activeTab === 'reconcile' && (
            <motion.section
              key="reconcile"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              <EndOfDaySummary />
            </motion.section>
          )}

          {activeTab === 'account' && (
            <motion.section
              key="account"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              <AccountPanel onNotify={notify} />
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <BottomNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        pendingCount={ledger.pendingSyncCount + ledger.failedSyncCount}
      />

      <AddCustomerModal
        open={showAddCustomer}
        onClose={() => setShowAddCustomer(false)}
        onCreated={(name) => notify(`${name} added to your ledger!`, 'success')}
      />

      <DigitalCardModal
        customerId={selectedCustomerId}
        onClose={() => setSelectedCustomerId(null)}
        onNotify={notify}
      />

      {/* Transient Feedback Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            className="pointer-events-none fixed inset-x-3 top-16 z-[60] mx-auto max-w-md"
          >
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'flex items-center gap-2.5 rounded-2xl border-2 px-4 py-3 text-sm font-extrabold shadow-xl',
                toast.tone === 'success' &&
                  'border-emerald-800 bg-emerald-700 text-white',
                toast.tone === 'warning' &&
                  'border-amber-700 bg-amber-600 text-white',
                toast.tone === 'error' &&
                  'border-red-800 bg-red-700 text-white'
              )}
            >
              {toast.tone === 'success' ? (
                <CheckCircle2 className="h-5 w-5 shrink-0" />
              ) : (
                <AlertTriangle className="h-5 w-5 shrink-0" />
              )}
              <span className="leading-snug">{toast.message}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
