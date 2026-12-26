import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { CustomerFieldChange, LedgerEventType, PaymentMethod, PayoutType } from '@/app/lib/db';

export interface ITransaction extends Document {
  transactionId: string; // Globally unique client-generated UUID idempotency key
  ownerId: mongoose.Types.ObjectId;
  customerId: string; // Matches Customer.id (client UUID)
  type: LedgerEventType;
  cycle: number;
  amount: number;
  boxNumber?: number;
  isCommissionBox?: boolean;
  savingsAmount: number;
  commissionAmount: number;
  payoutType?: PayoutType;
  startsNewCycle?: boolean;
  paymentMethod?: PaymentMethod;
  changes?: CustomerFieldChange[];
  note?: string;
  localDate: string; // YYYY-MM-DD in collector local timezone
  timestamp: string; // Client event ISO timestamp
  deviceId: string;
  createdAt: Date;
  updatedAt: Date;
}

const TransactionSchema = new Schema<ITransaction>(
  {
    // Strict idempotency guarantee: duplicate retries never double-credit
    transactionId: { type: String, required: true, unique: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customerId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ['CREATE_CUSTOMER', 'UPDATE_CUSTOMER', 'START_NEW_CYCLE', 'MARK_BOX', 'PAYOUT'],
      required: true,
    },
    cycle: { type: Number, required: true, min: 1 },
    amount: { type: Number, required: true, min: 0 },
    boxNumber: { type: Number, min: 1, max: 366 },
    isCommissionBox: { type: Boolean, default: false },
    savingsAmount: { type: Number, required: true, min: 0, default: 0 },
    commissionAmount: { type: Number, required: true, min: 0, default: 0 },
    payoutType: { type: String, enum: ['FULL_CYCLE', 'PARTIAL'] },
    startsNewCycle: { type: Boolean, default: false },
    paymentMethod: { type: String, enum: ['CASH', 'TRANSFER'], default: 'CASH' },
    changes: {
      type: [
        {
          _id: false,
          field: { type: String, required: true },
          label: { type: String, required: true },
          from: { type: String, required: true },
          to: { type: String, required: true },
        },
      ],
      default: undefined,
    },
    note: { type: String, maxlength: 400 },
    localDate: { type: String, required: true },
    timestamp: { type: String, required: true },
    deviceId: { type: String, required: true },
  },
  { timestamps: true }
);

// Fast lookups for card rendering and End-of-Day reconciliation
TransactionSchema.index({ ownerId: 1, customerId: 1, cycle: 1 });
TransactionSchema.index({ ownerId: 1, localDate: 1 });
TransactionSchema.index({ ownerId: 1, timestamp: -1 });

// Partial unique index prevents two different MARK_BOX events from marking the same box in the same cycle
TransactionSchema.index(
  { ownerId: 1, customerId: 1, cycle: 1, boxNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { type: 'MARK_BOX', boxNumber: { $type: 'number' } },
  }
);

export const TransactionModel: Model<ITransaction> =
  mongoose.models.Transaction || mongoose.model<ITransaction>('Transaction', TransactionSchema);
