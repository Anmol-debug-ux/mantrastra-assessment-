import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    await store.finalizeExpiredAttempts();
    const results = await store.listResults();
    return jsonOk({ results });
  } catch (error) {
    return handleApiError(error);
  }
}
