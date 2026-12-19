import { cookies } from 'next/headers';
import { LOCAL_SESSION_COOKIE } from '@/lib/server/auth';
import { getBackendMode } from '@/lib/server/firebaseAdmin';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    if (getBackendMode() === 'local-test') {
      const cookieStore = await cookies();
      const token = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
      if (token) {
        const store = await getStore();
        if (store.revokeLocalSession) await store.revokeLocalSession(token);
      }
      cookieStore.delete(LOCAL_SESSION_COOKIE);
    }
    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
