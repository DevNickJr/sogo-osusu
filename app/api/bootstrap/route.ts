import { NextResponse } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { requireAuthorizedDevice, toPublicUser } from '@/app/lib/auth';
import { CustomerModel } from '@/models/Customer';
import { SavingsCardModel } from '@/models/SavingsCard';
import { TransactionModel } from '@/models/Transaction';
import type { CommissionBoxPosition, CommissionMode, PlanFrequency } from '@/app/lib/db';

export async function GET(request: Request) {
  try {
    const auth = await requireAuthorizedDevice(request);
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const ownerId = user._id;

    const [customers, cards, transactions] = await Promise.all([
      CustomerModel.find({ ownerId }).sort({ name: 1 }).lean(),
      SavingsCardModel.find({ ownerId }).sort({ clientCreatedAt: 1 }).lean(),
      TransactionModel.find({ ownerId }).sort({ timestamp: 1 }).lean(),
    ]);

    const normalizedCustomers = customers.map((c) => ({
      id: c.id,
      ownerId: String(c.ownerId),
      name: c.name,
      phone: c.phone,
      address: c.address ?? '',
      active: c.active ?? true,
      lastPaidDate: c.lastPaidDate,
      notes: c.notes,
      createdAt: c.clientCreatedAt || c.createdAt.toISOString(),
      updatedAt: c.clientUpdatedAt || c.updatedAt.toISOString(),
      synced: true,
    }));

    const normalizedCards = cards.map((card) => ({
      id: card.id,
      ownerId: String(card.ownerId),
      customerId: card.customerId,
      label: card.label || 'Daily Hand',
      planFrequency: card.planFrequency,
      planAmount: card.planAmount,
      totalBoxes: card.totalBoxes,
      commissionMode: card.commissionMode,
      commissionBoxPosition: card.commissionBoxPosition,
      commissionBoxNumbers: card.commissionBoxNumbers ?? [],
      commissionAmount: card.commissionAmount ?? 0,
      currentCycle: card.currentCycle ?? 1,
      cycleStartDate: card.cycleStartDate,
      active: card.active ?? true,
      lastPaidDate: card.lastPaidDate,
      notes: card.notes,
      createdAt: card.clientCreatedAt || card.createdAt.toISOString(),
      updatedAt: card.clientUpdatedAt || card.updatedAt.toISOString(),
      synced: true,
    }));

    // Backward-compatibility: synthesize a default card for legacy MongoDB Customer docs
    const customersWithCards = new Set(normalizedCards.map((c) => c.customerId));
    for (const c of customers) {
      if (!customersWithCards.has(c.id) && c.planAmount && c.totalBoxes) {
        const freq: PlanFrequency = c.planFrequency || 'DAILY';
        const freqLabel =
          freq === 'WEEKLY' ? 'Weekly' : freq === 'MONTHLY' ? 'Monthly' : 'Daily';
        normalizedCards.push({
          id: c.id,
          ownerId: String(c.ownerId),
          customerId: c.id,
          label: `${freqLabel} Hand`,
          planFrequency: freq,
          planAmount: c.planAmount,
          totalBoxes: c.totalBoxes,
          commissionMode: (c.commissionMode as CommissionMode) || 'BOX',
          commissionBoxPosition: (c.commissionBoxPosition as CommissionBoxPosition) || 'LAST',
          commissionBoxNumbers: c.commissionBoxNumbers ?? [c.totalBoxes],
          commissionAmount: c.commissionAmount ?? 0,
          currentCycle: c.currentCycle ?? 1,
          cycleStartDate: c.cycleStartDate || (c.clientCreatedAt || c.createdAt.toISOString()).slice(0, 10),
          active: c.active ?? true,
          lastPaidDate: c.lastPaidDate,
          notes: undefined,
          createdAt: c.clientCreatedAt || c.createdAt.toISOString(),
          updatedAt: c.clientUpdatedAt || c.updatedAt.toISOString(),
          synced: true,
        });
      }
    }

    const normalizedTransactions = transactions.map((t) => ({
      id: t.transactionId,
      ownerId: String(t.ownerId),
      customerId: t.customerId,
      cardId: t.cardId || t.customerId,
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
      reversedTransactionId: t.reversedTransactionId ?? undefined,
      changes: t.changes ?? undefined,
      note: t.note,
      localDate: t.localDate,
      timestamp: t.timestamp,
      synced: true,
    }));

    return NextResponse.json({
      user: toPublicUser(user),
      customers: normalizedCustomers,
      cards: normalizedCards,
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
