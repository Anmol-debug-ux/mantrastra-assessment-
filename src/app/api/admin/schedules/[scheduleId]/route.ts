import { updateScheduleSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ scheduleId: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { scheduleId } = await context.params;
    const body = updateScheduleSchema.parse(await req.json());
    const store = await getStore();
    const schedule = await store.updateSchedule(scheduleId, body, admin);
    return jsonOk({ schedule });
  } catch (error) {
    return handleApiError(error);
  }
}
