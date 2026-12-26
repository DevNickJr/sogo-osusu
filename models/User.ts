import mongoose, { Schema, type Document, type Model } from 'mongoose';

export type UserRole = 'ADMIN' | 'COLLECTOR';

export interface IUser extends Document {
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: UserRole;
  activeDeviceId?: string | null;
  activeDeviceName?: string | null;
  lastDeviceSwitchAt?: Date | null;
  lastSyncAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['ADMIN', 'COLLECTOR'], default: 'COLLECTOR', index: true },
    // Single-Device Lock: prevents offline split-brain conflicts
    activeDeviceId: { type: String, default: null, index: true },
    activeDeviceName: { type: String, default: null },
    lastDeviceSwitchAt: { type: Date, default: null },
    lastSyncAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Refresh cached model in dev HMR if schema gained new paths (e.g., `role`)
if (
  process.env.NODE_ENV !== 'production' &&
  mongoose.models.User &&
  !mongoose.models.User.schema.path('role')
) {
  delete mongoose.models.User;
}

export const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
