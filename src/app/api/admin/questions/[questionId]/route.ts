import { updateQuestionSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ questionId: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { questionId } = await context.params;
    const body = updateQuestionSchema.parse(await req.json());
    const store = await getStore();
    const question = await store.updateQuestion(
      questionId,
      { ...body, referenceUrl: body.referenceUrl || undefined },
      admin
    );
    return jsonOk({ question });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ questionId: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { questionId } = await context.params;
    const store = await getStore();
    await store.deleteQuestion(questionId, admin);
    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
