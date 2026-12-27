'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  type CommissionBoxPosition,
  type CommissionMode,
  type Customer,
  type CustomerFieldChange,
  type LocalTransaction,
  type PaymentMethod,
  type PayoutType,
  type PlanFrequency,
  type SavingsCard,
  type SyncQueueItem,
} from '@/app/lib/db';
import {
  calculatePlannedCycleCommission,
  computeCardCycleSummary,
  computeDailyReconciliation,
  PLAN_DEFAULTS,
  resolveCommissionBoxes,
  splitBoxContribution,
  type CardCycleSummary,
  type DailyReconciliationSummary,
} from '@/app/lib/ledger';
import { formatNaira, generateId, toLocalDateString } from '@/app/lib/format';
import { getDeviceName, getOrCreateDeviceId, sanitizeHeaderValue } from '@/app/lib/device';

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | {
      ok: false;
      code:
        | 'VALIDATION_ERROR'
        | 'NOT_FOUND'
        | 'CARD_FULL'
        | 'BOX_ALREADY_MARKED'
        | 'ALREADY_MARKED_TODAY'
        | 'PAYOUT_EXCEEDS_BALANCE'
        | 'DEVICE_MISMATCH'
        | 'OFFLINE'
        | 'SYNC_ERROR';
      message: string;
      meta?: Record<string, unknown>;
    };

export interface CardPlanInput {
  label?: string;
  planFrequency: PlanFrequency;
  planAmount: number;
  totalBoxes: number;
  commissionMode: CommissionMode;
  commissionBoxPosition: CommissionBoxPosition;
  commissionBoxCount?: number;
  customCommissionBoxes?: number[];
  fixedCommissionAmount?: number;
  notes?: string;
}

export interface CreateCustomerInput extends CardPlanInput {
  name: string;
  phone: string;
  address?: string;
  customerNotes?: string;
}

export interface UpdateCustomerInput {
  name: string;
  phone: string;
  address?: string;
  active: boolean;
  notes?: string;
  changeReason?: string;
}

export interface UpdateCardInput extends CardPlanInput {
  label: string;
  active: boolean;
  changeReason?: string;
}

export interface MarkBoxOptions {
  boxNumber?: number;
  confirmDuplicateToday?: boolean;
  paymentMethod?: PaymentMethod;
  note?: string;
}

export interface BulkMarkBoxesOptions {
  count: number;
  paymentMethod?: PaymentMethod;
  note?: string;
}

export interface RecordPayoutOptions {
  amount: number;
  payoutType: PayoutType;
  startsNewCycle: boolean;
  paymentMethod: PaymentMethod;
  note?: string;
}

export interface CustomerAggregate {
  customerId: string;
  activeCardsCount: number;
  totalCardsCount: number;
  totalWithdrawableBalance: number;
  lifetimeCollected: number;
  lifetimePaidOut: number;
  unsyncedCount: number;
  allTransactions: LocalTransaction[];
}

export interface UseOfflineLedgerOptions {
  ownerId: string;
  isCloudEnabled: boolean;
  onDeviceMismatch?: (activeDeviceName?: string) => void;
}

export interface SyncFeedback {
  status: 'idle' | 'syncing' | 'success' | 'error' | 'locked';
  message?: string;
  lastSyncedAt?: string;
}

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

function getTodaySnapshot(): string {
  return toLocalDateString();
}

function getServerTodaySnapshot(): string {
  return '';
}

function subscribeDayChange(callback: () => void) {
  const id = window.setInterval(callback, 60_000);
  return () => window.clearInterval(id);
}

const SYNC_BATCH_SIZE = 50;

function defaultHandLabel(freq: PlanFrequency, existingCount: number): string {
  const base = PLAN_DEFAULTS[freq].label;
  return existingCount === 0 ? `${base} Hand` : `${base} Hand #${existingCount + 1}`;
}

