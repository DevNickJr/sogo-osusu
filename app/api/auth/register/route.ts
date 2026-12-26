import { NextResponse } from 'next/server';
import { connectDB } from '@/app/lib/mongodb';
import {
  attachSessionCookie,
  hashPassword,
  signSessionToken,
  toPublicUser,
} from '@/app/lib/auth';
import { registerSchema } from '@/app/lib/validation';
import { User } from '@/models/User';

export async function POST(request: Request) {
  try {
    if (process.env.NEXT_PUBLIC_DISABLE_SIGNUP === 'true') {
      return NextResponse.json(
        {
          error: 'SIGNUP_DISABLED',
          message: 'Self-registration is disabled. Contact your administrator to get an account.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid registration details.',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const { name, email, phone, password, deviceId, deviceName } = parsed.data;

    await connectDB();

    const existing = await User.findOne({ email });
    if (existing) {
      return NextResponse.json(
        { error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    const user = await User.create({
      name,
      email,
      phone,
      passwordHash: hashPassword(password),
      activeDeviceId: deviceId,
      activeDeviceName: deviceName || 'Primary Device',
      lastDeviceSwitchAt: new Date(),
    });

    const token = signSessionToken({ userId: String(user._id), email: user.email });
    const response = NextResponse.json({ user: toPublicUser(user) }, { status: 201 });
    attachSessionCookie(response, token, request);
    return response;
  } catch (err) {
    console.error('[api/auth/register]', err);
    const message = err instanceof Error ? err.message : 'Unable to create account.';
    return NextResponse.json({ error: 'SERVER_ERROR', message }, { status: 500 });
  }
}
