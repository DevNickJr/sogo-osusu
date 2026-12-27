import type {
  CommissionBoxPosition,
  CommissionMode,
  LocalTransaction,
  PlanFrequency,
  SavingsCard,
} from './db';
import { toLocalDateString } from './format';

export const PLAN_DEFAULTS: Record<
  PlanFrequency,
  { label: string; shortLabel: string; defaultBoxes: number; boxUnit: string; helper: string }
> = {
  DAILY: {
    label: 'Daily',
    shortLabel: 'Daily',
    defaultBoxes: 31,
    boxUnit: 'Day',
    helper: 'Usually 31 boxes (1 month)',
  },
  WEEKLY: {
    label: 'Weekly',
    shortLabel: 'Weekly',
    defaultBoxes: 4,
    boxUnit: 'Wk',
    helper: '4 or 5 boxes depending on pay date',
  },
  MONTHLY: {
    label: 'Monthly',
    shortLabel: 'Monthly',
    defaultBoxes: 12,
    boxUnit: 'Mo',
    helper: 'Usually 12 boxes (1 year)',
  },
};

export function resolveCommissionBoxes(
  totalBoxes: number,
  commissionMode: CommissionMode,
  position: CommissionBoxPosition,
  customBoxNumbers: number[],
  boxCount = 1
): number[] {
  if (commissionMode === 'FIXED') return [];
  const safeTotal = Math.max(1, Math.floor(totalBoxes));
  const safeCount = Math.max(0, Math.min(safeTotal, Math.floor(boxCount)));

  if (position === 'CUSTOM') {
    const unique = Array.from(
      new Set(
        customBoxNumbers
          .map((n) => Math.floor(n))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= safeTotal)
      )
    );
    return unique.sort((a, b) => a - b);
  }

  if (safeCount === 0) return [];
  if (position === 'FIRST') {
    return Array.from({ length: safeCount }, (_, i) => i + 1);
  }
  return Array.from({ length: safeCount }, (_, i) => safeTotal - safeCount + 1 + i);
}

export function calculatePlannedCycleCommission(card: {
  planAmount: number;
  totalBoxes: number;
  commissionMode: CommissionMode;
  commissionBoxNumbers: number[];
  commissionAmount: number;
}): number {
  if (card.commissionMode === 'FIXED') {
    return Math.max(0, Math.min(card.commissionAmount, card.planAmount * card.totalBoxes));
  }
  return Math.max(0, card.commissionBoxNumbers.length * card.planAmount);
}

export function splitBoxContribution(
  card: Pick<
    SavingsCard,
    'planAmount' | 'commissionMode' | 'commissionBoxNumbers' | 'commissionAmount' | 'totalBoxes'
  >,
  boxNumber: number,
  commissionCollectedSoFarInCycle: number
): { isCommissionBox: boolean; savingsAmount: number; commissionAmount: number } {
  const amount = Math.round(card.planAmount);

  if (card.commissionMode === 'BOX') {
    const isComm = card.commissionBoxNumbers.includes(boxNumber);
    return {
      isCommissionBox: isComm,
      savingsAmount: isComm ? 0 : amount,
      commissionAmount: isComm ? amount : 0,
    };
  }

  const planned = calculatePlannedCycleCommission(card);
  const remainingFee = Math.max(0, planned - commissionCollectedSoFarInCycle);
  const commissionPortion = Math.min(amount, remainingFee);
  return {
    isCommissionBox: commissionPortion > 0 && commissionPortion === amount,
    savingsAmount: amount - commissionPortion,
    commissionAmount: commissionPortion,
  };
}

export interface CardCycleSummary {
  cardId: string;
  customerId: string;
  currentCycle: number;
  cycleTransactions: LocalTransaction[];
  allTransactions: LocalTransaction[];
  markedBoxNumbers: number[];
  markedBoxesMap: Map<number, LocalTransaction>;
  nextBoxNumber: number | null;
  totalBoxes: number;
  completedBoxesCount: number;
  totalCollected: number;
  totalSavingsCollected: number; // Current cycle savings only
  totalCommissionCollected: number; // Current cycle commission only
  totalPaidOut: number; // Current cycle payouts only
  carriedOverBalance: number; // Net savings carried forward from previous unpaid cycles
  withdrawableBalance: number; // TOTAL withdrawable savings across ALL cycles for THIS hand
  expectedCyclePool: number;
  expectedCommission: number;
  expectedCustomerTotal: number;
  isCycleComplete: boolean;
  isPaidToday: boolean;
  lastPaidDate?: string;
  unsyncedCount: number;
  completedCyclesCount: number;
  lifetimeCollected: number;
  lifetimeSavings: number;
  lifetimeCommission: number;
  lifetimePaidOut: number;
}

/**
 * Pure, deterministic derivation of a single SavingsCard ("hand") state from its append-only events.
 * Withdrawable balance accumulates across all unpaid cycles (a completed cycle does NOT force payout).
 */
