import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { CommissionBoxPosition, CommissionMode, PlanFrequency } from '@/app/lib/db';

export interface ICustomer extends Document {
  id: string; // Client-generated UUID (matches Dexie primary key)
  ownerId: mongoose.Types.ObjectId;
  name: string;
  phone: string;
  address: string;
  active: boolean;
  lastPaidDate?: string;
  notes?: string;
  // Legacy optional fields retained strictly for backward-compatibility with pre-refactor docs
  planFrequency?: PlanFrequency;
  planAmount?: number;
  totalBoxes?: number;
  commissionMode?: CommissionMode;
  commissionBoxPosition?: CommissionBoxPosition;
  commissionBoxNumbers?: number[];
  commissionAmount?: number;
  currentCycle?: number;
  cycleStartDate?: string;
  clientCreatedAt: string;
  clientUpdatedAt: string;
  createdAt: Date;
  updatedAt: Date;
}

const CustomerSchema = new Schema<ICustomer>(
  {
    id: { type: String, required: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    address: { type: String, default: '', trim: true, maxlength: 240 },
    active: { type: Boolean, default: true },
    lastPaidDate: { type: String },
    notes: { type: String, maxlength: 500 },
    // Legacy optional plan fields (new hands live in SavingsCard collection)
    planFrequency: { type: String, enum: ['DAILY', 'WEEKLY', 'MONTHLY'] },
    planAmount: { type: Number },
    totalBoxes: { type: Number },
    commissionMode: { type: String, enum: ['BOX', 'FIXED'] },
    commissionBoxPosition: { type: String, enum: ['FIRST', 'LAST', 'CUSTOM'] },
    commissionBoxNumbers: { type: [Number], default: undefined },
    commissionAmount: { type: Number },
    currentCycle: { type: Number },
    cycleStartDate: { type: String },
    clientCreatedAt: { type: String, required: true },
    clientUpdatedAt: { type: String, required: true },
  },
  { timestamps: true }
);

CustomerSchema.index({ ownerId: 1, id: 1 }, { unique: true });
CustomerSchema.index({ ownerId: 1, name: 1 });
CustomerSchema.index({ ownerId: 1, phone: 1 });

export const CustomerModel: Model<ICustomer> =
  mongoose.models.Customer || mongoose.model<ICustomer>('Customer', CustomerSchema);
