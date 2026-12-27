import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAdmin } from '@/app/lib/admin-auth';
import { hashPassword } from '@/app/lib/auth';
import { connectDB } from '@/app/lib/mongodb';
import { User } from '@/models/User';
import { CustomerModel } from '@/models/Customer';
import { SavingsCardModel } from '@/models/SavingsCard';
import { TransactionModel } from '@/models/Transaction';

const patchCollectorSchema = z.object({
  releaseDeviceLock: z.boolean().optional(),
  newPassword: z.string().min(4, 'Password/PIN must be at least 4 characters').max(128).optional(),
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().min(7).max(30).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'INVALID_ID', message: 'Invalid collector ID.' }, { status: 400 });
    }

    await connectDB();
    const user = await User.findById(id).lean();
    if (!user) {
      return NextResponse.json({ error: 'NOT_FOUND', message: 'Collector not found.' }, { status: 404 });
    }

    const ownerId = user._id;
    const [customers, cards, transactions] = await Promise.all([
      CustomerModel.find({ ownerId }).sort({ name: 1 }).lean(),
      SavingsCardModel.find({ ownerId }).sort({ clientCreatedAt: 1 }).lean(),
      TransactionModel.find({
        ownerId,
        type: { $in: ['OPENING_BALANCE', 'MARK_BOX', 'PAYOUT', 'START_NEW_CYCLE'] },
      })
        .sort({ timestamp: 1 })
        .lean(),
    ]);

    const txsByCard = new Map<string, typeof transactions>();
    for (const tx of transactions) {
      const cardId = tx.cardId || tx.customerId;
      const list = txsByCard.get(cardId);
      if (list) list.push(tx);
      else txsByCard.set(cardId, [tx]);
    }

    const cardsByCustomer = new Map<string, typeof cards>();
    for (const card of cards) {
      const list = cardsByCustomer.get(card.customerId);
      if (list) list.push(card);
      else cardsByCustomer.set(card.customerId, [card]);
    }

    let grandBalance = 0;
    let grandOpening = 0;
    let grandCycleSavings = 0;
    let grandCommission = 0;
    let grandPaidOut = 0;

    const customerSummaries = customers.map((c) => {
      const cCards = cardsByCustomer.get(c.id) ?? [];
      let custBalance = 0;
      let custCommission = 0;

      const hands = cCards.map((card) => {
        const hTxs = txsByCard.get(card.id) ?? [];
        const seenBoxes = new Set<string>();
        let savings = 0;
        let opening = 0;
        let commission = 0;
        let paidOut = 0;
        let currentCycle = card.currentCycle || 1;

        for (const t of hTxs) {
          if (t.type === 'START_NEW_CYCLE' && t.cycle > currentCycle) currentCycle = t.cycle;
          if (t.type === 'OPENING_BALANCE') {
            opening += t.savingsAmount;
            savings += t.savingsAmount;
          } else if (t.type === 'MARK_BOX' && !t.reversed) {
            const key = `${t.cycle}:${t.boxNumber ?? t.transactionId}`;
            if (!seenBoxes.has(key)) {
              seenBoxes.add(key);
              savings += t.savingsAmount;
              commission += t.commissionAmount;
            }
          } else if (t.type === 'PAYOUT') {
            paidOut += t.amount;
            if (t.startsNewCycle && t.cycle >= currentCycle) currentCycle = t.cycle + 1;
          }
        }

        const markedInCurrentCycle = hTxs.filter(
          (t) => t.type === 'MARK_BOX' && !t.reversed && t.cycle === currentCycle
        ).length;
        const withdrawable = Math.max(0, savings - paidOut);

        custBalance += withdrawable;
        custCommission += commission;
        grandBalance += withdrawable;
        grandOpening += opening;
        grandCycleSavings += Math.max(0, savings - opening);
        grandCommission += commission;
        grandPaidOut += paidOut;

        return {
          id: card.id,
          label: card.label,
          planFrequency: card.planFrequency,
          planAmount: card.planAmount,
          totalBoxes: card.totalBoxes,
          currentCycle,
          markedInCurrentCycle,
          openingBalance: opening,
          withdrawableBalance: withdrawable,
          commissionEarned: commission,
          active: card.active,
        };
      });

      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        address: c.address ?? '',
        active: c.active ?? true,
        hands,
        totalWithdrawableBalance: custBalance,
        totalCommissionEarned: custCommission,
      };
    });

    return NextResponse.json({
      collector: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        phone: user.phone,
        activeDeviceId: user.activeDeviceId ?? null,
        activeDeviceName: user.activeDeviceName ?? null,
        lastSyncAt: user.lastSyncAt ? user.lastSyncAt.toISOString() : null,
        createdAt: user.createdAt.toISOString(),
      },
      totals: {
        customersCount: customers.length,
        handsCount: cards.length,
        totalCustomerMoneyWithCollector: grandBalance,
        openingBalanceTotal: grandOpening,
        markedBoxSavingsTotal: grandCycleSavings,
        totalCommissionEarned: grandCommission,
        totalPaidOut: grandPaidOut,
      },
      customers: customerSummaries,
    });
  } catch (err) {
    console.error('[api/admin/collectors/[id] GET]', err);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: err instanceof Error ? err.message : 'Unable to load collector.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'INVALID_ID', message: 'Invalid collector ID.' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = patchCollectorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid update.' },
        { status: 400 }
      );
    }

    await connectDB();
    const user = await User.findById(id);
    if (!user) {
      return NextResponse.json({ error: 'NOT_FOUND', message: 'Collector not found.' }, { status: 404 });
    }

    if (parsed.data.releaseDeviceLock) {
      user.activeDeviceId = null;
      user.activeDeviceName = null;
    }
    if (parsed.data.newPassword) {
      user.passwordHash = hashPassword(parsed.data.newPassword);
    }
    if (parsed.data.name) user.name = parsed.data.name;
    if (parsed.data.phone) user.phone = parsed.data.phone;

    await user.save();

    return NextResponse.json({
      ok: true,
      collector: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        phone: user.phone,
        activeDeviceName: user.activeDeviceName ?? null,
        hasDeviceLock: Boolean(user.activeDeviceId),
      },
    });
  } catch (err) {
    console.error('[api/admin/collectors/[id] PATCH]', err);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: err instanceof Error ? err.message : 'Unable to update collector.' },
      { status: 500 }
    );
  }
}