export function computeCardCycleSummary(
  card: SavingsCard,
  cardTransactions: LocalTransaction[],
  today: string = toLocalDateString()
): CardCycleSummary {
  const sorted = [...cardTransactions].sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  let derivedCycle = 1;
  let lifetimeCollected = 0;
  let lifetimeSavings = 0;
  let lifetimeCommission = 0;
  let lifetimePaidOut = 0;
  let unsyncedCount = 0;

  const globalActiveBoxes = new Map<string, LocalTransaction>();

  for (const tx of sorted) {
    if (!tx.synced) unsyncedCount += 1;
    if (tx.type === 'START_NEW_CYCLE') {
      if (tx.cycle > derivedCycle) {
        derivedCycle = tx.cycle;
      }
    } else if (tx.type === 'OPENING_BALANCE') {
      // Migrated balance held by the collector before joining the app (no fake boxes created)
      lifetimeSavings += tx.savingsAmount;
      lifetimeCollected += tx.savingsAmount;
    } else if (tx.type === 'MARK_BOX') {
      const boxKey = `${tx.cycle}:${tx.boxNumber ?? tx.id}`;
      if (!globalActiveBoxes.has(boxKey)) {
        globalActiveBoxes.set(boxKey, tx);
        lifetimeCollected += tx.amount;
        lifetimeSavings += tx.savingsAmount;
        lifetimeCommission += tx.commissionAmount;
      }
    } else if (tx.type === 'UNMARK_BOX') {
      const boxKey = `${tx.cycle}:${tx.boxNumber ?? tx.reversedTransactionId ?? ''}`;
      const prev = globalActiveBoxes.get(boxKey);
      if (prev) {
        globalActiveBoxes.delete(boxKey);
        lifetimeCollected = Math.max(0, lifetimeCollected - prev.amount);
        lifetimeSavings = Math.max(0, lifetimeSavings - prev.savingsAmount);
        lifetimeCommission = Math.max(0, lifetimeCommission - prev.commissionAmount);
      }
    } else if (tx.type === 'PAYOUT') {
      lifetimePaidOut += tx.amount;
      if (tx.startsNewCycle && tx.cycle >= derivedCycle) {
        derivedCycle = tx.cycle + 1;
      }
    }
  }

  const cycleTransactions = sorted.filter((tx) => tx.cycle === derivedCycle);
  const markedBoxesMap = new Map<number, LocalTransaction>();

  let totalCollected = 0;
  let totalSavingsCollected = 0;
  let totalCommissionCollected = 0;
  let totalPaidOut = 0;
  let isPaidToday = false;
  let lastPaidDate: string | undefined;

  // Derive paid-today & lastPaidDate strictly from currently active (non-reversed) MARK_BOX events
  for (const activeTx of globalActiveBoxes.values()) {
    if (activeTx.localDate === today) {
      isPaidToday = true;
    }
    if (!lastPaidDate || activeTx.localDate > lastPaidDate) {
      lastPaidDate = activeTx.localDate;
    }
  }

  for (const tx of cycleTransactions) {
    if (tx.type === 'MARK_BOX' && typeof tx.boxNumber === 'number') {
      if (!markedBoxesMap.has(tx.boxNumber)) {
        markedBoxesMap.set(tx.boxNumber, tx);
        totalCollected += tx.amount;
        totalSavingsCollected += tx.savingsAmount;
        totalCommissionCollected += tx.commissionAmount;
      }
    } else if (tx.type === 'UNMARK_BOX' && typeof tx.boxNumber === 'number') {
      const prev = markedBoxesMap.get(tx.boxNumber);
      if (prev) {
        markedBoxesMap.delete(tx.boxNumber);
        totalCollected = Math.max(0, totalCollected - prev.amount);
        totalSavingsCollected = Math.max(0, totalSavingsCollected - prev.savingsAmount);
        totalCommissionCollected = Math.max(0, totalCommissionCollected - prev.commissionAmount);
      }
    } else if (tx.type === 'PAYOUT') {
      totalPaidOut += tx.amount;
    }
  }

  const markedBoxNumbers = Array.from(markedBoxesMap.keys()).sort((a, b) => a - b);

  let nextBoxNumber: number | null = null;
  for (let i = 1; i <= card.totalBoxes; i += 1) {
    if (!markedBoxesMap.has(i)) {
      nextBoxNumber = i;
      break;
    }
  }

  const expectedCyclePool = card.totalBoxes * card.planAmount;
  const expectedCommission = calculatePlannedCycleCommission(card);
  const expectedCustomerTotal = Math.max(0, expectedCyclePool - expectedCommission);

  const withdrawableBalance = Math.max(0, lifetimeSavings - lifetimePaidOut);
  const carriedOverBalance = Math.max(0, withdrawableBalance - totalSavingsCollected);

  return {
    cardId: card.id,
    customerId: card.customerId,
    currentCycle: derivedCycle,
    cycleTransactions,
    allTransactions: sorted,
    markedBoxNumbers,
    markedBoxesMap,
    nextBoxNumber,
    totalBoxes: card.totalBoxes,
    completedBoxesCount: markedBoxNumbers.length,
    totalCollected,
    totalSavingsCollected,
    totalCommissionCollected,
    totalPaidOut,
    carriedOverBalance,
    withdrawableBalance,
    expectedCyclePool,
    expectedCommission,
    expectedCustomerTotal,
    isCycleComplete: markedBoxNumbers.length >= card.totalBoxes,
    isPaidToday,
    lastPaidDate,
    unsyncedCount,
    completedCyclesCount: Math.max(0, derivedCycle - 1),
    lifetimeCollected,
    lifetimeSavings,
    lifetimeCommission,
    lifetimePaidOut,
  };
}

