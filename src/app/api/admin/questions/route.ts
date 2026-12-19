import { createQuestionSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const url = new URL(req.url);
    const quizId = url.searchParams.get('quizId') || undefined;
    const store = await getStore();
    await store.ensurePrebuiltQuizzesSeeded();
    const [questions, quizzes] = await Promise.all([
      store.listAdminQuestions(quizId),
      store.listQuizzes(),
    ]);
    return jsonOk({ questions, quizzes });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = createQuestionSchema.parse(await req.json());
    const store = await getStore();
    const question = await store.createQuestion(
      {
        ...body,
        referenceUrl: body.referenceUrl || undefined,
      },
      admin
    );
    return jsonOk({ question }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
