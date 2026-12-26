import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { connectDB } from './mongodb';
import { User, type IUser } from '@/models/User';

export const SESSION_COOKIE_NAME = 'sogo_osusu_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function getSessionSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET must be set (at least 16 characters) in production.');
  }
  return 'sogo-osusu-dev-secret-change-in-production';
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return timingSafeEqual(keyBuf, derivedBuf);
}

export interface SessionPayload {
  userId: string;
  email: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf-8').toString('base64url');
  const signature = createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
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

export function attachSessionCookie(res: NextResponse, token: string, request?: Request): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse, request?: Request): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: 0,
  });
}

export function toPublicUser(user: IUser) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone,
    activeDeviceId: user.activeDeviceId ?? null,
    activeDeviceName: user.activeDeviceName ?? null,
    lastSyncAt: user.lastSyncAt ? user.lastSyncAt.toISOString() : null,
  };
}

export async function getAuthenticatedUser(): Promise<IUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session) return null;

  await connectDB();
  const user = await User.findById(session.userId);
  return user ?? null;
}

export type DeviceLockResult =
  | { ok: true; user: IUser }
  | { ok: false; response: NextResponse };

/**
 * Authenticates the collector session AND enforces the Single-Device Lock.
 */
export async function requireAuthorizedDevice(
  request: Request,
  explicitDeviceId?: string
): Promise<DeviceLockResult> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'Please sign in to sync your ledger.' },
        { status: 401 }
      ),
    };
  }

  const deviceId = explicitDeviceId?.trim() || request.headers.get('x-device-id')?.trim() || '';
  if (!deviceId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'MISSING_DEVICE_ID', message: 'Device identifier is required.' },
        { status: 400 }
      ),
    };
  }

  // If account has no active device yet, claim it on first authorized call
  if (!user.activeDeviceId) {
    user.activeDeviceId = deviceId;
    user.activeDeviceName = request.headers.get('x-device-name')?.trim() || 'Primary Device';
    await user.save();
    return { ok: true, user };
  }

  if (user.activeDeviceId !== deviceId) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'DEVICE_MISMATCH',
          message:
            'This account is locked to another device. Use "Switch Device" while online to move your collector session here.',
          activeDeviceName: user.activeDeviceName ?? 'Another device',
        },
        { status: 409 }
      ),
    };
  }

  return { ok: true, user };
}
