import Dexie, { type EntityTable } from 'dexie';

export type PlanFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type CommissionMode = 'BOX' | 'FIXED';
export type CommissionBoxPosition = 'FIRST' | 'LAST' | 'CUSTOM';
export type LedgerEventType =
  | 'CREATE_CUSTOMER'
  | 'UPDATE_CUSTOMER'
  | 'CREATE_CARD'
  | 'UPDATE_CARD'
  | 'OPENING_BALANCE'
  | 'START_NEW_CYCLE'
  | 'MARK_BOX'
  | 'UNMARK_BOX'
  | 'PAYOUT';
export type PayoutType = 'FULL_CYCLE' | 'PARTIAL';
export type PaymentMethod = 'CASH' | 'TRANSFER';
export type SyncStatus = 'PENDING' | 'SYNCING' | 'FAILED';

export interface CustomerFieldChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

/**
 * Person entity: a single customer can hold multiple independent SavingsCards ("hands").
 */
export interface Customer {
  id: string; // Client-generated UUID
  ownerId: string; // Collector User ID (or 'local' in local-only mode)
  name: string;
  phone: string;
  address: string; // Shop number, market line, or address note
  active: boolean;
  lastPaidDate?: string; // Convenience hint across all hands (YYYY-MM-DD)
  notes?: string;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  synced: boolean;
}

/**
 * Independent Osusu/Ajo "hand" (plan/card) belonging to a Customer.
 */
export interface SavingsCard {
  id: string; // Client-generated UUID (legacy migrated hand reuses customer.id)
  ownerId: string;
  customerId: string; // Foreign key to Customer.id
  label: string; // e.g., "Daily Hand", "School Fees", "Weekly ₦10k"
  planFrequency: PlanFrequency;
  planAmount: number; // Contribution per box in NGN, e.g., 2000
  totalBoxes: number; // e.g., 31 for Daily, 4 or 5 for Weekly, 12 for Monthly
  commissionMode: CommissionMode;
  commissionBoxPosition: CommissionBoxPosition;
  commissionBoxNumbers: number[]; // Explicit 1-indexed box numbers reserved as collector commission
  commissionAmount: number; // Total planned collector commission per cycle in NGN
  currentCycle: number; // Cached hint; authoritative value is derived from ledger events
  cycleStartDate: string; // YYYY-MM-DD local date
  active: boolean;
  lastPaidDate?: string; // YYYY-MM-DD local date
  notes?: string;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  synced: boolean;
}

export interface LocalTransaction {
  id: string; // Client-generated UUID, unique idempotency key
  ownerId: string;
  customerId: string; // Person ID
  cardId?: string; // Hand / SavingsCard ID (optional only for legacy customer-level events)
  type: LedgerEventType;
  cycle: number; // 1-indexed savings cycle number for that card
  amount: number; // Physical amount moved in NGN (0 for metadata/rollover events)
  boxNumber?: number; // 1..totalBoxes for MARK_BOX
  isCommissionBox?: boolean; // Snapshot at collection time for MARK_BOX
  savingsAmount: number; // Portion credited to customer withdrawable balance
  commissionAmount: number; // Portion earned as collector commission
  payoutType?: PayoutType; // For PAYOUT events
  startsNewCycle?: boolean; // True when payout resets card for next cycle
  paymentMethod?: PaymentMethod; // CASH impacts physical cash bag reconciliation
  reversedTransactionId?: string; // Original MARK_BOX id when type === 'UNMARK_BOX'
  changes?: CustomerFieldChange[]; // Field-by-field audit diff for UPDATE_CUSTOMER / UPDATE_CARD
  note?: string;
  localDate: string; // YYYY-MM-DD in collector's local timezone
  timestamp: string; // ISO timestamp
  synced: boolean;
}

export type SyncQueuePayload =
  | {
      type: 'CREATE_CUSTOMER';
      customer: Customer;
      card?: SavingsCard;
      transaction: LocalTransaction;
    }
  | { type: 'UPDATE_CUSTOMER'; customer: Customer; transaction: LocalTransaction }
  | { type: 'CREATE_CARD'; card: SavingsCard; transaction: LocalTransaction }
  | { type: 'UPDATE_CARD'; card: SavingsCard; transaction: LocalTransaction }
  | { type: 'START_NEW_CYCLE'; transaction: LocalTransaction }
  | { type: 'MARK_BOX'; transaction: LocalTransaction }
  | { type: 'UNMARK_BOX'; transaction: LocalTransaction }
  | { type: 'PAYOUT'; transaction: LocalTransaction };

export interface SyncQueueItem {
  id?: number; // Auto-incremented local queue key
  transactionId: string; // Client-generated UUID idempotency key (unique)
  ownerId: string;
  action: LedgerEventType;
  payload: SyncQueuePayload;
  status: SyncStatus;
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppMeta {
  key: string;
  value: string;
}

class AjoCollectorDB extends Dexie {
  customers!: EntityTable<Customer, 'id'>;
  cards!: EntityTable<SavingsCard, 'id'>;
  transactions!: EntityTable<LocalTransaction, 'id'>;
  syncQueue!: EntityTable<SyncQueueItem, 'id'>;
  meta!: EntityTable<AppMeta, 'key'>;