export interface DailyReconciliationSummary {
  date: string;
  totalCashCollected: number;
  transferCollected: number;
  customerSavingsCollected: number;
  collectorCommissionCollected: number;
  cashPaidOut: number;
  transferPaidOut: number;
  expectedCashInBag: number;
  boxesMarkedCount: number;
  uniqueCustomersPaid: number;
  payoutsCount: number;
  byFrequency: Record<
    PlanFrequency,
    { count: number; total: number; savings: number; commission: number }
  >;
  entries: LocalTransaction[];
}

export function computeDailyReconciliation(
  transactions: LocalTransaction[],
  cardsById: Map<string, SavingsCard>,
  targetDate: string = toLocalDateString()
): DailyReconciliationSummary {
  const dayTxs = transactions
    .filter(
      (tx) =>
        tx.localDate === targetDate &&
        (tx.type === 'MARK_BOX' || tx.type === 'UNMARK_BOX' || tx.type === 'PAYOUT')
    )
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  let totalCashCollected = 0;
  let transferCollected = 0;
  let customerSavingsCollected = 0;
  let collectorCommissionCollected = 0;
  let cashPaidOut = 0;
  let transferPaidOut = 0;
  let boxesMarkedCount = 0;
  let payoutsCount = 0;
  const paidCustomers = new Set<string>();

  const byFrequency: DailyReconciliationSummary['byFrequency'] = {
    DAILY: { count: 0, total: 0, savings: 0, commission: 0 },
    WEEKLY: { count: 0, total: 0, savings: 0, commission: 0 },
    MONTHLY: { count: 0, total: 0, savings: 0, commission: 0 },
  };

  for (const tx of dayTxs) {
    if (tx.type === 'MARK_BOX') {
      if (tx.paymentMethod === 'TRANSFER') {
        transferCollected += tx.amount;
      } else {
        totalCashCollected += tx.amount;
      }
      customerSavingsCollected += tx.savingsAmount;
      collectorCommissionCollected += tx.commissionAmount;
      boxesMarkedCount += 1;
      paidCustomers.add(tx.customerId);

      const cardId = tx.cardId ?? tx.customerId;
      const freq = cardsById.get(cardId)?.planFrequency ?? 'DAILY';
      byFrequency[freq].count += 1;
      byFrequency[freq].total += tx.amount;
      byFrequency[freq].savings += tx.savingsAmount;
      byFrequency[freq].commission += tx.commissionAmount;
    } else if (tx.type === 'UNMARK_BOX') {
      if (tx.paymentMethod === 'TRANSFER') {
        transferCollected -= tx.amount;
      } else {
        totalCashCollected -= tx.amount;
      }
      customerSavingsCollected -= tx.savingsAmount;
      collectorCommissionCollected -= tx.commissionAmount;
      boxesMarkedCount = Math.max(0, boxesMarkedCount - 1);

      const cardId = tx.cardId ?? tx.customerId;
      const freq = cardsById.get(cardId)?.planFrequency ?? 'DAILY';
      byFrequency[freq].count = Math.max(0, byFrequency[freq].count - 1);
      byFrequency[freq].total -= tx.amount;
      byFrequency[freq].savings -= tx.savingsAmount;
      byFrequency[freq].commission -= tx.commissionAmount;
    } else if (tx.type === 'PAYOUT') {
      payoutsCount += 1;
      if (tx.paymentMethod === 'TRANSFER') {
        transferPaidOut += tx.amount;
      } else {
        cashPaidOut += tx.amount;
      }
    }
  }

  return {
    date: targetDate,
    totalCashCollected,
    transferCollected,
    customerSavingsCollected,
    collectorCommissionCollected,
    cashPaidOut,
    transferPaidOut,
    expectedCashInBag: totalCashCollected - cashPaidOut,
    boxesMarkedCount,
    uniqueCustomersPaid: paidCustomers.size,
    payoutsCount,
    byFrequency,
    entries: dayTxs,
  };
}
