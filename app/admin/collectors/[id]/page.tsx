import { Suspense } from 'react';
import { AdminCollectorOnboardingView } from '@/app/components/admin/AdminCollectorOnboardingView';

async function AdminCollectorLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminCollectorOnboardingView collectorId={id} />;
}

export default function AdminCollectorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#f5f7f4]">
          <p className="text-sm font-extrabold text-slate-600">Loading collector...</p>
        </div>
      }
    >
      <AdminCollectorLoader params={params} />
    </Suspense>
  );
}
