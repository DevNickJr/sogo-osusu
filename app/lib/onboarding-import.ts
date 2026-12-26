import { z } from 'zod';
import type { CommissionBoxPosition, CommissionMode, PlanFrequency } from './db';
import {
  calculatePlannedCycleCommission,
  resolveCommissionBoxes,
  splitBoxContribution,
} from './ledger';

export const onboardingHandSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  planFrequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).default('DAILY'),
  planAmount: z.number().int().positive('planAmount must be > 0').max(100_000_000),
  totalBoxes: z.number().int().min(1).max(366).optional(),
  commissionMode: z.enum(['BOX', 'FIXED']).default('BOX'),
  commissionBoxPosition: z.enum(['FIRST', 'LAST', 'CUSTOM']).default('LAST'),
  commissionBoxCount: z.number().int().min(0).max(366).default(1),
  commissionBoxNumbers: z.array(z.number().int().min(1).max(366)).optional(),
  fixedCommissionAmount: z.number().int().min(0).default(0),
  currentCycle: z.number().int().min(1).max(1000).default(1),
  /** Number of boxes already marked in the current cycle (marks Boxes 1..N) */
  completedBoxes: z.number().int().min(0).max(366).default(0),
  /** Optional explicit box numbers instead of sequential 1..completedBoxes */
  markedBoxNumbers: z.array(z.number().int().min(1).max(366)).optional(),
  /** Extra balance held from previous completed/unpaid cycles (no fake boxes created) */
  openingBalance: z.number().int().min(0).max(500_000_000).optional(),
  /**
   * Optional total current balance owed to customer (convenience mode).
   * If set and > savings from completedBoxes, the remainder is logged as OPENING_BALANCE.
   */
  currentBalance: z.number().int().min(0).max(500_000_000).optional(),
  cycleStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  active: z.boolean().default(true),
  notes: z.string().max(500).optional(),
});

export const onboardingCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name must be at least 2 chars').max(120),
  phone: z.string().trim().min(7, 'Valid phone number required').max(30),
  address: z.string().trim().max(240).default(''),
  active: z.boolean().default(true),
  notes: z.string().max(500).optional(),
  hands: z.array(onboardingHandSchema).min(1, 'Each customer needs at least 1 hand/plan').max(20),
});

export const onboardingImportPayloadSchema = z.object({
  /** Optional unique batch label used to make re-imports safe/idempotent */
  importTag: z.string().trim().max(80).optional(),
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  customers: z.array(onboardingCustomerSchema).min(1, 'Include at least 1 customer').max(500),
});

export type OnboardingImportPayload = z.infer<typeof onboardingImportPayloadSchema>;

export interface PlannedHandImport {
  customerName: string;
  customerPhone: string;
  label: string;
  planFrequency: PlanFrequency;
  planAmount: number;
  totalBoxes: number;
  commissionMode: CommissionMode;
  commissionBoxPosition: CommissionBoxPosition;
  commissionBoxNumbers: number[];
  plannedCommission: number;
  currentCycle: number;
  markedBoxes: number[];
  boxSavingsTotal: number;
  boxCommissionTotal: number;
  openingBalanceAmount: number;
  totalWithdrawableBalance: number;
  cycleStartDate: string;
  active: boolean;
  notes?: string;
}

export interface PlannedCustomerImport {
  name: string;
  phone: string;
  address: string;
  active: boolean;
  notes?: string;
  hands: PlannedHandImport[];
  totalWithdrawableBalance: number;
  totalCommissionEarned: number;
}

export interface ImportAnalysis {
  customers: PlannedCustomerImport[];
  errors: string[];
  warnings: string[];
  totals: {
    customersCount: number;
    handsCount: number;
    markedBoxesCount: number;
    boxSavingsTotal: number;
    openingBalanceTotal: number;
    totalCustomerMoneyWithCollector: number;
    totalCommissionEarned: number;
  };
}

export function normalizePhoneKey(phone: string): string {
  return phone.replace(/\D/g, '');
}

function defaultBoxesFor(freq: PlanFrequency): number {
  if (freq === 'WEEKLY') return 4;
  if (freq === 'MONTHLY') return 12;
  return 31;
}

