import { updateMemberSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { uid } = await context.params;
    const body = updateMemberSchema.parse(await req.json());
    const store = await getStore();
    const user = await store.updateMemberAccount({
      uid,
      name: body.name,
      active: body.active,
      contactEmail: body.contactEmail,
      actor: admin,
    });
    return jsonOk({ user });
  } catch (error) {
    return handleApiError(error);
  }
}
