import { cookies } from 'next/headers';
import { changePasswordSchema } from '@/lib/validation';
import { getAuthenticatedUser, LOCAL_SESSION_COOKIE } from '@/lib/server/auth';
import {
  getAdminAuth,
  getBackendMode,
  verifyPasswordWithFirebaseRest,
} from '@/lib/server/firebaseAdmin';
import { ApiError, handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    const body = changePasswordSchema.parse(await req.json());
    const store = await getStore();
    const mode = getBackendMode();

    if (body.currentPassword === body.newPassword) {
      throw new ApiError(400, 'New password must be different from your current password.');
    }

    if (mode === 'local-test') {
      if (!store.verifyLocalPassword || !store.setLocalPassword || !store.createLocalSession) {
        throw new ApiError(500, 'Local auth adapter unavailable.');
      }
      const ok = await store.verifyLocalPassword(user.uid, body.currentPassword);
      if (!ok) {
        throw new ApiError(400, 'Current password is incorrect.', 'WRONG_CURRENT_PASSWORD');
      }
      await store.setLocalPassword(user.uid, body.newPassword);
      await store.clearMustChangePassword(user.uid);
      const newToken = await store.createLocalSession(user.uid);
      const cookieStore = await cookies();
      cookieStore.set(LOCAL_SESSION_COOKIE, newToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
      });
      await store.createAuditLog({
        actorUid: user.uid,
        actorName: user.name,
        actorRole: user.role,
        action: 'PASSWORD_CHANGED',
        targetType: 'auth',
        targetId: user.uid,
        summary: `${user.name} changed their account password.`,
      });
      return jsonOk({ ok: true, mode: 'local-test' });
    }

    const authEmail = await store.getAuthEmailForUid(user.uid);
    if (!authEmail) {
      throw new ApiError(500, 'Authentication identity missing.');
    }
    const check = await verifyPasswordWithFirebaseRest(authEmail, body.currentPassword);
    if (!check.ok) {
      throw new ApiError(400, 'Current password is incorrect.', 'WRONG_CURRENT_PASSWORD');
    }

    const adminAuth = getAdminAuth();
    await adminAuth.updateUser(user.uid, { password: body.newPassword });
    await adminAuth.revokeRefreshTokens(user.uid);
    await store.clearMustChangePassword(user.uid);
    const customToken = await adminAuth.createCustomToken(user.uid, { role: user.role });

    await store.createAuditLog({
      actorUid: user.uid,
      actorName: user.name,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      targetType: 'auth',
      targetId: user.uid,
      summary: `${user.name} changed their account password.`,
    });

    return jsonOk({ ok: true, mode: 'firebase', customToken });
  } catch (error) {
    return handleApiError(error);
  }
}
