import { updateQuizSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { ApiError, handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ quizId: string }> }
) {
  try {
    await requireAdmin(req);
    const { quizId } = await context.params;
    const store = await getStore();
    await store.ensurePrebuiltQuizzesSeeded();
    const quiz = await store.getQuizById(quizId);
    if (!quiz) throw new ApiError(404, 'Quiz not found.');
    const questions = await store.listAdminQuestions(quizId);
    return jsonOk({ quiz, questions });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ quizId: string }> }
) {
  try {
    const admin = await requireAdmin(req);
    const { quizId } = await context.params;
    const body = updateQuizSchema.parse(await req.json());
    const store = await getStore();
    const quiz = await store.updateQuiz(quizId, body, admin);
    return jsonOk({ quiz });
  } catch (error) {
    return handleApiError(error);
  }
}
