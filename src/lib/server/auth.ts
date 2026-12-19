import { cookies } from 'next/headers';
import type { UserProfile } from '@/types/portal';
import { getAdminAuth, getBackendMode } from './firebaseAdmin';
import { ApiError } from './http';
import { getStore } from './store';

export const LOCAL_SESSION_COOKIE = 'mantrastra_local_session';

export async function getAuthenticatedUser(req: Request): Promise<UserProfile> {
  const mode = getBackendMode();
  if (mode === 'unconfigured') {
    throw new ApiError(
      503,
      'Firebase backend is not configured. Add required environment variables.',
      'BACKEND_UNCONFIGURED'
    );
  }

  const store = await getStore();

  if (mode === 'local-test') {
    const cookieStore = await cookies();
    const token =
      cookieStore.get(LOCAL_SESSION_COOKIE)?.value ||
      extractBearerToken(req);
    if (!token || !store.verifyLocalSession) {
      throw new ApiError(401, 'Authentication required.', 'UNAUTHENTICATED');
    }
    const uid = await store.verifyLocalSession(token);
    if (!uid) {
      throw new ApiError(401, 'Session expired. Please sign in again.', 'SESSION_EXPIRED');
    }
    const user = await store.getUserByUid(uid);
    if (!user || !user.active) {
      throw new ApiError(403, 'Account is deactivated or unavailable.', 'ACCOUNT_INACTIVE');
    }
    return user;
  }

  // Production Firebase mode: strictly verify Firebase ID token + revocation + Firestore profile
  const idToken = extractBearerToken(req);
  if (!idToken) {
    throw new ApiError(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  let decodedUid: string;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken, true);
    decodedUid = decoded.uid;
  } catch {
    throw new ApiError(401, 'Invalid or expired authentication session.', 'INVALID_TOKEN');
  }

  const user = await store.getUserByUid(decodedUid);
  if (!user) {
    throw new ApiError(403, 'Account profile not provisioned.', 'PROFILE_NOT_FOUND');
  }
  if (!user.active) {
    throw new ApiError(403, 'This account has been deactivated by the team leader.', 'ACCOUNT_INACTIVE');
  }
  return user;
}

export async function requireAdmin(req: Request): Promise<UserProfile> {
  const user = await getAuthenticatedUser(req);
  if (user.role !== 'admin') {
    throw new ApiError(403, 'Administrator access required.', 'FORBIDDEN_ADMIN_ONLY');
  }
  return user;
}

export async function requireMember(req: Request): Promise<UserProfile> {
  const user = await getAuthenticatedUser(req);
  if (user.role !== 'member') {
    throw new ApiError(403, 'Team member access required for this action.', 'FORBIDDEN_MEMBER_ONLY');
  }
  return user;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (!auth) return null;
  const [scheme, token] = auth.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}
