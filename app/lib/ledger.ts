import type {
  CommissionBoxPosition,
  CommissionMode,
  Customer,
  LocalTransaction,
  PlanFrequency,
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

/**
 * Resolves the explicit 1-indexed box numbers designated as collector commission.
 */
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
  // LAST
  return Array.from({ length: safeCount }, (_, i) => safeTotal - safeCount + 1 + i);
}

/**
 * Calculates total planned collector commission for a full cycle in NGN.
 */
export function calculatePlannedCycleCommission(customer: {
  planAmount: number;
  totalBoxes: number;
  commissionMode: CommissionMode;
  commissionBoxNumbers: number[];
  commissionAmount: number;
}): number {
  if (customer.commissionMode === 'FIXED') {
    return Math.max(0, Math.min(customer.commissionAmount, customer.planAmount * customer.totalBoxes));
  }
  return Math.max(0, customer.commissionBoxNumbers.length * customer.planAmount);
}

/**
 * Splits a single box contribution into exact customer savings vs. collector commission.
 * Guarantees: savingsAmount + commissionAmount === amount.
 */
export function splitBoxContribution(
  customer: Pick<
    Customer,
    'planAmount' | 'commissionMode' | 'commissionBoxNumbers' | 'commissionAmount' | 'totalBoxes'
  >,
  boxNumber: number,
  commissionCollectedSoFarInCycle: number
): { isCommissionBox: boolean; savingsAmount: number; commissionAmount: number } {
  const amount = Math.round(customer.planAmount);

  if (customer.commissionMode === 'BOX') {
    const isComm = customer.commissionBoxNumbers.includes(boxNumber);
    return {
      isCommissionBox: isComm,
      savingsAmount: isComm ? 0 : amount,
      commissionAmount: isComm ? amount : 0,
    };
  }

  // FIXED fee mode: allocate commission progressively from the first deposits until the fixed cycle fee is met
  const planned = calculatePlannedCycleCommission(customer);
  const remainingFee = Math.max(0, planned - commissionCollectedSoFarInCycle);
  const commissionPortion = Math.min(amount, remainingFee);
  return {
    isCommissionBox: commissionPortion > 0 && commissionPortion === amount,
    savingsAmount: amount - commissionPortion,
    commissionAmount: commissionPortion,
  };
}

export interface CustomerCycleSummary {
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
  withdrawableBalance: number; // TOTAL withdrawable savings across ALL cycles minus ALL payouts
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
 * Pure, deterministic derivation of a customer's savings card state from append-only transactions.
 * Withdrawable balance accumulates across all unpaid cycles (a completed cycle does NOT force payout).
 */
export function computeCustomerCycleSummary(
  customer: Customer,
  customerTransactions: LocalTransaction[],
  today: string = toLocalDateString()
): CustomerCycleSummary {
  const sorted = [...customerTransactions].sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // Derive authoritative cycle number from START_NEW_CYCLE and PAYOUT(startsNewCycle) events
  let derivedCycle = 1;
  let lifetimeCollected = 0;
  let lifetimeSavings = 0;
  let lifetimeCommission = 0;
  let lifetimePaidOut = 0;
  let unsyncedCount = 0;

  // Deduplicate MARK_BOX by (cycle, boxNumber) so retries can never double-count locally
  const globalSeenBoxes = new Set<string>();

  for (const tx of sorted) {
    if (!tx.synced) unsyncedCount += 1;
    if (tx.type === 'START_NEW_CYCLE') {
      if (tx.cycle > derivedCycle) {
        derivedCycle = tx.cycle;
      }
    } else if (tx.type === 'MARK_BOX') {
      const boxKey = `${tx.cycle}:${tx.boxNumber ?? tx.id}`;
      if (!globalSeenBoxes.has(boxKey)) {
        globalSeenBoxes.add(boxKey);
        lifetimeCollected += tx.amount;
        lifetimeSavings += tx.savingsAmount;
        lifetimeCommission += tx.commissionAmount;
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
  let lastPaidDate: string | undefined = customer.lastPaidDate;

  for (const tx of sorted) {
    if (tx.type === 'MARK_BOX' && tx.localDate === today) {
      isPaidToday = true;
    }
    if (tx.type === 'MARK_BOX' && (!lastPaidDate || tx.localDate > lastPaidDate)) {
      lastPaidDate = tx.localDate;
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
    } else if (tx.type === 'PAYOUT') {
      totalPaidOut += tx.amount;
    }
  }

  const markedBoxNumbers = Array.from(markedBoxesMap.keys()).sort((a, b) => a - b);

  let nextBoxNumber: number | null = null;
  for (let i = 1; i <= customer.totalBoxes; i += 1) {
    if (!markedBoxesMap.has(i)) {
      nextBoxNumber = i;
      break;
    }
  }

  const expectedCyclePool = customer.totalBoxes * customer.planAmount;
  const expectedCommission = calculatePlannedCycleCommission(customer);
  const expectedCustomerTotal = Math.max(0, expectedCyclePool - expectedCommission);

  // Accumulated withdrawable balance across ALL cycles (supports rolling over multiple unpaid months!)
  const withdrawableBalance = Math.max(0, lifetimeSavings - lifetimePaidOut);
  const carriedOverBalance = Math.max(0, withdrawableBalance - totalSavingsCollected);

  return {
    customerId: customer.id,
    currentCycle: derivedCycle,
    cycleTransactions,
    allTransactions: sorted,
    markedBoxNumbers,
    markedBoxesMap,
    nextBoxNumber,
    totalBoxes: customer.totalBoxes,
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
    isCycleComplete: markedBoxNumbers.length >= customer.totalBoxes,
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
  byFrequency: Record<PlanFrequency, { count: number; total: number; savings: number; commission: number }>;
  entries: LocalTransaction[];
}

export function computeDailyReconciliation(
  transactions: LocalTransaction[],
  customersById: Map<string, Customer>,
  targetDate: string = toLocalDateString()
): DailyReconciliationSummary {
  const dayTxs = transactions
    .filter((tx) => tx.localDate === targetDate && (tx.type === 'MARK_BOX' || tx.type === 'PAYOUT'))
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

      const freq = customersById.get(tx.customerId)?.planFrequency ?? 'DAILY';
      byFrequency[freq].count += 1;
      byFrequency[freq].total += tx.amount;
      byFrequency[freq].savings += tx.savingsAmount;
      byFrequency[freq].commission += tx.commissionAmount;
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
