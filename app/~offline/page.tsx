import Link from 'next/link';
import { WifiOff } from 'lucide-react';

export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-[#f5f7f4] px-6 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-600 text-white shadow-md">
        <WifiOff className="h-8 w-8" />
      </div>
      <h1 className="text-2xl font-black text-slate-900">You are offline</h1>
      <p className="mt-2 max-w-xs text-sm font-medium text-slate-600">
        Your local ledger stays saved on this phone in IndexedDB. Return to your saved home screen to continue marking boxes.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-emerald-700 px-6 py-3 text-sm font-extrabold text-white shadow-sm"
      >
        Open Offline Ledger
      </Link>
    </main>
  );
}
