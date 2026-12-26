import { NextResponse } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { requireAuthorizedDevice, toPublicUser } from '@/app/lib/auth';
import { CustomerModel } from '@/models/Customer';
import { TransactionModel } from '@/models/Transaction';

export async function GET(request: Request) {
  try {
    const auth = await requireAuthorizedDevice(request);
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const ownerId = user._id;

    const [customers, transactions] = await Promise.all([
      CustomerModel.find({ ownerId }).sort({ name: 1 }).lean(),
      TransactionModel.find({ ownerId }).sort({ timestamp: 1 }).lean(),
    ]);

    const normalizedCustomers = customers.map((c) => ({
      id: c.id,
      ownerId: String(c.ownerId),
      name: c.name,
      phone: c.phone,
      address: c.address ?? '',
      planFrequency: c.planFrequency,
      planAmount: c.planAmount,
      totalBoxes: c.totalBoxes,
      commissionMode: c.commissionMode,
      commissionBoxPosition: c.commissionBoxPosition,
      commissionBoxNumbers: c.commissionBoxNumbers ?? [],
      commissionAmount: c.commissionAmount ?? 0,
      currentCycle: c.currentCycle ?? 1,
      cycleStartDate: c.cycleStartDate,
      active: c.active ?? true,
      lastPaidDate: c.lastPaidDate,
      notes: c.notes,
      createdAt: c.clientCreatedAt || c.createdAt.toISOString(),
      updatedAt: c.clientUpdatedAt || c.updatedAt.toISOString(),
      synced: true,
    }));

    const normalizedTransactions = transactions.map((t) => ({
      id: t.transactionId,
      ownerId: String(t.ownerId),
      customerId: t.customerId,
      type: t.type,
      cycle: t.cycle,
      amount: t.amount,
      boxNumber: t.boxNumber,
      isCommissionBox: t.isCommissionBox ?? false,
      savingsAmount: t.savingsAmount ?? 0,
      commissionAmount: t.commissionAmount ?? 0,
      payoutType: t.payoutType,
      startsNewCycle: t.startsNewCycle ?? false,
      paymentMethod: t.paymentMethod ?? 'CASH',
      changes: t.changes ?? undefined,
      note: t.note,
      localDate: t.localDate,
      timestamp: t.timestamp,
      synced: true,
    }));

    return NextResponse.json({
      user: toPublicUser(user),
      customers: normalizedCustomers,
      transactions: normalizedTransactions,
      pulledAt: new Date().toISOString(),
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error('[api/bootstrap]', err);
    const message = err instanceof Error ? err.message : 'Unable to pull ledger snapshot.';
    return NextResponse.json({ error: 'SERVER_ERROR', message }, { status: 500 });
  }
}
