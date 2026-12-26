import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  attachAdminCookie,
  authenticateAdminCredentials,
  signAdminToken,
  toPublicAdmin,
} from '@/app/lib/admin-auth';

const adminLoginSchema = z.object({
  email: z.string().trim().email('Enter a valid admin email').toLowerCase(),
  password: z.string().min(1, 'Enter admin password'),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = adminLoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid login.' },
        { status: 400 }
      );
    }

    const admin = await authenticateAdminCredentials(parsed.data.email, parsed.data.password);
    if (!admin) {
      return NextResponse.json(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid admin email or password.' },
        { status: 401 }
      );
    }

    const token = signAdminToken({ userId: String(admin._id), email: admin.email });
    const response = NextResponse.json({ admin: toPublicAdmin(admin) });
    attachAdminCookie(response, token, request);
    return response;
  } catch (err) {
    console.error('[api/admin/auth/login]', err);
    const message = err instanceof Error ? err.message : 'Unable to sign in.';
    return NextResponse.json({ error: 'SERVER_ERROR', message }, { status: 500 });
  }
}
