import { getAuthenticatedUser } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(req);
    const { id } = await context.params;
    const store = await getStore();
    await store.markNotificationRead(id, user.uid, user.role === 'admin');
    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
