import { requireAdmin } from '@/lib/server/auth';
import { buildAdminOverview } from '@/lib/server/analyticsService';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    const [{ stats, rankings }, notifications, auditLogs] = await Promise.all([
      buildAdminOverview(store),
      store.listNotifications('admin'),
      store.listAuditLogs(15),
    ]);
    return jsonOk({
      stats,
      topTwo: rankings.filter((r) => r.isRecommendedTopTwo),
      notifications,
      auditLogs,
      serverNow: Date.now(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
