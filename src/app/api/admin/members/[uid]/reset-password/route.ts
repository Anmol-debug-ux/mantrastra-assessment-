import { generateTempPassword } from '@/lib/utils';
import { resetMemberPasswordSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { uid } = await context.params;
    const raw = await req.json().catch(() => ({}));
    const body = resetMemberPasswordSchema.parse(raw);
    const store = await getStore();
    const tempPassword = body.newPassword?.trim() || generateTempPassword(14);
    await store.resetMemberPassword({
      uid,
      newPassword: tempPassword,
      mustChangePassword: body.mustChangePassword ?? true,
      actor: admin,
    });
    return jsonOk({ ok: true, temporaryPassword: tempPassword });
  } catch (error) {
    return handleApiError(error);
  }
}
