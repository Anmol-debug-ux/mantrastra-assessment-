import { saveResponseSchema } from '@/lib/validation';
import { requireMember } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const member = await requireMember(req);
    const { attemptId } = await context.params;
    const body = saveResponseSchema.parse(await req.json());
    const store = await getStore();
    const out = await store.saveAttemptResponses({
      attemptId,
      member,
      input: body,
    });
    return jsonOk(out);
  } catch (error) {
    return handleApiError(error);
  }
}