export function useOfflineLedger({
  ownerId,
  isCloudEnabled,
  onDeviceMismatch,
}: UseOfflineLedgerOptions) {
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const today = useSyncExternalStore(
    subscribeDayChange,
    getTodaySnapshot,
    getServerTodaySnapshot
  );

  const [isSyncing, setIsSyncing] = useState(false);
  const [deviceLocked, setDeviceLocked] = useState(false);
  const [activeDeviceName, setActiveDeviceName] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<SyncFeedback>({ status: 'idle' });
  const syncInFlightRef = useRef(false);

  // Load last synced timestamp
  useEffect(() => {
    db.meta
      .get(`lastSyncedAt:${ownerId}`)
      .then((entry) => {
        if (entry?.value) {
          setSyncFeedback((prev) =>
            prev.lastSyncedAt ? prev : { ...prev, lastSyncedAt: entry.value }
          );
        }
      })
      .catch(() => undefined);
  }, [ownerId]);

  // Recover any items left in 'SYNCING' state after a reload/interruption
  useEffect(() => {
    if (syncInFlightRef.current) return;
    db.syncQueue
      .where('ownerId')
      .equals(ownerId)
      .filter((item) => item.status === 'SYNCING')
      .toArray()
      .then(async (stuck) => {
        if (stuck.length === 0) return;
        const now = new Date().toISOString();
        await db.syncQueue.bulkUpdate(
          stuck
            .filter((item) => item.id != null)
            .map((item) => ({
              key: item.id!,
              changes: { status: 'PENDING' as const, updatedAt: now },
            }))
        );
      })
      .catch(() => undefined);
  }, [ownerId]);

  // Detect orphaned local-only records when signed into cloud
  const localOrphanCount = useLiveQuery(
    async () => {
      if (ownerId === 'local') return 0;
      const [localCustomers, localCards, localQueue] = await Promise.all([
        db.customers.where('ownerId').equals('local').count(),
        db.cards.where('ownerId').equals('local').count(),
        db.syncQueue.where('ownerId').equals('local').count(),
      ]);
      return Math.max(localCustomers, localCards, localQueue);
    },
    [ownerId],
    0
  );

  // Reactive IndexedDB queries
  const customers = useLiveQuery(
    async () => {
      const list = await db.customers.where('ownerId').equals(ownerId).toArray();
      return list.sort((a, b) => a.name.localeCompare(b.name));
    },
    [ownerId],
    [] as Customer[]
  );

  const cards = useLiveQuery(
    async () => {
      const list = await db.cards.where('ownerId').equals(ownerId).toArray();
      return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    [ownerId],
    [] as SavingsCard[]
  );

  const transactions = useLiveQuery(
    async () => db.transactions.where('ownerId').equals(ownerId).toArray(),
    [ownerId],
    [] as LocalTransaction[]
  );

  const syncQueue = useLiveQuery(
    async () => {
      const items = await db.syncQueue.where('ownerId').equals(ownerId).toArray();
      return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    [ownerId],
    [] as SyncQueueItem[]
  );

  const customersById = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const cardsById = useMemo(() => {
    const map = new Map<string, SavingsCard>();
    for (const card of cards) map.set(card.id, card);
    return map;
  }, [cards]);

  const cardsByCustomerId = useMemo(() => {
    const map = new Map<string, SavingsCard[]>();
    for (const card of cards) {
      const list = map.get(card.customerId);
      if (list) list.push(card);
      else map.set(card.customerId, [card]);
    }
    return map;
  }, [cards]);

  // Per-hand cycle summaries
  const summariesByCardId = useMemo(() => {
    const grouped = new Map<string, LocalTransaction[]>();
    for (const tx of transactions) {
      const cid = tx.cardId ?? tx.customerId;
      const existing = grouped.get(cid);
      if (existing) existing.push(tx);
      else grouped.set(cid, [tx]);
    }

    const result = new Map<string, CardCycleSummary>();
    for (const card of cards) {
      result.set(
        card.id,
        computeCardCycleSummary(card, grouped.get(card.id) ?? [], today)
      );
    }
    return result;
  }, [cards, transactions, today]);

  // Person-level aggregates combining all hands
  const customerAggregatesById = useMemo(() => {
    const txsByCustomer = new Map<string, LocalTransaction[]>();
    for (const tx of transactions) {
      const list = txsByCustomer.get(tx.customerId);
      if (list) list.push(tx);
      else txsByCustomer.set(tx.customerId, [tx]);
    }

    const result = new Map<string, CustomerAggregate>();
    for (const customer of customers) {
      const customerCards = cardsByCustomerId.get(customer.id) ?? [];
      let activeCardsCount = 0;
      let totalWithdrawableBalance = 0;
      let lifetimeCollected = 0;
      let lifetimePaidOut = 0;

      for (const card of customerCards) {
        if (card.active) activeCardsCount += 1;
        const s = summariesByCardId.get(card.id);
        if (s) {
          totalWithdrawableBalance += s.withdrawableBalance;
          lifetimeCollected += s.lifetimeCollected;
          lifetimePaidOut += s.lifetimePaidOut;
        }
      }

      const allTxs = (txsByCustomer.get(customer.id) ?? []).sort((a, b) =>
        a.timestamp.localeCompare(b.timestamp)
      );
      const unsyncedCount = allTxs.filter((t) => !t.synced).length;

      result.set(customer.id, {
        customerId: customer.id,
        activeCardsCount,
        totalCardsCount: customerCards.length,
        totalWithdrawableBalance,
        lifetimeCollected,
        lifetimePaidOut,
        unsyncedCount,
        allTransactions: allTxs,
      });
    }
    return result;
  }, [customers, cardsByCustomerId, summariesByCardId, transactions]);

  const pendingSyncCount = useMemo(
    () => syncQueue.filter((q) => q.status === 'PENDING' || q.status === 'SYNCING').length,
    [syncQueue]
  );

  const failedSyncCount = useMemo(
    () => syncQueue.filter((q) => q.status === 'FAILED').length,
    [syncQueue]
  );

  const getDailyReconciliation = useCallback(
    (date: string = today): DailyReconciliationSummary =>
      computeDailyReconciliation(transactions, cardsById, date),
    [transactions, cardsById, today]
  );

  const syncNow = useCallback(
    async (options?: { includeFailed?: boolean }): Promise<ActionResult<{ synced: number }>> => {
      if (!isCloudEnabled) {
        return {
          ok: false,
          code: 'OFFLINE',
          message: 'Local-only mode is active. Sign in to sync with cloud.',
        };
      }
      if (typeof window === 'undefined' || !window.navigator.onLine) {
        return {
          ok: false,
          code: 'OFFLINE',
          message: 'You are offline. Changes are saved safely on this device.',
        };
      }
      if (syncInFlightRef.current) {
        return { ok: true, data: { synced: 0 } };
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncFeedback((prev) => ({ ...prev, status: 'syncing', message: 'Syncing ledger...' }));

      let totalAcked = 0;
      let activeBatchIds: number[] = [];

      try {
        const deviceId = sanitizeHeaderValue(getOrCreateDeviceId());
        const deviceName = sanitizeHeaderValue(getDeviceName()) || 'Collector Device';

        const allowedStatuses = options?.includeFailed
          ? ['PENDING', 'SYNCING', 'FAILED']
          : ['PENDING', 'SYNCING'];

        const candidates = (await db.syncQueue.where('ownerId').equals(ownerId).toArray())
          .filter((item) => allowedStatuses.includes(item.status))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

        if (candidates.length === 0) {
          setSyncFeedback((prev) => ({
            ...prev,
            status: 'success',
            message: 'All records up to date.',
          }));
          return { ok: true, data: { synced: 0 } };
        }

        const staleIds = candidates
          .filter((item) => item.status === 'SYNCING' && item.id != null)
          .map((item) => item.id!);
        if (staleIds.length > 0) {
          const resetNow = new Date().toISOString();
          await db.syncQueue.bulkUpdate(
            staleIds.map((id) => ({
              key: id,
              changes: { status: 'PENDING' as const, updatedAt: resetNow },
            }))
          );
        }

        for (let i = 0; i < candidates.length; i += SYNC_BATCH_SIZE) {
          const batch = candidates.slice(i, i + SYNC_BATCH_SIZE);
          const batchIds = batch.map((item) => item.id!).filter(Boolean);
          activeBatchIds = batchIds;

          await db.syncQueue.bulkUpdate(
            batchIds.map((id) => ({
              key: id,
              changes: { status: 'SYNCING' as const, updatedAt: new Date().toISOString() },
            }))
          );

          const res = await fetch('/api/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-device-id': deviceId,
              'x-device-name': deviceName,
            },
            body: JSON.stringify({
              deviceId,
              items: batch.map((item) => ({
                transactionId: item.transactionId,
                action: item.action,
                payload: item.payload,
                createdAt: item.createdAt,
              })),
            }),
          });

          if (res.status === 409) {
            const errData = (await res.json().catch(() => ({}))) as {
              error?: string;
              message?: string;
              activeDeviceName?: string;
            };
            await db.syncQueue.bulkUpdate(
              batchIds.map((id) => ({
                key: id,
                changes: { status: 'PENDING' as const, updatedAt: new Date().toISOString() },
              }))
            );

            if (errData.error === 'DEVICE_MISMATCH') {
              setDeviceLocked(true);
              setActiveDeviceName(errData.activeDeviceName ?? 'Another device');
              setSyncFeedback({
                status: 'locked',
                message: errData.message ?? 'Account is active on another device.',
              });
              onDeviceMismatch?.(errData.activeDeviceName);
              return {
                ok: false,
                code: 'DEVICE_MISMATCH',
                message: errData.message ?? 'Account is active on another device.',
              };
            }
          }

          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as { message?: string };
            const errMsg = errData.message || `Sync failed (HTTP ${res.status})`;
            await db.syncQueue.bulkUpdate(
              batch.map((item) => ({
                key: item.id!,
                changes: {
                  status: 'PENDING' as const,
                  attempts: (item.attempts ?? 0) + 1,
                  lastError: errMsg,
                  updatedAt: new Date().toISOString(),
                },
              }))
            );
            throw new Error(errMsg);
          }

          const data = (await res.json()) as {
            ackedIds: string[];
            duplicateIds: string[];
            rejected: { transactionId: string; code: string; reason: string }[];
            syncedAt: string;
          };

          const resolvedSet = new Set([...data.ackedIds, ...data.duplicateIds]);
          const rejectedMap = new Map(data.rejected.map((r) => [r.transactionId, r]));

          await db.transaction(
            'rw',
            db.syncQueue,
            db.transactions,
            db.customers,
            db.cards,
            db.meta,
            async () => {
              for (const item of batch) {
                if (resolvedSet.has(item.transactionId)) {
                  totalAcked += 1;
                  if (item.id != null) await db.syncQueue.delete(item.id);
                  await db.transactions.update(item.transactionId, { synced: true });

                  if (item.payload.type === 'CREATE_CUSTOMER') {
                    await db.customers.update(item.payload.customer.id, { synced: true });
                    if (item.payload.card) {
                      await db.cards.update(item.payload.card.id, { synced: true });
                    }
                  } else if (item.payload.type === 'UPDATE_CUSTOMER') {
                    await db.customers.update(item.payload.customer.id, { synced: true });
                  } else if (
                    item.payload.type === 'CREATE_CARD' ||
                    item.payload.type === 'UPDATE_CARD'
                  ) {
                    await db.cards.update(item.payload.card.id, { synced: true });
                  }
                } else {
                  const rejection = rejectedMap.get(item.transactionId);
                  if (item.id != null) {
                    await db.syncQueue.update(item.id, {
                      status: 'FAILED',
                      attempts: (item.attempts ?? 0) + 1,
                      lastError: rejection?.reason ?? 'Rejected by server',
                      updatedAt: new Date().toISOString(),
                    });
                  }
                }
              }

              if (data.syncedAt) {
                await db.meta.put({ key: `lastSyncedAt:${ownerId}`, value: data.syncedAt });
              }
            }
          );

          setDeviceLocked(false);
          setActiveDeviceName(null);
          activeBatchIds = [];
          setSyncFeedback({
            status: data.rejected.length > 0 ? 'error' : 'success',
            message:
              data.rejected.length > 0
                ? `${totalAcked} synced, ${data.rejected.length} need review.`
                : `Synced ${totalAcked} record${totalAcked === 1 ? '' : 's'}.`,
            lastSyncedAt: data.syncedAt,
          });
        }

        return { ok: true, data: { synced: totalAcked } };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Network error during sync.';
        if (activeBatchIds.length > 0) {
          await db.syncQueue
            .bulkUpdate(
              activeBatchIds.map((id) => ({
                key: id,
                changes: {
                  status: 'PENDING' as const,
                  lastError: message,
                  updatedAt: new Date().toISOString(),
                },
              }))
            )
            .catch(() => undefined);
        }
        setSyncFeedback((prev) => ({ ...prev, status: 'error', message }));
        return { ok: false, code: 'SYNC_ERROR', message };
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [isCloudEnabled, ownerId, onDeviceMismatch]
  );

  const pullBootstrap = useCallback(async (): Promise<
    ActionResult<{ customers: number; cards: number; transactions: number }>
  > => {
    if (!isCloudEnabled) {
      return { ok: false, code: 'OFFLINE', message: 'Sign in to pull cloud records.' };
    }
    if (typeof window === 'undefined' || !window.navigator.onLine) {
      return {
        ok: false,
        code: 'OFFLINE',
        message: 'Connect to the internet to refresh from cloud.',
      };
    }

    try {
      const deviceId = sanitizeHeaderValue(getOrCreateDeviceId());
      const deviceName = sanitizeHeaderValue(getDeviceName()) || 'Collector Device';

      const res = await fetch('/api/bootstrap', {
        method: 'GET',
        headers: {
          'x-device-id': deviceId,
          'x-device-name': deviceName,
        },
        cache: 'no-store',
      });

      if (res.status === 409) {
        const errData = (await res.json().catch(() => ({}))) as {
          message?: string;
          activeDeviceName?: string;
        };
        setDeviceLocked(true);
        setActiveDeviceName(errData.activeDeviceName ?? 'Another device');
        setSyncFeedback({
          status: 'locked',
          message: errData.message ?? 'Account is active on another device.',
        });
        onDeviceMismatch?.(errData.activeDeviceName);
        return {
          ok: false,
          code: 'DEVICE_MISMATCH',
          message: errData.message ?? 'Account locked to another device.',
        };
      }

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        return {
          ok: false,
          code: 'SYNC_ERROR',
          message: errData.message ?? 'Failed to pull data from server.',
        };
      }

      const data = (await res.json()) as {
        customers: Customer[];
        cards: SavingsCard[];
        transactions: LocalTransaction[];
        pulledAt: string;
      };

      await db.transaction(
        'rw',
        db.customers,
        db.cards,
        db.transactions,
        db.meta,
        async () => {
          for (const remoteCustomer of data.customers) {
            const local = await db.customers.get(remoteCustomer.id);
            if (!local || local.synced) {
              await db.customers.put({ ...remoteCustomer, ownerId, synced: true });
            }
          }

          for (const remoteCard of data.cards ?? []) {
            const local = await db.cards.get(remoteCard.id);
            if (!local || local.synced) {
              await db.cards.put({ ...remoteCard, ownerId, synced: true });
            }
          }

          for (const remoteTx of data.transactions) {
            const local = await db.transactions.get(remoteTx.id);
            if (!local) {
              await db.transactions.put({
                ...remoteTx,
                cardId: remoteTx.cardId || remoteTx.customerId,
                ownerId,
                synced: true,
              });
            } else if (!local.synced) {
              await db.transactions.update(remoteTx.id, { synced: true });
            }
          }

          await db.meta.put({ key: `lastSyncedAt:${ownerId}`, value: data.pulledAt });
        }
      );

      setDeviceLocked(false);
      setActiveDeviceName(null);
      setSyncFeedback({
        status: 'success',
        message: 'Cloud data refreshed.',
        lastSyncedAt: data.pulledAt,
      });

      return {
        ok: true,
        data: {
          customers: data.customers.length,
          cards: (data.cards ?? []).length,
          transactions: data.transactions.length,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to pull cloud data.';
      return { ok: false, code: 'SYNC_ERROR', message };
    }
  }, [isCloudEnabled, ownerId, onDeviceMismatch]);

  // Auto-sync when online with pending queue items
  useEffect(() => {
    if (!isCloudEnabled || !isOnline || deviceLocked || pendingSyncCount === 0) return;
    const timer = window.setTimeout(() => {
      void syncNow();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isCloudEnabled, isOnline, deviceLocked, pendingSyncCount, syncNow]);

  // Periodic background retry every 45s
  useEffect(() => {
    if (!isCloudEnabled || !isOnline || deviceLocked) return;
    const interval = window.setInterval(() => {
      if (pendingSyncCount > 0 && !syncInFlightRef.current) {
        void syncNow();
      }
    }, 45_000);
    return () => window.clearInterval(interval);
  }, [isCloudEnabled, isOnline, deviceLocked, pendingSyncCount, syncNow]);

  const retryFailedItems = useCallback(async () => {
    const stuckOrFailed = (await db.syncQueue.where('ownerId').equals(ownerId).toArray()).filter(
      (q) => q.status === 'FAILED' || q.status === 'SYNCING'
    );
    if (stuckOrFailed.length === 0) return syncNow({ includeFailed: true });

    await db.syncQueue.bulkUpdate(
      stuckOrFailed
        .filter((item) => item.id != null)
        .map((item) => ({
          key: item.id!,
          changes: { status: 'PENDING' as const, updatedAt: new Date().toISOString() },
        }))
    );
    return syncNow();
  }, [ownerId, syncNow]);

  const claimLocalRecords = useCallback(async (): Promise<ActionResult<{ claimed: number }>> => {
    if (!isCloudEnabled || ownerId === 'local') {
      return {
        ok: false,
        code: 'OFFLINE',
        message: 'Sign in to a cloud account to import local records.',
      };
    }

    let claimed = 0;

    await db.transaction(
      'rw',
      db.customers,
      db.cards,
      db.transactions,
      db.syncQueue,
      async () => {
        const localCustomers = await db.customers.where('ownerId').equals('local').toArray();
        const localCards = await db.cards.where('ownerId').equals('local').toArray();
        const localTxs = await db.transactions.where('ownerId').equals('local').toArray();
        const localQueue = await db.syncQueue.where('ownerId').equals('local').toArray();

        for (const c of localCustomers) {
          await db.customers.update(c.id, { ownerId, synced: false });
          claimed += 1;
        }
        for (const card of localCards) {
          await db.cards.update(card.id, { ownerId, synced: false });
        }
        for (const t of localTxs) {
          await db.transactions.update(t.id, { ownerId, synced: false });
        }
        for (const q of localQueue) {
          const updatedPayload = { ...q.payload };
          if (updatedPayload.type === 'CREATE_CUSTOMER') {
            updatedPayload.customer = { ...updatedPayload.customer, ownerId };
            if (updatedPayload.card) {
              updatedPayload.card = { ...updatedPayload.card, ownerId };
            }
            updatedPayload.transaction = { ...updatedPayload.transaction, ownerId };
          } else if (updatedPayload.type === 'UPDATE_CUSTOMER') {
            updatedPayload.customer = { ...updatedPayload.customer, ownerId };
            updatedPayload.transaction = { ...updatedPayload.transaction, ownerId };
          } else if (
            updatedPayload.type === 'CREATE_CARD' ||
            updatedPayload.type === 'UPDATE_CARD'
          ) {
            updatedPayload.card = { ...updatedPayload.card, ownerId };
            updatedPayload.transaction = { ...updatedPayload.transaction, ownerId };
          } else {
            updatedPayload.transaction = { ...updatedPayload.transaction, ownerId };
          }

          if (q.id != null) {
            await db.syncQueue.update(q.id, {
              ownerId,
              status: 'PENDING',
              payload: updatedPayload,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
    );

    if (claimed > 0) {
      setSyncFeedback({
        status: 'idle',
        message: `Imported ${claimed} local customer${claimed === 1 ? '' : 's'} into your account. Ready to sync.`,
      });
    }

    return { ok: true, data: { claimed } };
  }, [isCloudEnabled, ownerId]);

  /**
   * Builds and validates a SavingsCard record from plan input.
   */
  function buildCardFields(input: CardPlanInput, fallbackLabel: string) {
    const planAmount = Math.round(input.planAmount);
    const totalBoxes = Math.floor(input.totalBoxes);

    if (!Number.isFinite(planAmount) || planAmount <= 0) {
      return { error: 'Contribution amount must be greater than ₦0.' };
    }
    if (!Number.isFinite(totalBoxes) || totalBoxes < 1 || totalBoxes > 366) {
      return { error: 'Boxes per cycle must be between 1 and 366.' };
    }

    const commissionBoxNumbers = resolveCommissionBoxes(
      totalBoxes,
      input.commissionMode,
      input.commissionBoxPosition,
      input.customCommissionBoxes ?? [],
      input.commissionBoxCount ?? 1
    );

    const commissionAmount = calculatePlannedCycleCommission({
      planAmount,
      totalBoxes,
      commissionMode: input.commissionMode,
      commissionBoxNumbers,
      commissionAmount: Math.round(input.fixedCommissionAmount ?? 0),
    });

    if (commissionAmount > planAmount * totalBoxes) {
      return { error: 'Collector commission cannot exceed total cycle savings.' };
    }

    return {
      label: (input.label ?? '').trim() || fallbackLabel,
      planFrequency: input.planFrequency,
      planAmount,
      totalBoxes,
      commissionMode: input.commissionMode,
      commissionBoxPosition: input.commissionBoxPosition,
      commissionBoxNumbers,
      commissionAmount,
      notes: input.notes?.trim() || undefined,
    };
  }

  /**
   * Creates a new Customer (person) AND their first SavingsCard (hand) atomically.
   */
  const createCustomer = useCallback(
    async (
      input: CreateCustomerInput
    ): Promise<ActionResult<{ customer: Customer; card: SavingsCard }>> => {
      const name = input.name.trim();
      const phone = input.phone.trim();

      if (name.length < 2) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Enter at least 2 characters for customer name.',
        };
      }
      if (phone.length < 7) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Enter a valid phone number.',
        };
      }

      const plan = buildCardFields(input, defaultHandLabel(input.planFrequency, 0));
      if ('error' in plan) {
        return { ok: false, code: 'VALIDATION_ERROR', message: plan.error ?? 'Invalid plan.' };
      }

      const now = new Date().toISOString();
      const localDate = toLocalDateString();
      const customerId = generateId();
      const cardId = generateId();
      const transactionId = generateId();

      const customer: Customer = {
        id: customerId,
        ownerId,
        name,
        phone,
        address: (input.address ?? '').trim(),
        active: true,
        notes: input.customerNotes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
        synced: false,
      };

      const card: SavingsCard = {
        id: cardId,
        ownerId,
        customerId,
        label: plan.label,
        planFrequency: plan.planFrequency,
        planAmount: plan.planAmount,
        totalBoxes: plan.totalBoxes,
        commissionMode: plan.commissionMode,
        commissionBoxPosition: plan.commissionBoxPosition,
        commissionBoxNumbers: plan.commissionBoxNumbers,
        commissionAmount: plan.commissionAmount,
        currentCycle: 1,
        cycleStartDate: localDate,
        active: true,
        notes: plan.notes,
        createdAt: now,
        updatedAt: now,
        synced: false,
      };

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId,
        cardId,
        type: 'CREATE_CUSTOMER',
        cycle: 1,
        amount: 0,
        savingsAmount: 0,
        commissionAmount: 0,
        note: `Enrolled with "${card.label}" (${PLAN_DEFAULTS[card.planFrequency].label} · ${formatNaira(card.planAmount)} × ${card.totalBoxes})`,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'CREATE_CUSTOMER',
        payload: {
          type: 'CREATE_CUSTOMER',
          customer,
          card,
          transaction: tx,
        },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction(
        'rw',
        db.customers,
        db.cards,
        db.transactions,
        db.syncQueue,
        async () => {
          await db.customers.add(customer);
          await db.cards.add(card);
          await db.transactions.add(tx);
          await db.syncQueue.add(queueItem);
        }
      );

      return { ok: true, data: { customer, card } };
    },
    [ownerId]
  );

  /**
   * Adds an additional SavingsCard ("hand") to an existing Customer.
   */
  const createCard = useCallback(
    async (
      customerId: string,
      input: CardPlanInput
    ): Promise<ActionResult<SavingsCard>> => {
      const customer = await db.customers.get(customerId);
      if (!customer) {
        return { ok: false, code: 'NOT_FOUND', message: 'Customer not found.' };
      }

      const existingCards = await db.cards
        .where('customerId')
        .equals(customerId)
        .toArray();
      const plan = buildCardFields(
        input,
        defaultHandLabel(input.planFrequency, existingCards.length)
      );
      if ('error' in plan) {
        return { ok: false, code: 'VALIDATION_ERROR', message: plan.error ?? 'Invalid plan.' };
      }

      const now = new Date().toISOString();
      const localDate = toLocalDateString();
      const cardId = generateId();
      const transactionId = generateId();

      const card: SavingsCard = {
        id: cardId,
        ownerId,
        customerId,
        label: plan.label,
        planFrequency: plan.planFrequency,
        planAmount: plan.planAmount,
        totalBoxes: plan.totalBoxes,
        commissionMode: plan.commissionMode,
        commissionBoxPosition: plan.commissionBoxPosition,
        commissionBoxNumbers: plan.commissionBoxNumbers,
        commissionAmount: plan.commissionAmount,
        currentCycle: 1,
        cycleStartDate: localDate,
        active: true,
        notes: plan.notes,
        createdAt: now,
        updatedAt: now,
        synced: false,
      };

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId,
        cardId,
        type: 'CREATE_CARD',
        cycle: 1,
        amount: 0,
        savingsAmount: 0,
        commissionAmount: 0,
        note: `Added hand "${card.label}" (${PLAN_DEFAULTS[card.planFrequency].label} · ${formatNaira(card.planAmount)} × ${card.totalBoxes})`,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'CREATE_CARD',
        payload: {
          type: 'CREATE_CARD',
          card,
          transaction: tx,
        },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction('rw', db.cards, db.transactions, db.syncQueue, async () => {
        await db.cards.add(card);
        await db.transactions.add(tx);
        await db.syncQueue.add(queueItem);
      });

      return { ok: true, data: card };
    },
    [ownerId]
  );

  /**
   * Updates person-level Customer details with a field-by-field UPDATE_CUSTOMER audit entry.
   */
  const updateCustomer = useCallback(
    async (
      customerId: string,
      input: UpdateCustomerInput
    ): Promise<ActionResult<{ customer: Customer; changesCount: number }>> => {
      const existing = await db.customers.get(customerId);
      if (!existing) {
        return { ok: false, code: 'NOT_FOUND', message: 'Customer not found.' };
      }

      const name = input.name.trim();
      const phone = input.phone.trim();
      const address = (input.address ?? '').trim();
      const notes = input.notes?.trim() || undefined;

      if (name.length < 2) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Customer name must be at least 2 characters.',
        };
      }
      if (phone.length < 7) {
        return { ok: false, code: 'VALIDATION_ERROR', message: 'Enter a valid phone number.' };
      }

      const changes: CustomerFieldChange[] = [];
      const pushDiff = (field: string, label: string, from: string, to: string) => {
        if (from !== to) changes.push({ field, label, from, to });
      };

      pushDiff('name', 'Name', existing.name, name);
      pushDiff('phone', 'Phone', existing.phone, phone);
      pushDiff('address', 'Shop / Address', existing.address || '-', address || '-');
      pushDiff(
        'active',
        'Customer Status',
        existing.active ? 'Active' : 'Archived / Paused',
        input.active ? 'Active' : 'Archived / Paused'
      );
      pushDiff('notes', 'Notes', existing.notes || '-', notes || '-');

      if (changes.length === 0) {
        return { ok: true, data: { customer: existing, changesCount: 0 } };
      }

      const now = new Date().toISOString();
      const localDate = toLocalDateString();
      const transactionId = generateId();

      const updated: Customer = {
        ...existing,
        ownerId,
        name,
        phone,
        address,
        active: input.active,
        notes,
        updatedAt: now,
        synced: false,
      };

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId,
        type: 'UPDATE_CUSTOMER',
        cycle: 1,
        amount: 0,
        savingsAmount: 0,
        commissionAmount: 0,
        changes,
        note: input.changeReason?.trim() || `Updated ${changes.map((c) => c.label).join(', ')}`,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'UPDATE_CUSTOMER',
        payload: {
          type: 'UPDATE_CUSTOMER',
          customer: updated,
          transaction: tx,
        },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction('rw', db.customers, db.transactions, db.syncQueue, async () => {
        await db.customers.put(updated);
        await db.transactions.add(tx);
        await db.syncQueue.add(queueItem);
      });

      return { ok: true, data: { customer: updated, changesCount: changes.length } };
    },
    [ownerId]
  );

  /**
   * Updates an individual SavingsCard ("hand") plan with a field-by-field UPDATE_CARD audit entry.
   */
  const updateCard = useCallback(
    async (
      cardId: string,
      input: UpdateCardInput
    ): Promise<ActionResult<{ card: SavingsCard; changesCount: number }>> => {
      const existing = await db.cards.get(cardId);
      if (!existing) {
        return { ok: false, code: 'NOT_FOUND', message: 'Savings hand not found.' };
      }

      const plan = buildCardFields(input, existing.label);
      if ('error' in plan) {
        return { ok: false, code: 'VALIDATION_ERROR', message: plan.error ?? 'Invalid plan.' };
      }

      const existingTxs = await db.transactions
        .where('cardId')
        .equals(cardId)
        .toArray();
      const localDate = toLocalDateString();
      const summary = computeCardCycleSummary(existing, existingTxs, localDate);

      if (plan.totalBoxes < summary.completedBoxesCount) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Cannot reduce total boxes below ${summary.completedBoxesCount} because ${summary.completedBoxesCount} boxes are already marked in Cycle #${summary.currentCycle}.`,
        };
      }
      const highestMarked = summary.markedBoxNumbers[summary.markedBoxNumbers.length - 1] ?? 0;
      if (plan.totalBoxes < highestMarked) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Cannot reduce total boxes below #${highestMarked} because Box #${highestMarked} is already marked.`,
        };
      }

      const changes: CustomerFieldChange[] = [];
      const pushDiff = (field: string, label: string, from: string, to: string) => {
        if (from !== to) changes.push({ field, label, from, to });
      };

      pushDiff('label', 'Hand Name', existing.label, plan.label);
      pushDiff(
        'planFrequency',
        'Plan Frequency',
        PLAN_DEFAULTS[existing.planFrequency].label,
        PLAN_DEFAULTS[plan.planFrequency].label
      );
      pushDiff(
        'planAmount',
        'Amount per Box',
        formatNaira(existing.planAmount),
        formatNaira(plan.planAmount)
      );
      pushDiff('totalBoxes', 'Total Boxes', String(existing.totalBoxes), String(plan.totalBoxes));
      pushDiff(
        'commissionMode',
        'Commission Mode',
        existing.commissionMode === 'BOX' ? 'By Box' : 'Fixed Fee',
        plan.commissionMode === 'BOX' ? 'By Box' : 'Fixed Fee'
      );
      const oldBoxes =
        existing.commissionMode === 'BOX'
          ? existing.commissionBoxNumbers.length > 0
            ? existing.commissionBoxNumbers.map((b) => `#${b}`).join(', ')
            : 'None'
          : '-';
      const newBoxes =
        plan.commissionMode === 'BOX'
          ? plan.commissionBoxNumbers.length > 0
            ? plan.commissionBoxNumbers.map((b) => `#${b}`).join(', ')
            : 'None'
          : '-';
      pushDiff('commissionBoxNumbers', 'Commission Box(es)', oldBoxes, newBoxes);
      pushDiff(
        'commissionAmount',
        'Planned Fee / Cycle',
        formatNaira(existing.commissionAmount),
        formatNaira(plan.commissionAmount)
      );
      pushDiff(
        'active',
        'Hand Status',
        existing.active ? 'Active' : 'Paused / Closed',
        input.active ? 'Active' : 'Paused / Closed'
      );
      pushDiff('notes', 'Hand Notes', existing.notes || '-', plan.notes || '-');

      if (changes.length === 0) {
        return { ok: true, data: { card: existing, changesCount: 0 } };
      }

      const now = new Date().toISOString();
      const transactionId = generateId();

      const updated: SavingsCard = {
        ...existing,
        ownerId,
        label: plan.label,
        planFrequency: plan.planFrequency,
        planAmount: plan.planAmount,
        totalBoxes: plan.totalBoxes,
        commissionMode: plan.commissionMode,
        commissionBoxPosition: plan.commissionBoxPosition,
        commissionBoxNumbers: plan.commissionBoxNumbers,
        commissionAmount: plan.commissionAmount,
        active: input.active,
        notes: plan.notes,
        updatedAt: now,
        synced: false,
      };

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId: existing.customerId,
        cardId,
        type: 'UPDATE_CARD',
        cycle: summary.currentCycle,
        amount: 0,
        savingsAmount: 0,
        commissionAmount: 0,
        changes,
        note:
          input.changeReason?.trim() ||
          `Updated "${updated.label}": ${changes.map((c) => c.label).join(', ')}`,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'UPDATE_CARD',
        payload: {
          type: 'UPDATE_CARD',
          card: updated,
          transaction: tx,
        },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction('rw', db.cards, db.transactions, db.syncQueue, async () => {
        await db.cards.put(updated);
        await db.transactions.add(tx);
        await db.syncQueue.add(queueItem);
      });

      return { ok: true, data: { card: updated, changesCount: changes.length } };
    },
    [ownerId]
  );

  /**
   * Marks a single box on a specific SavingsCard ("hand").
   */
  const markBox = useCallback(
    async (
      cardId: string,
      options?: MarkBoxOptions
    ): Promise<ActionResult<LocalTransaction>> => {
      const card = await db.cards.get(cardId);
      if (!card) {
        return { ok: false, code: 'NOT_FOUND', message: 'Savings hand not found.' };
      }

      const customer = await db.customers.get(card.customerId);
      const existingTxs = await db.transactions
        .where('cardId')
        .equals(cardId)
        .toArray();
      const localDate = toLocalDateString();
      const summary = computeCardCycleSummary(card, existingTxs, localDate);

      if (summary.completedBoxesCount >= card.totalBoxes) {
        return {
          ok: false,
          code: 'CARD_FULL',
          message: `Card is complete (${card.totalBoxes}/${card.totalBoxes} boxes marked). Start Cycle #${summary.currentCycle + 1} (keep savings) or record a payout.`,
        };
      }

      const targetBox = options?.boxNumber ?? summary.nextBoxNumber;
      if (!targetBox || targetBox < 1 || targetBox > card.totalBoxes) {
        return {
          ok: false,
          code: 'CARD_FULL',
          message: `Cannot mark Box #${targetBox ?? card.totalBoxes + 1} on a ${card.totalBoxes}-box card.`,
        };
      }

      if (summary.markedBoxesMap.has(targetBox)) {
        return {
          ok: false,
          code: 'BOX_ALREADY_MARKED',
          message: `Box #${targetBox} is already marked for Cycle #${summary.currentCycle}.`,
        };
      }

      if (summary.isPaidToday && !options?.confirmDuplicateToday) {
        return {
          ok: false,
          code: 'ALREADY_MARKED_TODAY',
          message: `${customer?.name ?? 'This customer'} (${card.label}) already paid today. Confirm to mark Box #${targetBox} as an extra/catch-up payment.`,
          meta: { boxNumber: targetBox },
        };
      }

      const { isCommissionBox, savingsAmount, commissionAmount } = splitBoxContribution(
        card,
        targetBox,
        summary.totalCommissionCollected
      );

      const now = new Date().toISOString();
      const transactionId = generateId();

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId: card.customerId,
        cardId,
        type: 'MARK_BOX',
        cycle: summary.currentCycle,
        amount: card.planAmount,
        boxNumber: targetBox,
        isCommissionBox,
        savingsAmount,
        commissionAmount,
        paymentMethod: options?.paymentMethod ?? 'CASH',
        note: options?.note?.trim() || undefined,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'MARK_BOX',
        payload: {
          type: 'MARK_BOX',
          transaction: tx,
        },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction(
        'rw',
        db.customers,
        db.cards,
        db.transactions,
        db.syncQueue,
        async () => {
          await db.transactions.add(tx);
          await db.cards.update(cardId, { lastPaidDate: localDate, updatedAt: now });
          await db.customers.update(card.customerId, {
            lastPaidDate: localDate,
            updatedAt: now,
          });
          await db.syncQueue.add(queueItem);
        }
      );

      return { ok: true, data: tx };
    },
    [ownerId]
  );

  /**
   * Atomically marks multiple upcoming unmarked boxes on a specific SavingsCard ("hand").
   */
  const markBoxesBulk = useCallback(
    async (
      cardId: string,
      options: BulkMarkBoxesOptions
    ): Promise<
      ActionResult<{
        transactions: LocalTransaction[];
        boxNumbers: number[];
        totalAmount: number;
        totalSavings: number;
        totalCommission: number;
      }>
    > => {
      const card = await db.cards.get(cardId);
      if (!card) {
        return { ok: false, code: 'NOT_FOUND', message: 'Savings hand not found.' };
      }

      const count = Math.floor(options.count);
      if (!Number.isFinite(count) || count < 1) {
        return { ok: false, code: 'VALIDATION_ERROR', message: 'Enter at least 1 box to mark.' };
      }

      const existingTxs = await db.transactions
        .where('cardId')
        .equals(cardId)
        .toArray();
      const localDate = toLocalDateString();
      const summary = computeCardCycleSummary(card, existingTxs, localDate);

      const unmarkedBoxes: number[] = [];
      for (let b = 1; b <= card.totalBoxes; b += 1) {
        if (!summary.markedBoxesMap.has(b)) unmarkedBoxes.push(b);
      }

      if (unmarkedBoxes.length === 0) {
        return {
          ok: false,
          code: 'CARD_FULL',
          message: `Card is already full (${card.totalBoxes}/${card.totalBoxes}). Start Cycle #${summary.currentCycle + 1} first.`,
        };
      }

      if (count > unmarkedBoxes.length) {
        return {
          ok: false,
          code: 'CARD_FULL',
          message: `Only ${unmarkedBoxes.length} box${unmarkedBoxes.length === 1 ? '' : 'es'} left on Cycle #${summary.currentCycle}. Mark those first, then start Cycle #${summary.currentCycle + 1} for more.`,
        };
      }

      const targetBoxes = unmarkedBoxes.slice(0, count);
      const baseTimeMs = Date.now();
      let runningCommission = summary.totalCommissionCollected;
      let totalAmount = 0;
      let totalSavings = 0;
      let totalCommission = 0;

      const txsToInsert: LocalTransaction[] = [];
      const queueItemsToInsert: SyncQueueItem[] = [];
      const defaultNote = `Bulk mark (${count} ${count === 1 ? 'box' : 'boxes'}: #${targetBoxes[0]}-${targetBoxes[targetBoxes.length - 1]})`;

      for (let idx = 0; idx < targetBoxes.length; idx += 1) {
        const boxNumber = targetBoxes[idx];
        const { isCommissionBox, savingsAmount, commissionAmount } = splitBoxContribution(
          card,
          boxNumber,
          runningCommission
        );
        runningCommission += commissionAmount;
        totalAmount += card.planAmount;
        totalSavings += savingsAmount;
        totalCommission += commissionAmount;

        const ts = new Date(baseTimeMs + idx).toISOString();
        const transactionId = generateId();

        const tx: LocalTransaction = {
          id: transactionId,
          ownerId,
          customerId: card.customerId,
          cardId,
          type: 'MARK_BOX',
          cycle: summary.currentCycle,
          amount: card.planAmount,
          boxNumber,
          isCommissionBox,
          savingsAmount,
          commissionAmount,
          paymentMethod: options.paymentMethod ?? 'CASH',
          note: options.note?.trim() || defaultNote,
          localDate,
          timestamp: ts,
          synced: false,
        };

        txsToInsert.push(tx);
        queueItemsToInsert.push({
          transactionId,
          ownerId,
          action: 'MARK_BOX',
          payload: { type: 'MARK_BOX', transaction: tx },
          status: 'PENDING',
          attempts: 0,
          createdAt: ts,
          updatedAt: ts,
        });
      }

      const latestTs = new Date(baseTimeMs + targetBoxes.length).toISOString();

      await db.transaction(
        'rw',
        db.customers,
        db.cards,
        db.transactions,
        db.syncQueue,
        async () => {
          await db.transactions.bulkAdd(txsToInsert);
          await db.cards.update(cardId, { lastPaidDate: localDate, updatedAt: latestTs });
          await db.customers.update(card.customerId, {
            lastPaidDate: localDate,
            updatedAt: latestTs,
          });
          await db.syncQueue.bulkAdd(queueItemsToInsert);
        }
      );

      return {
        ok: true,
        data: {
          transactions: txsToInsert,
          boxNumbers: targetBoxes,
          totalAmount,
          totalSavings,
          totalCommission,
        },
      };
    },
    [ownerId]
  );

  /**
   * Reverses a mistakenly marked box in the active cycle by appending an immutable UNMARK_BOX
   * audit event with a required reason.
   */
  const unmarkBox = useCallback(
    async (
      cardId: string,
      boxNumber: number,
      reason: string
    ): Promise<ActionResult<LocalTransaction>> => {
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 3) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Please provide a reason (at least 3 characters) for removing this box.',
        };
      }

      const card = await db.cards.get(cardId);
      if (!card) {
        return { ok: false, code: 'NOT_FOUND', message: 'Savings hand not found.' };
      }

      const existingTxs = await db.transactions
        .where('cardId')
        .equals(cardId)
        .toArray();
      const localDate = toLocalDateString();
      const summary = computeCardCycleSummary(card, existingTxs, localDate);

      const targetTx = summary.markedBoxesMap.get(boxNumber);
      if (!targetTx) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          message: `Box #${boxNumber} is not marked in Cycle #${summary.currentCycle}.`,
        };
      }

      if (targetTx.savingsAmount > summary.withdrawableBalance) {
        return {
          ok: false,
          code: 'PAYOUT_EXCEEDS_BALANCE',
          message: `Cannot remove Box #${boxNumber} because ${formatNaira(targetTx.savingsAmount)} has already been withdrawn in a payout.`,
        };
      }

      const now = new Date().toISOString();
      const transactionId = generateId();

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId: card.customerId,
        cardId,
        type: 'UNMARK_BOX',
        cycle: summary.currentCycle,
        amount: targetTx.amount,
        boxNumber,
        isCommissionBox: targetTx.isCommissionBox,
        savingsAmount: targetTx.savingsAmount,
        commissionAmount: targetTx.commissionAmount,
        paymentMethod: targetTx.paymentMethod ?? 'CASH',
        reversedTransactionId: targetTx.id,
        note: trimmedReason,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'UNMARK_BOX',
        payload: {
          type: 'UNMARK_BOX',
          transaction: tx,
        },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      // Recompute new lastPaidDate after removal
      const nextSummary = computeCardCycleSummary(card, [...existingTxs, tx], localDate);

      await db.transaction(
        'rw',
        db.customers,
        db.cards,
        db.transactions,
        db.syncQueue,
        async () => {
          await db.transactions.add(tx);
          await db.cards.update(cardId, {
            lastPaidDate: nextSummary.lastPaidDate,
            updatedAt: now,
          });
          await db.syncQueue.add(queueItem);
        }
      );

      return { ok: true, data: tx };
    },
    [ownerId]
  );

  /**
   * Opens the next savings cycle for a specific hand WITHOUT forcing a payout.
   */
  const startNextCycle = useCallback(
    async (
      cardId: string,
      note?: string
    ): Promise<ActionResult<{ newCycle: number; carriedOverBalance: number }>> => {
      const card = await db.cards.get(cardId);
      if (!card) {
        return { ok: false, code: 'NOT_FOUND', message: 'Savings hand not found.' };
      }

      const existingTxs = await db.transactions
        .where('cardId')
        .equals(cardId)
        .toArray();
      const localDate = toLocalDateString();
      const summary = computeCardCycleSummary(card, existingTxs, localDate);

      if (summary.completedBoxesCount < card.totalBoxes) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Finish all ${card.totalBoxes} boxes in Cycle #${summary.currentCycle} before rolling over to Cycle #${summary.currentCycle + 1}.`,
        };
      }

      const newCycle = summary.currentCycle + 1;
      const now = new Date().toISOString();
      const transactionId = generateId();

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId: card.customerId,
        cardId,
        type: 'START_NEW_CYCLE',
        cycle: newCycle,
        amount: 0,
        savingsAmount: 0,
        commissionAmount: 0,
        note:
          note?.trim() ||
          `Completed Cycle #${summary.currentCycle} (${card.label}) · Carried over ${formatNaira(summary.withdrawableBalance)}`,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'START_NEW_CYCLE',
        payload: { type: 'START_NEW_CYCLE', transaction: tx },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction('rw', db.cards, db.transactions, db.syncQueue, async () => {
        await db.transactions.add(tx);
        await db.cards.update(cardId, {
          currentCycle: newCycle,
          cycleStartDate: localDate,
          updatedAt: now,
        });
        await db.syncQueue.add(queueItem);
      });

      return {
        ok: true,
        data: { newCycle, carriedOverBalance: summary.withdrawableBalance },
      };
    },
    [ownerId]
  );

  /**
   * Records a full or partial payout for a specific SavingsCard ("hand").
   */
  const recordPayout = useCallback(
    async (
      cardId: string,
      options: RecordPayoutOptions
    ): Promise<ActionResult<LocalTransaction>> => {
      const card = await db.cards.get(cardId);
      if (!card) {
        return { ok: false, code: 'NOT_FOUND', message: 'Savings hand not found.' };
      }

      const existingTxs = await db.transactions
        .where('cardId')
        .equals(cardId)
        .toArray();
      const localDate = toLocalDateString();
      const summary = computeCardCycleSummary(card, existingTxs, localDate);

      const isFullPayout = options.payoutType === 'FULL_CYCLE';
      const amount = isFullPayout
        ? summary.withdrawableBalance
        : Math.round(options.amount);

      if (!Number.isFinite(amount) || amount <= 0) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Payout amount must be greater than ₦0.',
        };
      }
      if (amount > summary.withdrawableBalance) {
        return {
          ok: false,
          code: 'PAYOUT_EXCEEDS_BALANCE',
          message: `Amount exceeds withdrawable balance of ${formatNaira(summary.withdrawableBalance)} for this hand.`,
          meta: { withdrawableBalance: summary.withdrawableBalance },
        };
      }
      if (isFullPayout && options.amount !== summary.withdrawableBalance) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Full payout must equal the exact withdrawable balance of ${formatNaira(summary.withdrawableBalance)}.`,
        };
      }
      if (!isFullPayout && amount === summary.withdrawableBalance) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Use Full Payout & Reset to withdraw the entire balance.',
        };
      }
      if (!isFullPayout && options.startsNewCycle) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Cannot reset the card while a remaining balance is still unpaid.',
        };
      }

      const startsNewCycle = isFullPayout;
      const now = new Date().toISOString();
      const transactionId = generateId();

      const tx: LocalTransaction = {
        id: transactionId,
        ownerId,
        customerId: card.customerId,
        cardId,
        type: 'PAYOUT',
        cycle: summary.currentCycle,
        amount,
        savingsAmount: 0,
        commissionAmount: 0,
        payoutType: options.payoutType,
        startsNewCycle,
        paymentMethod: options.paymentMethod,
        note: options.note?.trim() || undefined,
        localDate,
        timestamp: now,
        synced: false,
      };

      const queueItem: SyncQueueItem = {
        transactionId,
        ownerId,
        action: 'PAYOUT',
        payload: { type: 'PAYOUT', transaction: tx },
        status: 'PENDING',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      await db.transaction('rw', db.cards, db.transactions, db.syncQueue, async () => {
        await db.transactions.add(tx);
        if (startsNewCycle) {
          await db.cards.update(cardId, {
            currentCycle: summary.currentCycle + 1,
            cycleStartDate: localDate,
            updatedAt: now,
          });
        }
        await db.syncQueue.add(queueItem);
      });

      return { ok: true, data: tx };
    },
    [ownerId]
  );

  /**
   * Sample market customers including Mama Ngozi holding 2 different hands!
   */
  const seedDemoCustomers = useCallback(async () => {
    const ngozi = await createCustomer({
      name: 'Mama Ngozi Okeke',
      phone: '08034561290',
      address: 'Balogun Line B, Shop 14',
      label: 'Daily Shop Hand',
      planFrequency: 'DAILY',
      planAmount: 2000,
      totalBoxes: 31,
      commissionMode: 'BOX',
      commissionBoxPosition: 'LAST',
      commissionBoxCount: 1,
    });
    if (ngozi.ok) {
      await markBoxesBulk(ngozi.data.card.id, { count: 12 });
      const secondHand = await createCard(ngozi.data.customer.id, {
        label: 'Weekly Rent Hand',
        planFrequency: 'WEEKLY',
        planAmount: 10000,
        totalBoxes: 4,
        commissionMode: 'FIXED',
        commissionBoxPosition: 'LAST',
        fixedCommissionAmount: 2000,
      });
      if (secondHand.ok) {
        await markBoxesBulk(secondHand.data.id, { count: 2 });
      }
    }

    const wale = await createCustomer({
      name: 'Baba Wale Adeyemi',
      phone: '08027894411',
      address: 'Ketu Mile 12, Stall 8',
      label: 'Daily Hand',
      planFrequency: 'DAILY',
      planAmount: 5000,
      totalBoxes: 31,
      commissionMode: 'BOX',
      commissionBoxPosition: 'FIRST',
      commissionBoxCount: 1,
    });
    if (wale.ok) {
      await markBoxesBulk(wale.data.card.id, { count: 31 });
    }

    const chinedu = await createCustomer({
      name: 'Chinedu Provisions',
      phone: '08142239876',
      address: 'Oshodi Market Gate 3',
      label: 'Weekly Stock',
      planFrequency: 'WEEKLY',
      planAmount: 10000,
      totalBoxes: 5,
      commissionMode: 'FIXED',
      commissionBoxPosition: 'LAST',
      fixedCommissionAmount: 2500,
    });
    if (chinedu.ok) {
      await markBoxesBulk(chinedu.data.card.id, { count: 3 });
    }

    const fatima = await createCustomer({
      name: 'Hajia Fatima Bello',
      phone: '07063321045',
      address: 'Tejuosho Annex, Room 22',
      label: 'Monthly Gold',
      planFrequency: 'MONTHLY',
      planAmount: 20000,
      totalBoxes: 12,
      commissionMode: 'BOX',
      commissionBoxPosition: 'LAST',
      commissionBoxCount: 1,
    });
    if (fatima.ok) {
      await markBoxesBulk(fatima.data.card.id, { count: 4 });
    }
  }, [createCustomer, createCard, markBoxesBulk]);

  const clearDeviceLock = useCallback(() => {
    setDeviceLocked(false);
    setActiveDeviceName(null);
    setSyncFeedback((prev) => ({ ...prev, status: 'idle', message: undefined }));
  }, []);

  return {
    customers,
    customersById,
    cards,
    cardsById,
    cardsByCustomerId,
    transactions,
    syncQueue,
    summariesByCardId,
    customerAggregatesById,
    isOnline,
    isSyncing,
    pendingSyncCount,
    failedSyncCount,
    localOrphanCount,
    deviceLocked,
    activeDeviceName,
    syncFeedback,
    today,
    createCustomer,
    updateCustomer,
    createCard,
    updateCard,
    startNextCycle,
    markBox,
    markBoxesBulk,
    unmarkBox,
    recordPayout,
    syncNow,
    pullBootstrap,
    retryFailedItems,
    claimLocalRecords,
    getDailyReconciliation,
    seedDemoCustomers,
    clearDeviceLock,
  };
}