  constructor() {
    super('AjoCollectorDB');

    // Keep version 1 definition for clean upgrades from earliest installs
    this.version(1).stores({
      customers: 'id, name, phone',
      transactions: 'id, customerId, timestamp, synced',
      syncQueue: '++id, transactionId, status',
    });

    // Version 2: full Osusu domain (1 customer = 1 plan)
    this.version(2)
      .stores({
        customers:
          'id, ownerId, name, phone, planFrequency, active, lastPaidDate, synced, updatedAt',
        transactions:
          'id, ownerId, customerId, [customerId+cycle], type, localDate, timestamp, synced',
        syncQueue: '++id, &transactionId, ownerId, action, status, createdAt',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        const today = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;

        await tx
          .table('customers')
          .toCollection()
          .modify((c: Record<string, unknown>) => {
            c.ownerId ??= 'local';
            c.address ??= '';
            c.planFrequency ??= 'DAILY';
            c.totalBoxes ??= 31;
            c.commissionMode ??= 'BOX';
            c.commissionBoxPosition ??= 'LAST';
            c.commissionBoxNumbers ??= [Number(c.totalBoxes ?? 31)];
            c.commissionAmount ??= Number(c.planAmount ?? 0);
            c.currentCycle ??= 1;
            c.cycleStartDate ??= today;
            c.active ??= true;
            c.createdAt ??= now;
            c.updatedAt ??= now;
            c.synced ??= false;
          });

        await tx
          .table('transactions')
          .toCollection()
          .modify((t: Record<string, unknown>) => {
            t.ownerId ??= 'local';
            t.type ??= 'MARK_BOX';
            t.cycle ??= 1;
            t.savingsAmount ??= Number(t.amount ?? 0);
            t.commissionAmount ??= 0;
            t.isCommissionBox ??= false;
            t.paymentMethod ??= 'CASH';
            t.localDate ??=
              typeof t.timestamp === 'string' && t.timestamp.length >= 10
                ? t.timestamp.slice(0, 10)
                : today;
          });

        await tx
          .table('syncQueue')
          .toCollection()
          .modify((q: Record<string, unknown>) => {
            q.ownerId ??= 'local';
            q.attempts ??= 0;
            q.updatedAt ??= now;
          });
      });

    // Version 3: split Customer (person) from SavingsCard (independent "hand"/plan)
    this.version(3)
      .stores({
        customers: 'id, ownerId, name, phone, active, lastPaidDate, synced, updatedAt',
        cards:
          'id, ownerId, customerId, planFrequency, active, lastPaidDate, synced, updatedAt',
        transactions:
          'id, ownerId, customerId, cardId, [cardId+cycle], type, localDate, timestamp, synced',
        syncQueue: '++id, &transactionId, ownerId, action, status, createdAt',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        const today = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;

        const oldCustomers = (await tx.table('customers').toArray()) as Array<
          Record<string, unknown>
        >;
        const cardsTable = tx.table('cards');

        for (const c of oldCustomers) {
          const customerId = String(c.id);
          const freq = (c.planFrequency as PlanFrequency) || 'DAILY';
          const freqLabel =
            freq === 'WEEKLY' ? 'Weekly' : freq === 'MONTHLY' ? 'Monthly' : 'Daily';
          const totalBoxes = Number(c.totalBoxes ?? 31);
          const card: SavingsCard = {
            id: customerId, // Reuse customer ID so every existing transaction maps 1:1
            ownerId: String(c.ownerId ?? 'local'),
            customerId,
            label: `${freqLabel} Hand`,
            planFrequency: freq,
            planAmount: Number(c.planAmount ?? 1000),
            totalBoxes,
            commissionMode: (c.commissionMode as CommissionMode) || 'BOX',
            commissionBoxPosition: (c.commissionBoxPosition as CommissionBoxPosition) || 'LAST',
            commissionBoxNumbers: Array.isArray(c.commissionBoxNumbers)
              ? (c.commissionBoxNumbers as number[])
              : [totalBoxes],
            commissionAmount: Number(c.commissionAmount ?? 0),
            currentCycle: Number(c.currentCycle ?? 1),
            cycleStartDate: String(c.cycleStartDate ?? today),
            active: c.active !== false,
            lastPaidDate: typeof c.lastPaidDate === 'string' ? c.lastPaidDate : undefined,
            notes: undefined,
            createdAt: String(c.createdAt ?? now),
            updatedAt: String(c.updatedAt ?? now),
            synced: Boolean(c.synced),
          };
          const exists = await cardsTable.get(customerId);
          if (!exists) {
            await cardsTable.add(card);
          }
        }

        // Backfill cardId on all existing transactions
        await tx
          .table('transactions')
          .toCollection()
          .modify((t: Record<string, unknown>) => {
            if (!t.cardId && typeof t.customerId === 'string') {
              t.cardId = t.customerId;
            }
          });
      });
  }
}

export const db = new AjoCollectorDB();
