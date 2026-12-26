import { NextResponse } from 'next/server';
import { requireAuthorizedDevice } from '@/app/lib/auth';
import { syncBatchRequestSchema } from '@/app/lib/validation';
import { CustomerModel } from '@/models/Customer';
import { TransactionModel } from '@/models/Transaction';

interface RejectedEvent {
  transactionId: string;
  code: string;
  reason: string;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = syncBatchRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid sync payload.',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const { deviceId, items } = parsed.data;

    // Enforce authentication + Single-Device Lock
    const auth = await requireAuthorizedDevice(request, deviceId);
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const ownerId = user._id;

    const ackedIds: string[] = [];
    const duplicateIds: string[] = [];
    const rejected: RejectedEvent[] = [];

    // Sort so CREATE_CUSTOMER runs first, then updates, rollovers, boxes, and payouts
    const priority: Record<string, number> = {
      CREATE_CUSTOMER: 0,
      UPDATE_CUSTOMER: 1,
      START_NEW_CYCLE: 2,
      MARK_BOX: 3,
      PAYOUT: 4,
    };
    const orderedItems = [...items].sort((a, b) => {
      const pDiff = (priority[a.action] ?? 9) - (priority[b.action] ?? 9);
      if (pDiff !== 0) return pDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });

    for (const item of orderedItems) {
      const { transactionId, payload } = item;

      try {
        if (payload.type === 'CREATE_CUSTOMER') {
          const { customer, transaction } = payload;

          // Idempotent upsert using $setOnInsert: never overwrite existing customer records
          await CustomerModel.updateOne(
            { ownerId, id: customer.id },
            {
              $setOnInsert: {
                id: customer.id,
                ownerId,
                name: customer.name,
                phone: customer.phone,
                address: customer.address,
                planFrequency: customer.planFrequency,
                planAmount: customer.planAmount,
                totalBoxes: customer.totalBoxes,
                commissionMode: customer.commissionMode,
                commissionBoxPosition: customer.commissionBoxPosition,
                commissionBoxNumbers: customer.commissionBoxNumbers,
                commissionAmount: customer.commissionAmount,
                currentCycle: customer.currentCycle || 1,
                cycleStartDate: customer.cycleStartDate,
                active: customer.active ?? true,
                notes: customer.notes,
                clientCreatedAt: customer.createdAt,
                clientUpdatedAt: customer.updatedAt,
              },
            },
            { upsert: true }
          );

          // Idempotent append-only event log
          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                type: 'CREATE_CUSTOMER',
                cycle: transaction.cycle || 1,
                amount: 0,
                savingsAmount: 0,
                commissionAmount: 0,
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          if (txResult.upsertedCount > 0) {
            ackedIds.push(transactionId);
          } else {
            duplicateIds.push(transactionId);
          }
          continue;
        }

        if (payload.type === 'UPDATE_CUSTOMER') {
          const { customer, transaction } = payload;

          // Append-only audit event first (idempotent via transactionId unique index)
          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                type: 'UPDATE_CUSTOMER',
                cycle: transaction.cycle || customer.currentCycle || 1,
                amount: 0,
                savingsAmount: 0,
                commissionAmount: 0,
                changes: transaction.changes ?? [],
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          // Apply profile & plan metadata only if this update is newer than stored clientUpdatedAt
          await CustomerModel.updateOne(
            {
              ownerId,
              id: customer.id,
              $or: [
                { clientUpdatedAt: { $exists: false } },
                { clientUpdatedAt: { $lte: customer.updatedAt } },
              ],
            },
            {
              $set: {
                name: customer.name,
                phone: customer.phone,
                address: customer.address,
                planFrequency: customer.planFrequency,
                planAmount: customer.planAmount,
                totalBoxes: customer.totalBoxes,
                commissionMode: customer.commissionMode,
                commissionBoxPosition: customer.commissionBoxPosition,
                commissionBoxNumbers: customer.commissionBoxNumbers,
                commissionAmount: customer.commissionAmount,
                active: customer.active,
                notes: customer.notes,
                clientUpdatedAt: customer.updatedAt,
              },
            }
          );

          if (txResult.upsertedCount > 0) {
            ackedIds.push(transactionId);
          } else {
            duplicateIds.push(transactionId);
          }
          continue;
        }

        if (payload.type === 'START_NEW_CYCLE') {
          const { transaction } = payload;

          const existingTx = await TransactionModel.findOne({ transactionId }).lean();
          if (existingTx) {
            duplicateIds.push(transactionId);
            continue;
          }

          const customer = await CustomerModel.findOne({
            ownerId,
            id: transaction.customerId,
          }).lean();

          if (!customer) {
            rejected.push({
              transactionId,
              code: 'CUSTOMER_NOT_FOUND',
              reason: 'Customer does not exist on server yet.',
            });
            continue;
          }

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                type: 'START_NEW_CYCLE',
                cycle: transaction.cycle,
                amount: 0,
                savingsAmount: 0,
                commissionAmount: 0,
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          await CustomerModel.updateOne(
            { ownerId, id: transaction.customerId, currentCycle: { $lt: transaction.cycle } },
            {
              $set: {
                currentCycle: transaction.cycle,
                cycleStartDate: transaction.localDate,
                clientUpdatedAt: transaction.timestamp,
              },
            }
          );

          if (txResult.upsertedCount > 0) {
            ackedIds.push(transactionId);
          } else {
            duplicateIds.push(transactionId);
          }
          continue;
        }

        if (payload.type === 'MARK_BOX') {
          const { transaction } = payload;

          // Fast idempotency check first: if this exact transactionId already exists, treat as safe retry
          const existingTx = await TransactionModel.findOne({ transactionId }).lean();
          if (existingTx) {
            duplicateIds.push(transactionId);
            continue;
          }

          if (typeof transaction.boxNumber !== 'number') {
            rejected.push({
              transactionId,
              code: 'MISSING_BOX_NUMBER',
              reason: 'MARK_BOX event is missing boxNumber.',
            });
            continue;
          }

          const customer = await CustomerModel.findOne({
            ownerId,
            id: transaction.customerId,
          }).lean();

          if (!customer) {
            rejected.push({
              transactionId,
              code: 'CUSTOMER_NOT_FOUND',
              reason: 'Customer does not exist on server yet.',
            });
            continue;
          }

          if (transaction.boxNumber < 1 || transaction.boxNumber > customer.totalBoxes) {
            rejected.push({
              transactionId,
              code: 'INVALID_BOX_NUMBER',
              reason: `Box #${transaction.boxNumber} exceeds customer's ${customer.totalBoxes}-box card.`,
            });
            continue;
          }

          // Server-side invariant check: savings + commission must equal amount
          if (transaction.savingsAmount + transaction.commissionAmount !== transaction.amount) {
            rejected.push({
              transactionId,
              code: 'AMOUNT_MISMATCH',
              reason: 'Savings + commission does not equal contribution amount.',
            });
            continue;
          }

          // Append-only idempotent insert with $setOnInsert
          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                type: 'MARK_BOX',
                cycle: transaction.cycle,
                amount: transaction.amount,
                boxNumber: transaction.boxNumber,
                isCommissionBox: Boolean(transaction.isCommissionBox),
                savingsAmount: transaction.savingsAmount,
                commissionAmount: transaction.commissionAmount,
                paymentMethod: transaction.paymentMethod || 'CASH',
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          // Update convenience hint fields (never balance totals!) on the Customer document
          await CustomerModel.updateOne(
            {
              ownerId,
              id: transaction.customerId,
              $or: [
                { lastPaidDate: { $exists: false } },
                { lastPaidDate: null },
                { lastPaidDate: { $lt: transaction.localDate } },
              ],
            },
            {
              $set: {
                lastPaidDate: transaction.localDate,
                clientUpdatedAt: transaction.timestamp,
              },
            }
          );

          if (txResult.upsertedCount > 0) {
            ackedIds.push(transactionId);
          } else {
            duplicateIds.push(transactionId);
          }
          continue;
        }

        if (payload.type === 'PAYOUT') {
          const { transaction } = payload;

          const existingTx = await TransactionModel.findOne({ transactionId }).lean();
          if (existingTx) {
            duplicateIds.push(transactionId);
            continue;
          }

          const customer = await CustomerModel.findOne({
            ownerId,
            id: transaction.customerId,
          }).lean();

          if (!customer) {
            rejected.push({
              transactionId,
              code: 'CUSTOMER_NOT_FOUND',
              reason: 'Customer does not exist on server yet.',
            });
            continue;
          }

          // Recompute authoritative accumulated withdrawable balance across ALL cycles
          // (customers can roll over multiple cycles without taking a payout!)
          const ledgerTxs = await TransactionModel.find({
            ownerId,
            customerId: transaction.customerId,
            type: { $in: ['MARK_BOX', 'PAYOUT'] },
          }).lean();

          const seenBoxes = new Set<string>();
          let savingsSum = 0;
          let payoutSum = 0;
          for (const t of ledgerTxs) {
            if (t.type === 'MARK_BOX') {
              const boxKey = `${t.cycle}:${t.boxNumber ?? t.transactionId}`;
              if (!seenBoxes.has(boxKey)) {
                seenBoxes.add(boxKey);
                savingsSum += t.savingsAmount;
              }
            }
            if (t.type === 'PAYOUT') payoutSum += t.amount;
          }
          const available = Math.max(0, savingsSum - payoutSum);

          if (transaction.amount > available) {
            rejected.push({
              transactionId,
              code: 'PAYOUT_EXCEEDS_BALANCE',
              reason: `Payout ₦${transaction.amount} exceeds server withdrawable balance ₦${available}.`,
            });
            continue;
          }

          if (transaction.payoutType === 'FULL_CYCLE' && transaction.amount !== available) {
            rejected.push({
              transactionId,
              code: 'INVALID_FULL_PAYOUT_AMOUNT',
              reason: `Full payout must equal the exact withdrawable balance ₦${available}.`,
            });
            continue;
          }

          if (transaction.startsNewCycle && transaction.amount < available) {
            rejected.push({
              transactionId,
              code: 'CANNOT_RESET_WITH_REMAINING_BALANCE',
              reason: `Cannot reset cycle while ₦${available - transaction.amount} remains unpaid.`,
            });
            continue;
          }

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                type: 'PAYOUT',
                cycle: transaction.cycle,
                amount: transaction.amount,
                savingsAmount: 0,
                commissionAmount: 0,
                payoutType: transaction.payoutType || 'FULL_CYCLE',
                startsNewCycle: Boolean(transaction.startsNewCycle),
                paymentMethod: transaction.paymentMethod || 'CASH',
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          // Advance cycle hint when payout resets the card
          if (transaction.startsNewCycle) {
            await CustomerModel.updateOne(
              { ownerId, id: transaction.customerId, currentCycle: { $lte: transaction.cycle } },
              {
                $set: {
                  currentCycle: transaction.cycle + 1,
                  cycleStartDate: transaction.localDate,
                  clientUpdatedAt: transaction.timestamp,
                },
              }
            );
          }

          if (txResult.upsertedCount > 0) {
            ackedIds.push(transactionId);
          } else {
            duplicateIds.push(transactionId);
          }
        }
      } catch (itemErr: unknown) {
        // Handle MongoDB duplicate key race cleanly (11000)
        const mongoErr = itemErr as { code?: number; keyPattern?: Record<string, unknown> };
        if (mongoErr?.code === 11000) {
          if (mongoErr.keyPattern?.transactionId) {
            duplicateIds.push(transactionId);
          } else {
            rejected.push({
              transactionId,
              code: 'DUPLICATE_BOX',
              reason: 'This box was already marked for this cycle.',
            });
          }
        } else {
          console.error('[api/sync] item error', transactionId, itemErr);
          rejected.push({
            transactionId,
            code: 'ITEM_ERROR',
            reason: itemErr instanceof Error ? itemErr.message : 'Unexpected sync error.',
          });
        }
      }
    }

    user.lastSyncAt = new Date();
    await user.save();

    return NextResponse.json({
      ackedIds,
      duplicateIds,
      rejected,
      syncedAt: user.lastSyncAt.toISOString(),
    });
  } catch (err) {
    console.error('[api/sync]', err);
    const message = err instanceof Error ? err.message : 'Sync failed on server.';
    return NextResponse.json({ error: 'SERVER_ERROR', message }, { status: 500 });
  }
}
