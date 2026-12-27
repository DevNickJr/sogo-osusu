import { NextResponse } from 'next/server';
import { requireAuthorizedDevice } from '@/app/lib/auth';
import { syncBatchRequestSchema } from '@/app/lib/validation';
import { CustomerModel } from '@/models/Customer';
import { SavingsCardModel } from '@/models/SavingsCard';
import { TransactionModel } from '@/models/Transaction';

interface RejectedEvent {
  transactionId: string;
  code: string;
  reason: string;
}

let legacyIndexChecked = false;

/**
 * One-time safe cleanup of the old per-customer unique MARK_BOX index so a single customer
 * can hold multiple hands (cards) and mark Box #1 on each hand independently.
 */
async function ensureMultiHandIndexes() {
  if (legacyIndexChecked) return;
  legacyIndexChecked = true;
  try {
    const indexes = await TransactionModel.collection.indexes();
    for (const legacyName of [
      'ownerId_1_customerId_1_cycle_1_boxNumber_1',
      'owner_card_cycle_box_unique',
    ]) {
      if (indexes.some((idx) => idx.name === legacyName)) {
        await TransactionModel.collection.dropIndex(legacyName);
      }
    }
  } catch {
    // Ignore if collection does not exist yet or index already removed
  }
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
    const auth = await requireAuthorizedDevice(request, deviceId);
    if (!auth.ok) return auth.response;

    await ensureMultiHandIndexes();

    const { user } = auth;
    const ownerId = user._id;

    const ackedIds: string[] = [];
    const duplicateIds: string[] = [];
    const rejected: RejectedEvent[] = [];

    const priority: Record<string, number> = {
      CREATE_CUSTOMER: 0,
      CREATE_CARD: 1,
      UPDATE_CUSTOMER: 2,
      UPDATE_CARD: 3,
      START_NEW_CYCLE: 4,
      MARK_BOX: 5,
      UNMARK_BOX: 6,
      PAYOUT: 7,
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
          const { customer, card, transaction } = payload;

          await CustomerModel.updateOne(
            { ownerId, id: customer.id },
            {
              $setOnInsert: {
                id: customer.id,
                ownerId,
                name: customer.name,
                phone: customer.phone,
                address: customer.address,
                active: customer.active ?? true,
                notes: customer.notes,
                clientCreatedAt: customer.createdAt,
                clientUpdatedAt: customer.updatedAt,
              },
            },
            { upsert: true }
          );

          if (card) {
            await SavingsCardModel.updateOne(
              { ownerId, id: card.id },
              {
                $setOnInsert: {
                  id: card.id,
                  ownerId,
                  customerId: customer.id,
                  label: card.label,
                  planFrequency: card.planFrequency,
                  planAmount: card.planAmount,
                  totalBoxes: card.totalBoxes,
                  commissionMode: card.commissionMode,
                  commissionBoxPosition: card.commissionBoxPosition,
                  commissionBoxNumbers: card.commissionBoxNumbers,
                  commissionAmount: card.commissionAmount,
                  currentCycle: card.currentCycle || 1,
                  cycleStartDate: card.cycleStartDate,
                  active: card.active ?? true,
                  notes: card.notes,
                  clientCreatedAt: card.createdAt,
                  clientUpdatedAt: card.updatedAt,
                },
              },
              { upsert: true }
            );
          }

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                cardId: transaction.cardId || card?.id,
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

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'UPDATE_CUSTOMER') {
          const { customer, transaction } = payload;

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                type: 'UPDATE_CUSTOMER',
                cycle: transaction.cycle || 1,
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
                active: customer.active,
                notes: customer.notes,
                clientUpdatedAt: customer.updatedAt,
              },
            }
          );

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'CREATE_CARD') {
          const { card, transaction } = payload;

          await SavingsCardModel.updateOne(
            { ownerId, id: card.id },
            {
              $setOnInsert: {
                id: card.id,
                ownerId,
                customerId: card.customerId,
                label: card.label,
                planFrequency: card.planFrequency,
                planAmount: card.planAmount,
                totalBoxes: card.totalBoxes,
                commissionMode: card.commissionMode,
                commissionBoxPosition: card.commissionBoxPosition,
                commissionBoxNumbers: card.commissionBoxNumbers,
                commissionAmount: card.commissionAmount,
                currentCycle: card.currentCycle || 1,
                cycleStartDate: card.cycleStartDate,
                active: card.active ?? true,
                notes: card.notes,
                clientCreatedAt: card.createdAt,
                clientUpdatedAt: card.updatedAt,
              },
            },
            { upsert: true }
          );

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                cardId: card.id,
                type: 'CREATE_CARD',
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

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'UPDATE_CARD') {
          const { card, transaction } = payload;

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                cardId: card.id,
                type: 'UPDATE_CARD',
                cycle: transaction.cycle || card.currentCycle || 1,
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

          await SavingsCardModel.updateOne(
            {
              ownerId,
              id: card.id,
              $or: [
                { clientUpdatedAt: { $exists: false } },
                { clientUpdatedAt: { $lte: card.updatedAt } },
              ],
            },
            {
              $set: {
                label: card.label,
                planFrequency: card.planFrequency,
                planAmount: card.planAmount,
                totalBoxes: card.totalBoxes,
                commissionMode: card.commissionMode,
                commissionBoxPosition: card.commissionBoxPosition,
                commissionBoxNumbers: card.commissionBoxNumbers,
                commissionAmount: card.commissionAmount,
                active: card.active,
                notes: card.notes,
                clientUpdatedAt: card.updatedAt,
              },
            }
          );

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'START_NEW_CYCLE') {
          const { transaction } = payload;
          const cardId = transaction.cardId || transaction.customerId;

          const existingTx = await TransactionModel.findOne({ transactionId }).lean();
          if (existingTx) {
            duplicateIds.push(transactionId);
            continue;
          }

          const card = await SavingsCardModel.findOne({ ownerId, id: cardId }).lean();
          if (!card) {
            const legacyCustomer = await CustomerModel.findOne({
              ownerId,
              id: transaction.customerId,
            }).lean();
            if (!legacyCustomer) {
              rejected.push({
                transactionId,
                code: 'CARD_NOT_FOUND',
                reason: 'Savings hand does not exist on server yet.',
              });
              continue;
            }
          }

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                cardId,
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

          await SavingsCardModel.updateOne(
            { ownerId, id: cardId, currentCycle: { $lt: transaction.cycle } },
            {
              $set: {
                currentCycle: transaction.cycle,
                cycleStartDate: transaction.localDate,
                clientUpdatedAt: transaction.timestamp,
              },
            }
          );

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'MARK_BOX') {
          const { transaction } = payload;
          const cardId = transaction.cardId || transaction.customerId;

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

          let maxBoxes = 0;
          const card = await SavingsCardModel.findOne({ ownerId, id: cardId }).lean();
          if (card) {
            maxBoxes = card.totalBoxes;
          } else {
            const legacyCustomer = await CustomerModel.findOne({
              ownerId,
              id: transaction.customerId,
            }).lean();
            if (!legacyCustomer) {
              rejected.push({
                transactionId,
                code: 'CARD_NOT_FOUND',
                reason: 'Savings hand does not exist on server yet.',
              });
              continue;
            }
            maxBoxes = legacyCustomer.totalBoxes ?? 31;
          }

          if (transaction.boxNumber < 1 || transaction.boxNumber > maxBoxes) {
            rejected.push({
              transactionId,
              code: 'INVALID_BOX_NUMBER',
              reason: `Box #${transaction.boxNumber} exceeds this hand's ${maxBoxes}-box card.`,
            });
            continue;
          }

          if (transaction.savingsAmount + transaction.commissionAmount !== transaction.amount) {
            rejected.push({
              transactionId,
              code: 'AMOUNT_MISMATCH',
              reason: 'Savings + commission does not equal contribution amount.',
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
                cardId,
                type: 'MARK_BOX',
                cycle: transaction.cycle,
                amount: transaction.amount,
                boxNumber: transaction.boxNumber,
                isCommissionBox: Boolean(transaction.isCommissionBox),
                savingsAmount: transaction.savingsAmount,
                commissionAmount: transaction.commissionAmount,
                paymentMethod: transaction.paymentMethod || 'CASH',
                reversed: false,
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          await Promise.all([
            SavingsCardModel.updateOne(
              {
                ownerId,
                id: cardId,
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
            ),
            CustomerModel.updateOne(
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
            ),
          ]);

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'UNMARK_BOX') {
          const { transaction } = payload;
          const cardId = transaction.cardId || transaction.customerId;

          const existingTx = await TransactionModel.findOne({ transactionId }).lean();
          if (existingTx) {
            duplicateIds.push(transactionId);
            continue;
          }

          if (typeof transaction.boxNumber !== 'number') {
            rejected.push({
              transactionId,
              code: 'MISSING_BOX_NUMBER',
              reason: 'UNMARK_BOX event is missing boxNumber.',
            });
            continue;
          }

          if (!transaction.note || transaction.note.trim().length < 3) {
            rejected.push({
              transactionId,
              code: 'REASON_REQUIRED',
              reason: 'A reason (at least 3 characters) is required to unmark a box.',
            });
            continue;
          }

          // Locate the active (non-reversed) MARK_BOX event
          const targetBoxTx = await TransactionModel.findOne({
            ownerId,
            cardId,
            cycle: transaction.cycle,
            boxNumber: transaction.boxNumber,
            type: 'MARK_BOX',
            reversed: { $ne: true },
          }).lean();

          if (!targetBoxTx) {
            rejected.push({
              transactionId,
              code: 'BOX_NOT_MARKED',
              reason: `Box #${transaction.boxNumber} is not currently marked in Cycle #${transaction.cycle}.`,
            });
            continue;
          }

          // Ensure reversing this box won't make withdrawable balance negative (e.g. already paid out)
          if (targetBoxTx.savingsAmount > 0) {
            const balanceTxs = await TransactionModel.find({
              ownerId,
              cardId,
              type: { $in: ['OPENING_BALANCE', 'MARK_BOX', 'PAYOUT'] },
            }).lean();

            let savingsSum = 0;
            let payoutSum = 0;
            for (const t of balanceTxs) {
              if (t.type === 'OPENING_BALANCE') savingsSum += t.savingsAmount;
              else if (t.type === 'MARK_BOX' && !t.reversed) savingsSum += t.savingsAmount;
              else if (t.type === 'PAYOUT') payoutSum += t.amount;
            }
            const available = Math.max(0, savingsSum - payoutSum);
            if (targetBoxTx.savingsAmount > available) {
              rejected.push({
                transactionId,
                code: 'ALREADY_PAID_OUT',
                reason: `Cannot unmark Box #${transaction.boxNumber} because its savings were already withdrawn.`,
              });
              continue;
            }
          }

          const txResult = await TransactionModel.updateOne(
            { transactionId },
            {
              $setOnInsert: {
                transactionId,
                ownerId,
                customerId: transaction.customerId,
                cardId,
                type: 'UNMARK_BOX',
                cycle: transaction.cycle,
                amount: targetBoxTx.amount,
                boxNumber: transaction.boxNumber,
                isCommissionBox: Boolean(targetBoxTx.isCommissionBox),
                savingsAmount: targetBoxTx.savingsAmount,
                commissionAmount: targetBoxTx.commissionAmount,
                paymentMethod: targetBoxTx.paymentMethod || 'CASH',
                reversedTransactionId: targetBoxTx.transactionId,
                note: transaction.note.trim(),
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          await TransactionModel.updateOne(
            { _id: targetBoxTx._id },
            { $set: { reversed: true } }
          );

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
          continue;
        }

        if (payload.type === 'PAYOUT') {
          const { transaction } = payload;
          const cardId = transaction.cardId || transaction.customerId;

          const existingTx = await TransactionModel.findOne({ transactionId }).lean();
          if (existingTx) {
            duplicateIds.push(transactionId);
            continue;
          }

          // Recompute authoritative accumulated balance across ALL cycles for THIS hand
          const ledgerTxs =
            cardId === transaction.customerId
              ? await TransactionModel.find({
                  ownerId,
                  customerId: transaction.customerId,
                  $or: [{ cardId }, { cardId: { $exists: false } }, { cardId: null }],
                  type: { $in: ['OPENING_BALANCE', 'MARK_BOX', 'PAYOUT'] },
                }).lean()
              : await TransactionModel.find({
                  ownerId,
                  cardId,
                  type: { $in: ['OPENING_BALANCE', 'MARK_BOX', 'PAYOUT'] },
                }).lean();

          const seenBoxes = new Set<string>();
          let savingsSum = 0;
          let payoutSum = 0;
          for (const t of ledgerTxs) {
            if (t.type === 'OPENING_BALANCE') {
              savingsSum += t.savingsAmount;
            } else if (t.type === 'MARK_BOX' && !t.reversed) {
              const boxKey = `${t.cycle}:${t.boxNumber ?? t.transactionId}`;
              if (!seenBoxes.has(boxKey)) {
                seenBoxes.add(boxKey);
                savingsSum += t.savingsAmount;
              }
            } else if (t.type === 'PAYOUT') {
              payoutSum += t.amount;
            }
          }
          const available = Math.max(0, savingsSum - payoutSum);

          if (transaction.amount > available) {
            rejected.push({
              transactionId,
              code: 'PAYOUT_EXCEEDS_BALANCE',
              reason: `Payout ₦${transaction.amount} exceeds withdrawable balance ₦${available} for this hand.`,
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
                cardId,
                type: 'PAYOUT',
                cycle: transaction.cycle,
                amount: transaction.amount,
                savingsAmount: 0,
                commissionAmount: 0,
                payoutType: transaction.payoutType || 'FULL_CYCLE',
                startsNewCycle: Boolean(transaction.startsNewCycle),
                paymentMethod: transaction.paymentMethod || 'CASH',
                reversed: false,
                note: transaction.note,
                localDate: transaction.localDate,
                timestamp: transaction.timestamp,
                deviceId,
              },
            },
            { upsert: true }
          );

          if (transaction.startsNewCycle) {
            await SavingsCardModel.updateOne(
              { ownerId, id: cardId, currentCycle: { $lte: transaction.cycle } },
              {
                $set: {
                  currentCycle: transaction.cycle + 1,
                  cycleStartDate: transaction.localDate,
                  clientUpdatedAt: transaction.timestamp,
                },
              }
            );
          }

          if (txResult.upsertedCount > 0) ackedIds.push(transactionId);
          else duplicateIds.push(transactionId);
        }
      } catch (itemErr: unknown) {
        const mongoErr = itemErr as { code?: number; keyPattern?: Record<string, unknown> };
        if (mongoErr?.code === 11000) {
          if (mongoErr.keyPattern?.transactionId) {
            duplicateIds.push(transactionId);
          } else {
            rejected.push({
              transactionId,
              code: 'DUPLICATE_BOX',
              reason: 'This box was already marked for this hand & cycle.',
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
