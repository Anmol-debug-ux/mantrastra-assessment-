import { updateSettingsSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    const [settings, auditLogs] = await Promise.all([
      store.getSettings(),
      store.listAuditLogs(40),
    ]);
    return jsonOk({ settings, auditLogs });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = updateSettingsSchema.parse(await req.json());
    const store = await getStore();
    const settings = await store.updateSettings(body, admin);
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}
