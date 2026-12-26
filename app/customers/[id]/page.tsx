import { Suspense } from 'react';
import { CustomerDetailView } from '@/app/components/CustomerDetailView';

async function CustomerDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CustomerDetailView customerId={id} />;
}

export default function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#f5f7f4]">
          <p className="text-sm font-extrabold text-slate-600">Loading customer...</p>
        </div>
      }
    >
      <CustomerDetailLoader params={params} />
    </Suspense>
  );
}
