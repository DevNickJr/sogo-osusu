import { NextResponse } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { getAuthenticatedUser, toPublicUser } from '@/app/lib/auth';

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ authenticated: false, user: null }, { status: 200 });
    }

    const deviceId = request.headers.get('x-device-id')?.trim() || '';
    const deviceLocked =
      Boolean(user.activeDeviceId) && Boolean(deviceId) && user.activeDeviceId !== deviceId;

    return NextResponse.json({
      authenticated: true,
      user: toPublicUser(user),
      deviceLocked,
      activeDeviceName: user.activeDeviceName ?? null,
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error('[api/auth/me]', err);
    const message = err instanceof Error ? err.message : 'Database unavailable.';
    return NextResponse.json(
      { authenticated: false, user: null, error: 'SERVER_ERROR', message },
      { status: 500 }
    );
  }
}
