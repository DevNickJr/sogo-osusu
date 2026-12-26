import { NextResponse } from 'next/server';
import { getAuthenticatedUser, toPublicUser, verifyPassword } from '@/app/lib/auth';
import { switchDeviceSchema } from '@/app/lib/validation';

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'Please sign in first.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = switchDeviceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid device switch request.',
        },
        { status: 400 }
      );
    }

    const { deviceId, deviceName, password } = parsed.data;
    if (!verifyPassword(password, user.passwordHash)) {
      return NextResponse.json(
        { error: 'INVALID_CREDENTIALS', message: 'Incorrect password or PIN.' },
        { status: 401 }
      );
    }

    user.activeDeviceId = deviceId;
    user.activeDeviceName = deviceName || 'Collector Phone';
    user.lastDeviceSwitchAt = new Date();
    await user.save();

    return NextResponse.json({
      ok: true,
      user: toPublicUser(user),
      message: 'This device is now your sole active collector device.',
    });
  } catch (err) {
    console.error('[api/auth/switch-device]', err);
    const message = err instanceof Error ? err.message : 'Unable to switch device.';
    return NextResponse.json({ error: 'SERVER_ERROR', message }, { status: 500 });
  }
}
