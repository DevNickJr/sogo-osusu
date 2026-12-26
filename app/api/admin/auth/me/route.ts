import { NextResponse } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { getAuthenticatedAdmin, toPublicAdmin } from '@/app/lib/admin-auth';

export async function GET() {
  try {
    const admin = await getAuthenticatedAdmin();
    if (!admin) {
      return NextResponse.json({ authenticated: false, admin: null });
    }
    return NextResponse.json({ authenticated: true, admin: toPublicAdmin(admin) });
  } catch (err) {
    unstable_rethrow(err);
    console.error('[api/admin/auth/me]', err);
    return NextResponse.json(
      { authenticated: false, admin: null, error: 'SERVER_ERROR' },
      { status: 500 }
    );
  }
}