export function analyzeOnboardingImport(
  payload: OnboardingImportPayload,
  existingPhones: Set<string>,
  today: string
): ImportAnalysis {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenPhonesInFile = new Set<string>();
  const asOfDate = payload.asOfDate || today;

  const plannedCustomers: PlannedCustomerImport[] = [];
  let handsCount = 0;
  let markedBoxesCount = 0;
  let boxSavingsTotal = 0;
  let openingBalanceTotal = 0;
  let totalCommissionEarned = 0;

  payload.customers.forEach((rawCustomer, cIdx) => {
    const labelPrefix = `Customer #${cIdx + 1} (${rawCustomer.name})`;
    const phoneKey = normalizePhoneKey(rawCustomer.phone);

    if (phoneKey.length < 7) {
      errors.push(`${labelPrefix}: phone number "${rawCustomer.phone}" is invalid.`);
    } else if (seenPhonesInFile.has(phoneKey)) {
      errors.push(`${labelPrefix}: duplicate phone "${rawCustomer.phone}" appears more than once in JSON.`);
    } else {
      seenPhonesInFile.add(phoneKey);
      if (existingPhones.has(phoneKey)) {
        errors.push(
          `${labelPrefix}: phone "${rawCustomer.phone}" already exists in this collector's account.`
        );
      }
    }

    const plannedHands: PlannedHandImport[] = [];
    let custBalance = 0;
    let custCommission = 0;

    rawCustomer.hands.forEach((rawHand, hIdx) => {
      const totalBoxes = rawHand.totalBoxes ?? defaultBoxesFor(rawHand.planFrequency);
      const handLabel =
        rawHand.label?.trim() ||
        (rawCustomer.hands.length === 1
          ? `${rawHand.planFrequency === 'WEEKLY' ? 'Weekly' : rawHand.planFrequency === 'MONTHLY' ? 'Monthly' : 'Daily'} Hand`
          : `Hand #${hIdx + 1}`);
      const hPrefix = `${labelPrefix} / "${handLabel}"`;

      const commissionBoxNumbers = resolveCommissionBoxes(
        totalBoxes,
        rawHand.commissionMode,
        rawHand.commissionBoxPosition,
        rawHand.commissionBoxNumbers ?? [],
        rawHand.commissionBoxCount
      );

      const plannedCommission = calculatePlannedCycleCommission({
        planAmount: rawHand.planAmount,
        totalBoxes,
        commissionMode: rawHand.commissionMode,
        commissionBoxNumbers,
        commissionAmount: rawHand.fixedCommissionAmount,
      });

      if (plannedCommission > rawHand.planAmount * totalBoxes) {
        errors.push(`${hPrefix}: commission (₦${plannedCommission}) exceeds full cycle total.`);
      }

      // Determine marked box numbers
      let markedBoxes: number[] = [];
      if (rawHand.markedBoxNumbers && rawHand.markedBoxNumbers.length > 0) {
        const unique = Array.from(new Set(rawHand.markedBoxNumbers)).sort((a, b) => a - b);
        const invalid = unique.filter((b) => b < 1 || b > totalBoxes);
        if (invalid.length > 0) {
          errors.push(`${hPrefix}: invalid box numbers [${invalid.join(', ')}] (max ${totalBoxes}).`);
        }
        markedBoxes = unique.filter((b) => b >= 1 && b <= totalBoxes);
      } else {
        if (rawHand.completedBoxes > totalBoxes) {
          errors.push(
            `${hPrefix}: completedBoxes (${rawHand.completedBoxes}) exceeds totalBoxes (${totalBoxes}).`
          );
        }
        const safeCount = Math.min(rawHand.completedBoxes, totalBoxes);
        markedBoxes = Array.from({ length: safeCount }, (_, i) => i + 1);
      }

      let handBoxSavings = 0;
      let handBoxComm = 0;
      for (const boxNum of markedBoxes) {
        const split = splitBoxContribution(
          {
            planAmount: rawHand.planAmount,
            totalBoxes,
            commissionMode: rawHand.commissionMode,
            commissionBoxNumbers,
            commissionAmount: plannedCommission,
          },
          boxNum,
          handBoxComm
        );
        handBoxSavings += split.savingsAmount;
        handBoxComm += split.commissionAmount;
      }

      let openingBalanceAmount = rawHand.openingBalance ?? 0;

      if (typeof rawHand.currentBalance === 'number') {
        if (typeof rawHand.openingBalance === 'number') {
          if (handBoxSavings + rawHand.openingBalance !== rawHand.currentBalance) {
            warnings.push(
              `${hPrefix}: currentBalance (₦${rawHand.currentBalance.toLocaleString('en-NG')}) differs from marked boxes (₦${handBoxSavings.toLocaleString('en-NG')}) + openingBalance (₦${rawHand.openingBalance.toLocaleString('en-NG')}). Using explicit openingBalance.`
            );
          }
        } else if (rawHand.currentBalance < handBoxSavings) {
          errors.push(
            `${hPrefix}: currentBalance (₦${rawHand.currentBalance.toLocaleString('en-NG')}) is LESS than the savings from ${markedBoxes.length} marked box(es) (₦${handBoxSavings.toLocaleString('en-NG')}). Adjust completedBoxes or currentBalance.`
          );
        } else {
          openingBalanceAmount = rawHand.currentBalance - handBoxSavings;
          if (openingBalanceAmount > 0 && rawHand.currentCycle === 1 && markedBoxes.length === 0) {
            warnings.push(
              `${hPrefix}: ₦${openingBalanceAmount.toLocaleString('en-NG')} recorded as Opening Balance with 0 marked boxes (collector can continue marking from Box #1).`
            );
          }
        }
      }

      const totalWithdrawable = handBoxSavings + openingBalanceAmount;

      handsCount += 1;
      markedBoxesCount += markedBoxes.length;
      boxSavingsTotal += handBoxSavings;
      openingBalanceTotal += openingBalanceAmount;
      totalCommissionEarned += handBoxComm;
      custBalance += totalWithdrawable;
      custCommission += handBoxComm;

      plannedHands.push({
        customerName: rawCustomer.name,
        customerPhone: rawCustomer.phone,
        label: handLabel,
        planFrequency: rawHand.planFrequency,
        planAmount: rawHand.planAmount,
        totalBoxes,
        commissionMode: rawHand.commissionMode,
        commissionBoxPosition: rawHand.commissionBoxPosition,
        commissionBoxNumbers,
        plannedCommission,
        currentCycle: rawHand.currentCycle,
        markedBoxes,
        boxSavingsTotal: handBoxSavings,
        boxCommissionTotal: handBoxComm,
        openingBalanceAmount,
        totalWithdrawableBalance: totalWithdrawable,
        cycleStartDate: rawHand.cycleStartDate || asOfDate,
        active: rawHand.active,
        notes: rawHand.notes,
      });
    });

    plannedCustomers.push({
      name: rawCustomer.name,
      phone: rawCustomer.phone,
      address: rawCustomer.address,
      active: rawCustomer.active,
      notes: rawCustomer.notes,
      hands: plannedHands,
      totalWithdrawableBalance: custBalance,
      totalCommissionEarned: custCommission,
    });
  });

  return {
    customers: plannedCustomers,
    errors,
    warnings,
    totals: {
      customersCount: plannedCustomers.length,
      handsCount,
      markedBoxesCount,
      boxSavingsTotal,
      openingBalanceTotal,
      totalCustomerMoneyWithCollector: boxSavingsTotal + openingBalanceTotal,
      totalCommissionEarned,
    },
  };
}

