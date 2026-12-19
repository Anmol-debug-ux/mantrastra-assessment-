import { getAuthenticatedUser } from '@/lib/server/auth';
import { getBackendMode } from '@/lib/server/firebaseAdmin';
import { handleApiError, jsonOk } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    return jsonOk({
      user,
      mode: getBackendMode(),
      serverNow: Date.now(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
