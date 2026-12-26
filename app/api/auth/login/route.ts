import { NextResponse } from 'next/server';
import { connectDB } from '@/app/lib/mongodb';
import {
  attachSessionCookie,
  signSessionToken,
  toPublicUser,
  verifyPassword,
} from '@/app/lib/auth';
import { loginSchema } from '@/app/lib/validation';
import { User } from '@/models/User';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid login details.',
        },
        { status: 400 }
      );
    }

    const { email, password, deviceId, deviceName, switchDevice } = parsed.data;

    await connectDB();

    const user = await User.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid email or password/PIN.' },
        { status: 401 }
      );
    }

    // Single-Device Lock check on login
    if (user.activeDeviceId && user.activeDeviceId !== deviceId && !switchDevice) {
      return NextResponse.json(
        {
          error: 'DEVICE_MISMATCH',
          message: `This collector account is currently locked to "${user.activeDeviceName || 'another device'}". Confirm switching to this device to avoid offline conflicts.`,
          activeDeviceName: user.activeDeviceName || 'Another device',
        },
        { status: 409 }
      );
    }

    // Register this device as the sole active device
    if (!user.activeDeviceId || user.activeDeviceId !== deviceId) {
      user.activeDeviceId = deviceId;
      user.activeDeviceName = deviceName || 'Collector Phone';
      user.lastDeviceSwitchAt = new Date();
      await user.save();
    }

    const token = signSessionToken({ userId: String(user._id), email: user.email });
    const response = NextResponse.json({
      user: toPublicUser(user),
      deviceSwitched: Boolean(switchDevice),
    });
    attachSessionCookie(response, token, request);
    return response;
  } catch (err) {
    console.error('[api/auth/login]', err);
    const message = err instanceof Error ? err.message : 'Unable to sign in.';
    return NextResponse.json({ error: 'SERVER_ERROR', message }, { status: 500 });
  }
}
