import { cookies } from 'next/headers';
import { normalizeUsername } from '@/lib/utils';
import { loginSchema } from '@/lib/validation';
import { LOCAL_SESSION_COOKIE } from '@/lib/server/auth';
import {
  getAdminAuth,
  getBackendMode,
  verifyPasswordWithFirebaseRest,
} from '@/lib/server/firebaseAdmin';
import { ApiError, getClientIp, handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const mode = getBackendMode();
    if (mode === 'unconfigured') {
      throw new ApiError(
        503,
        'Firebase backend is not configured yet. Please complete environment setup.',
        'BACKEND_UNCONFIGURED'
      );
    }

    const body = loginSchema.parse(await req.json());
    const normalized = normalizeUsername(body.username);
    const store = await getStore();
    const ip = getClientIp(req);

    // Rate-limit per IP + username to mitigate brute-force attempts
    const ipAllowed = await store.checkRateLimit(`login:ip:${ip}`, 25, 10 * 60 * 1000);
    const userAllowed = await store.checkRateLimit(`login:u:${normalized}`, 12, 10 * 60 * 1000);
    if (!ipAllowed || !userAllowed) {
      throw new ApiError(429, 'Too many login attempts. Please wait a few minutes and try again.', 'RATE_LIMITED');
    }

    // Generic error to prevent username enumeration
    const uid = await store.lookupUidByUsername(normalized);
    if (!uid) {
      throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
    }

    if (mode === 'local-test') {
      if (!store.verifyLocalPassword || !store.createLocalSession) {
        throw new ApiError(500, 'Local authentication adapter unavailable.');
      }
      const valid = await store.verifyLocalPassword(uid, body.password);
      if (!valid) {
        throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
      }
      const user = await store.getUserByUid(uid);
      if (!user) throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
      if (!user.active) {
        throw new ApiError(403, 'This account has been deactivated by the team leader.', 'ACCOUNT_INACTIVE');
      }
      if (body.loginMode === 'admin' && user.role !== 'admin') {
        throw new ApiError(403, 'This account is not authorized for Admin Login. Use Member Login.', 'ROLE_MISMATCH');
      }
      if (body.loginMode === 'member' && user.role !== 'member') {
        throw new ApiError(403, 'Please use Admin Login for the team leader account.', 'ROLE_MISMATCH');
      }

      const token = await store.createLocalSession(uid);
      await store.updateLastLogin(uid);
      await store.createAuditLog({
        actorUid: user.uid,
        actorName: user.name,
        actorRole: user.role,
        action: 'LOGIN_SUCCESS',
        targetType: 'auth',
        targetId: user.uid,
        summary: `${user.name} signed in via ${body.loginMode} login.`,
      });

      const cookieStore = await cookies();
      cookieStore.set(LOCAL_SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
      });

      return jsonOk({
        mode: 'local-test',
        user,
        redirectTo: user.role === 'admin' ? '/admin' : '/dashboard',
      });
    }

    // Production Firebase mode: verify password server-side using mapped auth email
    const authEmail = await store.getAuthEmailForUid(uid);
    if (!authEmail) {
      throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
    }

    const verified = await verifyPasswordWithFirebaseRest(authEmail, body.password);
    if (!verified.ok) {
      if (verified.code === 'AUTH_SERVICE_UNAVAILABLE') {
        throw new ApiError(503, 'Authentication service is temporarily unavailable.', 'AUTH_UNAVAILABLE');
      }
      if (verified.code.includes('USER_DISABLED')) {
        throw new ApiError(403, 'This account has been deactivated by the team leader.', 'ACCOUNT_INACTIVE');
      }
      throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
    }

    const user = await store.getUserByUid(uid);
    if (!user) throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
    if (!user.active) {
      throw new ApiError(403, 'This account has been deactivated by the team leader.', 'ACCOUNT_INACTIVE');
    }
    if (body.loginMode === 'admin' && user.role !== 'admin') {
      throw new ApiError(403, 'This account is not authorized for Admin Login. Use Member Login.', 'ROLE_MISMATCH');
    }
    if (body.loginMode === 'member' && user.role !== 'member') {
      throw new ApiError(403, 'Please use Admin Login for the team leader account.', 'ROLE_MISMATCH');
    }

    const adminAuth = getAdminAuth();
    await adminAuth.setCustomUserClaims(uid, { role: user.role });
    const customToken = await adminAuth.createCustomToken(uid, { role: user.role });
    await store.updateLastLogin(uid);
    await store.createAuditLog({
      actorUid: user.uid,
      actorName: user.name,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      targetType: 'auth',
      targetId: user.uid,
      summary: `${user.name} signed in via ${body.loginMode} login.`,
    });

    return jsonOk({
      mode: 'firebase',
      customToken,
      user,
      redirectTo: user.role === 'admin' ? '/admin' : '/dashboard',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
