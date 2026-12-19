import { evaluateResultSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { ApiError, handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ resultId: string }> }
) {
  try {
    await requireAdmin(req);
    const { resultId } = await context.params;
    const store = await getStore();
    const result = await store.getResultById(resultId);
    if (!result) throw new ApiError(404, 'Result not found.');
    return jsonOk({ result });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ resultId: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { resultId } = await context.params;
    const body = evaluateResultSchema.parse(await req.json());
    const store = await getStore();
    const result = await store.evaluateResult({ resultId, ...body, actor: admin });
    return jsonOk({ result });
  } catch (error) {
    return handleApiError(error);
  }
}
