import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ quizId: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { quizId } = await context.params;
    const store = await getStore();
    const quiz = await store.duplicateQuiz(quizId, admin);
    return jsonOk({ quiz }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