export const ONBOARDING_JSON_TEMPLATE: z.input<typeof onboardingImportPayloadSchema> = {
  importTag: 'initial-onboarding-2026',
  asOfDate: '2026-12-26',
  customers: [
    {
      name: 'Mama Ngozi Okeke',
      phone: '08034561290',
      address: 'Balogun Line B, Shop 14',
      active: true,
      hands: [
        {
          label: 'Daily Shop Hand',
          planFrequency: 'DAILY',
          planAmount: 2000,
          totalBoxes: 31,
          commissionMode: 'BOX',
          commissionBoxPosition: 'LAST',
          commissionBoxCount: 1,
          currentCycle: 2,
          completedBoxes: 12,
          openingBalance: 60000,
          active: true,
          notes: '₦60,000 carried over from Cycle 1',
        },
        {
          label: 'Weekly Rent Hand',
          planFrequency: 'WEEKLY',
          planAmount: 10000,
          totalBoxes: 4,
          commissionMode: 'FIXED',
          commissionBoxPosition: 'LAST',
          commissionBoxCount: 1,
          fixedCommissionAmount: 2000,
          currentCycle: 1,
          completedBoxes: 2,
          active: true,
        },
      ],
    },
    {
      name: 'Baba Wale Adeyemi',
      phone: '08027894411',
      address: 'Ketu Mile 12, Stall 8',
      active: true,
      hands: [
        {
          label: 'Daily Hand',
          planFrequency: 'DAILY',
          planAmount: 5000,
          totalBoxes: 31,
          commissionMode: 'BOX',
          commissionBoxPosition: 'FIRST',
          commissionBoxCount: 1,
          currentCycle: 1,
          completedBoxes: 0,
          currentBalance: 45000,
          active: true,
          notes: 'Migrated balance before switching to app',
        },
      ],
    },
  ],
};
