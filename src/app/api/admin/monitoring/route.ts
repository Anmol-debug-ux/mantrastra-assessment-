import { requireAdmin } from '@/lib/server/auth';
import { buildLiveMonitorRows } from '@/lib/server/analyticsService';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    const [data, history] = await Promise.all([
      buildLiveMonitorRows(store),
      store.listRescheduleHistory(),
    ]);
    return jsonOk({
      ...data,
      rescheduleHistory: history,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
