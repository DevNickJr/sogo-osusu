import { z } from 'zod';

export const planFrequencySchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY']);
export const commissionModeSchema = z.enum(['BOX', 'FIXED']);
export const commissionBoxPositionSchema = z.enum(['FIRST', 'LAST', 'CUSTOM']);
export const payoutTypeSchema = z.enum(['FULL_CYCLE', 'PARTIAL']);
export const paymentMethodSchema = z.enum(['CASH', 'TRANSFER']);

export const customerSchema = z.object({
  id: z.string().min(1).max(100),
  ownerId: z.string().min(1).max(100),
  name: z.string().trim().min(2, 'Enter customer name').max(120),
  phone: z.string().trim().min(7, 'Enter valid phone number').max(30),
  address: z.string().trim().max(240).default(''),
  active: z.boolean().default(true),
  lastPaidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().max(500).optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  synced: z.boolean().optional(),
});

export const savingsCardSchema = z.object({
  id: z.string().min(1).max(100),
  ownerId: z.string().min(1).max(100),
  customerId: z.string().min(1).max(100),
  label: z.string().trim().min(1).max(80).default('Daily Hand'),
  planFrequency: planFrequencySchema,
  planAmount: z.number().int().positive('Amount must be greater than ₦0').max(100_000_000),
  totalBoxes: z.number().int().min(1).max(366),
  commissionMode: commissionModeSchema,
  commissionBoxPosition: commissionBoxPositionSchema,
  commissionBoxNumbers: z.array(z.number().int().min(1).max(366)),
  commissionAmount: z.number().int().min(0),
  currentCycle: z.number().int().min(1).default(1),
  cycleStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  active: z.boolean().default(true),
  lastPaidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().max(500).optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  synced: z.boolean().optional(),
});

export const customerFieldChangeSchema = z.object({
  field: z.string().min(1).max(60),
  label: z.string().min(1).max(80),
  from: z.string().max(500),
  to: z.string().max(500),
});

export const transactionSchema = z.object({
  id: z.string().min(1).max(100),
  ownerId: z.string().min(1).max(100),
  customerId: z.string().min(1).max(100),
  cardId: z.string().min(1).max(100).optional(),
  type: z.enum([
    'CREATE_CUSTOMER',
    'UPDATE_CUSTOMER',
    'CREATE_CARD',
    'UPDATE_CARD',
    'OPENING_BALANCE',
    'START_NEW_CYCLE',
    'MARK_BOX',
    'UNMARK_BOX',
    'PAYOUT',
  ]),
  cycle: z.number().int().min(1),
  amount: z.number().int().min(0).max(500_000_000),
  boxNumber: z.number().int().min(1).max(366).optional(),
  isCommissionBox: z.boolean().optional(),
  savingsAmount: z.number().int().min(0),
  commissionAmount: z.number().int().min(0),
  payoutType: payoutTypeSchema.optional(),
  startsNewCycle: z.boolean().optional(),
  paymentMethod: paymentMethodSchema.optional(),
  reversedTransactionId: z.string().min(1).max(100).optional(),
  changes: z.array(customerFieldChangeSchema).max(30).optional(),
  note: z.string().max(400).optional(),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timestamp: z.string().min(1),
  synced: z.boolean().optional(),
});

export const syncQueuePayloadSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('CREATE_CUSTOMER'),
    customer: customerSchema,
    card: savingsCardSchema.optional(),
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('UPDATE_CUSTOMER'),
    customer: customerSchema,
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('CREATE_CARD'),
    card: savingsCardSchema,
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('UPDATE_CARD'),
    card: savingsCardSchema,
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('START_NEW_CYCLE'),
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('MARK_BOX'),
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('UNMARK_BOX'),
    transaction: transactionSchema,
  }),
  z.object({
    type: z.literal('PAYOUT'),
    transaction: transactionSchema,
  }),
]);

export const syncBatchRequestSchema = z.object({
  deviceId: z.string().min(1).max(120),
  items: z
    .array(
      z.object({
        transactionId: z.string().min(1).max(100),
        action: z.enum([
          'CREATE_CUSTOMER',
          'UPDATE_CUSTOMER',
          'CREATE_CARD',
          'UPDATE_CARD',
          'START_NEW_CYCLE',
          'MARK_BOX',
          'UNMARK_BOX',
          'PAYOUT',
        ]),
        payload: syncQueuePayloadSchema,
        createdAt: z.string().min(1),
      })
    )
    .max(200),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  phone: z.string().trim().min(7, 'Enter a valid phone number').max(30),
  password: z.string().min(4, 'PIN or password must be at least 4 characters').max(128),
  deviceId: z.string().min(1).max(120),
  deviceName: z.string().trim().max(120).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Enter your password or PIN'),
  deviceId: z.string().min(1).max(120),
  deviceName: z.string().trim().max(120).optional(),
  switchDevice: z.boolean().optional(),
});

export const switchDeviceSchema = z.object({
  deviceId: z.string().min(1).max(120),
  deviceName: z.string().trim().max(120).optional(),
  password: z.string().min(1, 'Confirm your password or PIN to switch devices'),
});
