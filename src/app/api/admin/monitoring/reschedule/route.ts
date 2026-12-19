import { rescheduleAttemptSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = rescheduleAttemptSchema.parse(await req.json());
    const store = await getStore();
    const result = await store.rescheduleMemberAttempt({ ...body, actor: admin });
    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
