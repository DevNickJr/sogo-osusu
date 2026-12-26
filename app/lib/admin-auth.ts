import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { connectDB } from './mongodb';
import { hashPassword, verifyPassword } from './auth';
import { User, type IUser } from '@/models/User';

export const ADMIN_COOKIE_NAME = 'sogo_osusu_admin_session';
const ADMIN_SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

function getAdminSecret(): string {
  const secret = process.env.ADMIN_SESSION_SECRET || process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET (min 16 chars) must be set in production.');
  }
  return 'sogo-osusu-dev-admin-secret-change-in-production';
}

interface AdminSessionPayload {
  userId: string;
  email: string;
  role: 'ADMIN';
  exp: number;
}

export function signAdminToken(payload: { userId: string; email: string }): string {
  const full: AdminSessionPayload = {
    userId: payload.userId,
    email: payload.email,
    role: 'ADMIN',
    exp: Math.floor(Date.now() / 1000) + ADMIN_SESSION_MAX_AGE,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf-8').toString('base64url');
  const signature = createHmac('sha256', getAdminSecret()).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyAdminToken(token: string | undefined): AdminSessionPayload | null {
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expected = createHmac('sha256', getAdminSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as AdminSessionPayload;
    if (
      parsed.role !== 'ADMIN' ||
      !parsed.userId ||
      !parsed.exp ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isSecureRequest(request?: Request): boolean {
  if (!request) return false;
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  return request.url.startsWith('https://');
}

export function attachAdminCookie(res: NextResponse, token: string, request?: Request): void {
  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: ADMIN_SESSION_MAX_AGE,
  });
}

export function clearAdminCookie(res: NextResponse, request?: Request): void {
  res.cookies.set(ADMIN_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: 0,
  });
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Authenticates an admin using either:
 * 1. ADMIN_EMAIL + ADMIN_PASSWORD from env (auto-bootstraps/promotes that admin in MongoDB), OR
 * 2. An existing MongoDB User with role === 'ADMIN'.
 */
export async function authenticateAdminCredentials(
  emailRaw: string,
  password: string
): Promise<IUser | null> {
  const email = emailRaw.trim().toLowerCase();
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD;

  await connectDB();

  if (envEmail && envPassword && safeEqualString(email, envEmail) && safeEqualString(password, envPassword)) {
    let admin = await User.findOne({ email });
    if (!admin) {
      admin = await User.create({
        name: process.env.ADMIN_NAME?.trim() || 'Sogo Admin',
        email,
        phone: process.env.ADMIN_PHONE?.trim() || '0000000000',
        passwordHash: hashPassword(envPassword),
        role: 'ADMIN',
      });
    } else if (admin.role !== 'ADMIN') {
      admin.role = 'ADMIN';
      await admin.save();
    }
    // Ensure role: 'ADMIN' is persisted even if dev server had an older schema cached
    await User.updateOne({ _id: admin._id }, { $set: { role: 'ADMIN' } });
    return admin;
  }

  const user = await User.findOne({ email });
  if (!user || user.role !== 'ADMIN') return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  return user;
}

export async function getAuthenticatedAdmin(): Promise<IUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  const session = verifyAdminToken(token);
  if (!session) return null;

  await connectDB();
  const user = await User.findById(session.userId);
  if (!user) return null;

  // Read role via raw lean query too in case HMR still holds an older Mongoose schema
  const role = user.role ?? (await User.findById(session.userId).select('role').lean())?.role;
  if (role !== 'ADMIN') return null;
  return user;
}

export async function requireAdmin(): Promise<
  { ok: true; admin: IUser } | { ok: false; response: NextResponse }
> {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'ADMIN_UNAUTHORIZED', message: 'Admin authentication required.' },
        { status: 401 }
      ),
    };
  }
  return { ok: true, admin };
}

export function toPublicAdmin(user: IUser) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}
