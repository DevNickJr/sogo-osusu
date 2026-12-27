import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/app/lib/admin-auth';
import { hashPassword } from '@/app/lib/auth';
import { connectDB } from '@/app/lib/mongodb';
import { User } from '@/models/User';
import { CustomerModel } from '@/models/Customer';
import { SavingsCardModel } from '@/models/SavingsCard';
import { TransactionModel } from '@/models/Transaction';

const createCollectorSchema = z.object({
  name: z.string().trim().min(2, 'Enter collector name').max(100),
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  phone: z.string().trim().min(7, 'Enter a valid phone number').max(30),
  password: z.string().min(4, 'Password or PIN must be at least 4 characters').max(128),
});

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    await connectDB();

    const collectors = await User.find({ role: { $ne: 'ADMIN' } })
      .sort({ createdAt: -1 })
      .lean();

    const [customerCounts, cardCounts, txTotals] = await Promise.all([
      CustomerModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: { $toString: '$ownerId' }, count: { $sum: 1 } } },
      ]),
      SavingsCardModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: { $toString: '$ownerId' }, count: { $sum: 1 } } },
      ]),
      TransactionModel.aggregate<{
        _id: string;
        savings: number;
        commission: number;
        paidOut: number;
      }>([
        { $match: { type: { $in: ['OPENING_BALANCE', 'MARK_BOX', 'PAYOUT'] } } },
        {
          $group: {
            _id: { $toString: '$ownerId' },
            savings: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $eq: ['$type', 'OPENING_BALANCE'] },
                      { $and: [{ $eq: ['$type', 'MARK_BOX'] }, { $ne: ['$reversed', true] }] },
                    ],
                  },
                  '$savingsAmount',
                  0,
                ],
              },
            },
            commission: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$type', 'MARK_BOX'] }, { $ne: ['$reversed', true] }] },
                  '$commissionAmount',
                  0,
                ],
              },
            },
            paidOut: {
              $sum: {
                $cond: [{ $eq: ['$type', 'PAYOUT'] }, '$amount', 0],
              },
            },
          },
        },
      ]),
    ]);

    const custMap = new Map(customerCounts.map((c) => [c._id, c.count]));
    const cardMap = new Map(cardCounts.map((c) => [c._id, c.count]));
    const txMap = new Map(txTotals.map((t) => [t._id, t]));

    const result = collectors.map((u) => {
      const id = String(u._id);
      const totals = txMap.get(id);
      const savings = totals?.savings ?? 0;
      const paidOut = totals?.paidOut ?? 0;
      return {
        id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        activeDeviceName: u.activeDeviceName ?? null,
        hasDeviceLock: Boolean(u.activeDeviceId),
        lastSyncAt: u.lastSyncAt ? u.lastSyncAt.toISOString() : null,
        createdAt: u.createdAt.toISOString(),
        customersCount: custMap.get(id) ?? 0,
        handsCount: cardMap.get(id) ?? 0,
        totalWithdrawableBalance: Math.max(0, savings - paidOut),
        totalCommissionEarned: totals?.commission ?? 0,
        totalPaidOut: paidOut,
      };
    });

    return NextResponse.json({ collectors: result });
  } catch (err) {
    console.error('[api/admin/collectors GET]', err);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: err instanceof Error ? err.message : 'Failed to load collectors.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    const parsed = createCollectorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid details.' },
        { status: 400 }
      );
    }

    const { name, email, phone, password } = parsed.data;
    await connectDB();

    const existing = await User.findOne({ email });
    if (existing) {
      return NextResponse.json(
        { error: 'EMAIL_EXISTS', message: 'A user with this email already exists.' },
        { status: 409 }
      );
    }

    // Leave activeDeviceId null so the collector's phone claims the lock on their first login
    const user = await User.create({
      name,
      email,
      phone,
      passwordHash: hashPassword(password),
      role: 'COLLECTOR',
      activeDeviceId: null,
      activeDeviceName: null,
    });

    return NextResponse.json(
      {
        collector: {
          id: String(user._id),
          name: user.name,
          email: user.email,
          phone: user.phone,
          activeDeviceName: null,
          hasDeviceLock: false,
          lastSyncAt: null,
          createdAt: user.createdAt.toISOString(),
          customersCount: 0,
          handsCount: 0,
          totalWithdrawableBalance: 0,
          totalCommissionEarned: 0,
          totalPaidOut: 0,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/admin/collectors POST]', err);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: err instanceof Error ? err.message : 'Unable to create collector.' },
      { status: 500 }
    );
  }
}
