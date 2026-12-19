import { z } from 'zod';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

const schema = z.object({ status: z.enum(['resolved', 'dismissed']) });

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = schema.parse(await req.json());
    const store = await getStore();
    await store.resolveRecoveryRequest({ id, status: body.status, actor: admin });
    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
