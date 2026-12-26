import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { requireAdmin } from '@/app/lib/admin-auth';
import { connectDB } from '@/app/lib/mongodb';
import { splitBoxContribution } from '@/app/lib/ledger';
import {
  analyzeOnboardingImport,
  normalizePhoneKey,
  onboardingImportPayloadSchema,
} from '@/app/lib/onboarding-import';
import { toLocalDateString } from '@/app/lib/format';
import { User } from '@/models/User';
import { CustomerModel } from '@/models/Customer';
import { SavingsCardModel } from '@/models/SavingsCard';
import { TransactionModel } from '@/models/Transaction';

function deterministicUuid(seed: string): string {
  const hash = createHash('sha256').update(seed).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export async function POST(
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

    const body = (await request.json().catch(() => null)) as {
      dryRun?: boolean;
      data?: unknown;
    } | null;

    if (!body || !body.data) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', message: 'Provide JSON payload in "data".' },
        { status: 400 }
      );
    }

    const parsed = onboardingImportPayloadSchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'JSON schema validation failed.',
          errors: parsed.error.issues.map(
            (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
          ),
        },
        { status: 400 }
      );
    }

    await connectDB();
    const collector = await User.findById(id).lean();
    if (!collector) {
      return NextResponse.json({ error: 'NOT_FOUND', message: 'Collector not found.' }, { status: 404 });
    }

    const ownerId = collector._id;
    const existingCustomers = await CustomerModel.find({ ownerId }).select('phone').lean();
    const existingPhones = new Set(existingCustomers.map((c) => normalizePhoneKey(c.phone)));

    const today = parsed.data.asOfDate || toLocalDateString();
    const analysis = analyzeOnboardingImport(parsed.data, existingPhones, today);

    // Always return preview without mutating DB on dryRun OR if there are blocking errors
    if (body.dryRun || analysis.errors.length > 0) {
      return NextResponse.json(
        {
          dryRun: true,
          valid: analysis.errors.length === 0,
          analysis,
        },
        { status: body.dryRun ? 200 : 400 }
      );
    }

    // Commit idempotently using deterministic IDs anchored to (ownerId, importTag, phone, handLabel)
    const batchTag = parsed.data.importTag || `import-${Date.now()}`;
    const baseMs = Date.now();
    let stepOffset = 0;

    let customersCreated = 0;
    let handsCreated = 0;
    let eventsCreated = 0;

    for (const pCust of analysis.customers) {
      const phoneKey = normalizePhoneKey(pCust.phone);
      const customerId = deterministicUuid(`${ownerId}:customer:${phoneKey}`);
      const custCreatedAt = new Date(baseMs + stepOffset++).toISOString();

      const custRes = await CustomerModel.updateOne(
        { ownerId, id: customerId },
        {
          $setOnInsert: {
            id: customerId,
            ownerId,
            name: pCust.name,
            phone: pCust.phone,
            address: pCust.address,
            active: pCust.active,
            notes: pCust.notes,
            clientCreatedAt: custCreatedAt,
            clientUpdatedAt: custCreatedAt,
          },
        },
        { upsert: true }
      );
      if (custRes.upsertedCount > 0) customersCreated += 1;

      const enrollTxId = deterministicUuid(`${ownerId}:${batchTag}:enroll:${customerId}`);
      const enrollRes = await TransactionModel.updateOne(
        { transactionId: enrollTxId },
        {
          $setOnInsert: {
            transactionId: enrollTxId,
            ownerId,
            customerId,
            type: 'CREATE_CUSTOMER',
            cycle: 1,
            amount: 0,
            savingsAmount: 0,
            commissionAmount: 0,
            note: `Onboarded by admin (${auth.admin.email})`,
            localDate: today,
            timestamp: custCreatedAt,
            deviceId: 'admin-onboarding',
          },
        },
        { upsert: true }
      );
      if (enrollRes.upsertedCount > 0) eventsCreated += 1;

      for (let hIdx = 0; hIdx < pCust.hands.length; hIdx += 1) {
        const pHand = pCust.hands[hIdx];
        const cardId = deterministicUuid(
          `${ownerId}:${batchTag}:card:${customerId}:${hIdx}:${pHand.label.toLowerCase()}`
        );
        const cardCreatedAt = new Date(baseMs + stepOffset++).toISOString();

        const cardRes = await SavingsCardModel.updateOne(
          { ownerId, id: cardId },
          {
            $setOnInsert: {
              id: cardId,
              ownerId,
              customerId,
              label: pHand.label,
              planFrequency: pHand.planFrequency,
              planAmount: pHand.planAmount,
              totalBoxes: pHand.totalBoxes,
              commissionMode: pHand.commissionMode,
              commissionBoxPosition: pHand.commissionBoxPosition,
              commissionBoxNumbers: pHand.commissionBoxNumbers,
              commissionAmount: pHand.plannedCommission,
              currentCycle: pHand.currentCycle,
              cycleStartDate: pHand.cycleStartDate,
              active: pHand.active,
              notes: pHand.notes,
              clientCreatedAt: cardCreatedAt,
              clientUpdatedAt: cardCreatedAt,
            },
          },
          { upsert: true }
        );
        if (cardRes.upsertedCount > 0) handsCreated += 1;

        const createCardTxId = deterministicUuid(`${ownerId}:${batchTag}:createcard:${cardId}`);
        const createCardRes = await TransactionModel.updateOne(
          { transactionId: createCardTxId },
          {
            $setOnInsert: {
              transactionId: createCardTxId,
              ownerId,
              customerId,
              cardId,
              type: 'CREATE_CARD',
              cycle: 1,
              amount: 0,
              savingsAmount: 0,
              commissionAmount: 0,
              note: `Imported hand "${pHand.label}" (Cycle #${pHand.currentCycle})`,
              localDate: today,
              timestamp: cardCreatedAt,
              deviceId: 'admin-onboarding',
            },
          },
          { upsert: true }
        );
        if (createCardRes.upsertedCount > 0) eventsCreated += 1;

        // If starting on cycle > 1, log START_NEW_CYCLE so client derives authoritative cycle number
        if (pHand.currentCycle > 1) {
          const cycleTxId = deterministicUuid(
            `${ownerId}:${batchTag}:cycle:${cardId}:${pHand.currentCycle}`
          );
          const cycleTs = new Date(baseMs + stepOffset++).toISOString();
          const cycleRes = await TransactionModel.updateOne(
            { transactionId: cycleTxId },
            {
              $setOnInsert: {
                transactionId: cycleTxId,
                ownerId,
                customerId,
                cardId,
                type: 'START_NEW_CYCLE',
                cycle: pHand.currentCycle,
                amount: 0,
                savingsAmount: 0,
                commissionAmount: 0,
                note: `Onboarded at Cycle #${pHand.currentCycle}`,
                localDate: pHand.cycleStartDate,
                timestamp: cycleTs,
                deviceId: 'admin-onboarding',
              },
            },
            { upsert: true }
          );
          if (cycleRes.upsertedCount > 0) eventsCreated += 1;
        }

        // Opening / carried-over balance from previous cycles (does NOT create fake boxes or pollute today's cash bag)
        if (pHand.openingBalanceAmount > 0) {
          const openTxId = deterministicUuid(`${ownerId}:${batchTag}:opening:${cardId}`);
          const openTs = new Date(baseMs + stepOffset++).toISOString();
          const openRes = await TransactionModel.updateOne(
            { transactionId: openTxId },
            {
              $setOnInsert: {
                transactionId: openTxId,
                ownerId,
                customerId,
                cardId,
                type: 'OPENING_BALANCE',
                cycle: pHand.currentCycle,
                amount: pHand.openingBalanceAmount,
                savingsAmount: pHand.openingBalanceAmount,
                commissionAmount: 0,
                note: `Opening balance brought forward on onboarding`,
                localDate: pHand.cycleStartDate,
                timestamp: openTs,
                deviceId: 'admin-onboarding',
              },
            },
            { upsert: true }
          );
          if (openRes.upsertedCount > 0) eventsCreated += 1;
        }

        // Already-marked boxes in the current cycle with exact savings/commission split
        let runningComm = 0;
        for (const boxNum of pHand.markedBoxes) {
          const split = splitBoxContribution(
            {
              planAmount: pHand.planAmount,
              totalBoxes: pHand.totalBoxes,
              commissionMode: pHand.commissionMode,
              commissionBoxNumbers: pHand.commissionBoxNumbers,
              commissionAmount: pHand.plannedCommission,
            },
            boxNum,
            runningComm
          );
          runningComm += split.commissionAmount;

          const boxTxId = deterministicUuid(
            `${ownerId}:${batchTag}:box:${cardId}:${pHand.currentCycle}:${boxNum}`
          );
          const boxTs = new Date(baseMs + stepOffset++).toISOString();

          const boxRes = await TransactionModel.updateOne(
            { transactionId: boxTxId },
            {
              $setOnInsert: {
                transactionId: boxTxId,
                ownerId,
                customerId,
                cardId,
                type: 'MARK_BOX',
                cycle: pHand.currentCycle,
                amount: pHand.planAmount,
                boxNumber: boxNum,
                isCommissionBox: split.isCommissionBox,
                savingsAmount: split.savingsAmount,
                commissionAmount: split.commissionAmount,
                paymentMethod: 'CASH',
                note: 'Imported box (onboarding)',
                // Use cycleStartDate so historical imported boxes don't distort today's cash bag unless set to today
                localDate: pHand.cycleStartDate,
                timestamp: boxTs,
                deviceId: 'admin-onboarding',
              },
            },
            { upsert: true }
          );
          if (boxRes.upsertedCount > 0) eventsCreated += 1;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      dryRun: false,
      imported: {
        customersCreated,
        handsCreated,
        eventsCreated,
        totalCustomerMoneyWithCollector: analysis.totals.totalCustomerMoneyWithCollector,
        totalCommissionEarned: analysis.totals.totalCommissionEarned,
      },
      analysis,
    });
  } catch (err) {
    console.error('[api/admin/collectors/[id]/import]', err);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: err instanceof Error ? err.message : 'Import failed.' },
      { status: 500 }
    );
  }
}
