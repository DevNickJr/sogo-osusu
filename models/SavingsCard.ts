import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { CommissionBoxPosition, CommissionMode, PlanFrequency } from '@/app/lib/db';

export interface ISavingsCard extends Document {
  id: string; // Client-generated UUID (matches Dexie primary key; legacy hand reuses customer.id)
  ownerId: mongoose.Types.ObjectId;
  customerId: string; // Matches Customer.id (client UUID)
  label: string; // e.g. "Daily Hand", "School Fees", "Weekly 10k"
  planFrequency: PlanFrequency;
  planAmount: number;
  totalBoxes: number;
  commissionMode: CommissionMode;
  commissionBoxPosition: CommissionBoxPosition;
  commissionBoxNumbers: number[];
  commissionAmount: number;
  currentCycle: number;
  cycleStartDate: string; // YYYY-MM-DD
  active: boolean;
  lastPaidDate?: string;
  notes?: string;
  clientCreatedAt: string;
  clientUpdatedAt: string;
  createdAt: Date;
  updatedAt: Date;
}

const SavingsCardSchema = new Schema<ISavingsCard>(
  {
    id: { type: String, required: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customerId: { type: String, required: true, index: true },
    label: { type: String, required: true, trim: true, maxlength: 80, default: 'Daily Hand' },
    planFrequency: {
      type: String,
      enum: ['DAILY', 'WEEKLY', 'MONTHLY'],
      required: true,
      default: 'DAILY',
    },
    planAmount: { type: Number, required: true, min: 1 },
    totalBoxes: { type: Number, required: true, min: 1, max: 366 },
    commissionMode: {
      type: String,
      enum: ['BOX', 'FIXED'],
      required: true,
      default: 'BOX',
    },
    commissionBoxPosition: {
      type: String,
      enum: ['FIRST', 'LAST', 'CUSTOM'],
      required: true,
      default: 'LAST',
    },
    commissionBoxNumbers: { type: [Number], default: [] },
    commissionAmount: { type: Number, required: true, min: 0, default: 0 },
    currentCycle: { type: Number, required: true, min: 1, default: 1 },
    cycleStartDate: { type: String, required: true },
    active: { type: Boolean, default: true },
    lastPaidDate: { type: String },
    notes: { type: String, maxlength: 500 },
    clientCreatedAt: { type: String, required: true },
    clientUpdatedAt: { type: String, required: true },
  },
  { timestamps: true }
);

SavingsCardSchema.index({ ownerId: 1, id: 1 }, { unique: true });
SavingsCardSchema.index({ ownerId: 1, customerId: 1 });

export const SavingsCardModel: Model<ISavingsCard> =
  mongoose.models.SavingsCard || mongoose.model<ISavingsCard>('SavingsCard', SavingsCardSchema);
