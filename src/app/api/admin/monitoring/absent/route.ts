import { markAbsentSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = markAbsentSchema.parse(await req.json());
    const store = await getStore();
    await store.markMemberAbsent({ ...body, actor: admin });
    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
