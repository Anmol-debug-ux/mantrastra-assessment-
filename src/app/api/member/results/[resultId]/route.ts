import { requireMember } from '@/lib/server/auth';
import { ApiError, handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ resultId: string }> }
) {
  try {
    const member = await requireMember(req);
    const { resultId } = await context.params;
    const store = await getStore();
    const result = await store.getResultById(resultId);
    if (!result) {
      throw new ApiError(404, 'Result not found.', 'NOT_FOUND');
    }
    // Critical security enforcement: owner check AND release check!
    if (result.uid !== member.uid) {
      throw new ApiError(403, 'You are not authorized to access another member’s performance report.', 'FORBIDDEN');
    }
    if (!result.released) {
      throw new ApiError(403, 'Results will be announced soon.', 'RESULT_NOT_RELEASED');
    }
    return jsonOk({ result });
  } catch (error) {
    return handleApiError(error);
  }
}
