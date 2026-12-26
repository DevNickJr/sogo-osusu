import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { CommissionBoxPosition, CommissionMode, PlanFrequency } from '@/app/lib/db';

export interface ICustomer extends Document {
  id: string; // Client-generated UUID (matches Dexie primary key)
  ownerId: mongoose.Types.ObjectId;
  name: string;
  phone: string;
  address: string;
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

const CustomerSchema = new Schema<ICustomer>(
  {
    id: { type: String, required: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    address: { type: String, default: '', trim: true, maxlength: 240 },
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

// Unique customer UUID per collector
CustomerSchema.index({ ownerId: 1, id: 1 }, { unique: true });
CustomerSchema.index({ ownerId: 1, name: 1 });
CustomerSchema.index({ ownerId: 1, phone: 1 });

export const CustomerModel: Model<ICustomer> =
  mongoose.models.Customer || mongoose.model<ICustomer>('Customer', CustomerSchema);
