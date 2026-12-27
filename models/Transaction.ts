import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { CustomerFieldChange, LedgerEventType, PaymentMethod, PayoutType } from '@/app/lib/db';

export interface ITransaction extends Document {
  transactionId: string; // Globally unique client-generated UUID idempotency key
  ownerId: mongoose.Types.ObjectId;
  customerId: string; // Matches Customer.id (person UUID)
  cardId?: string; // Matches SavingsCard.id (hand UUID; falls back to customerId for legacy events)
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
  reversedTransactionId?: string;
  reversed?: boolean;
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
    transactionId: { type: String, required: true, unique: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customerId: { type: String, required: true, index: true },
    cardId: { type: String, index: true },
    type: {
      type: String,
      enum: [
        'CREATE_CUSTOMER',
        'UPDATE_CUSTOMER',
        'CREATE_CARD',
        'UPDATE_CARD',
        'OPENING_BALANCE',
        'START_NEW_CYCLE',
        'MARK_BOX',
        'UNMARK_BOX',
        'PAYOUT',
      ],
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
    reversedTransactionId: { type: String, trim: true },
    reversed: { type: Boolean, default: false },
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

TransactionSchema.index({ ownerId: 1, customerId: 1, cycle: 1 });
TransactionSchema.index({ ownerId: 1, cardId: 1, cycle: 1 });
TransactionSchema.index({ ownerId: 1, localDate: 1 });
TransactionSchema.index({ ownerId: 1, timestamp: -1 });

// Partial unique index scoped per active (non-reversed) box so unmarked boxes can be re-marked later
TransactionSchema.index(
  { ownerId: 1, cardId: 1, cycle: 1, boxNumber: 1 },
  {
    name: 'owner_card_cycle_box_active_unique',
    unique: true,
    partialFilterExpression: {
      type: 'MARK_BOX',
      reversed: false,
      cardId: { $type: 'string' },
      boxNumber: { $type: 'number' },
    },
  }
);

export const TransactionModel: Model<ITransaction> =
  mongoose.models.Transaction || mongoose.model<ITransaction>('Transaction', TransactionSchema);
