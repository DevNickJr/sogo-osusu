'use client';

import { motion } from 'motion/react';
import { Banknote, RefreshCw, Users } from 'lucide-react';
import { cn } from '@/app/lib/utils';

export type AppTab = 'customers' | 'reconcile' | 'account';

interface BottomNavProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  pendingCount: number;
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: typeof Users;
}> = [
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'reconcile', label: 'Cash Bag', icon: Banknote },
  { id: 'account', label: 'Sync & ID', icon: RefreshCw },
];

export function BottomNav({ activeTab, onTabChange, pendingCount }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-slate-200 bg-white/95 backdrop-blur-md pb-safe"
    >
      <div className="mx-auto grid max-w-2xl grid-cols-3 px-2 pt-1.5">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={cn(
                'relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-extrabold transition-colors active:scale-95',
                isActive ? 'text-emerald-800' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="bottom-nav-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-x-3 top-0 h-1 rounded-full bg-emerald-700"
                />
              )}
              <span className="relative">
                <Icon className={cn('h-5 w-5', isActive && 'stroke-[2.5]')} />
                {id === 'account' && pendingCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-black text-white tabular-nums">
                    {pendingCount > 99 ? '99+' : pendingCount}
                  </span>
                )}
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
