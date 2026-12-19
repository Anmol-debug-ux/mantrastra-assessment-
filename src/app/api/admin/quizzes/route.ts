import { requireAdmin } from '@/lib/server/auth';
import { buildQuizLibrary } from '@/lib/server/analyticsService';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    const quizzes = await buildQuizLibrary(store);
    return jsonOk({ quizzes });
  } catch (error) {
    return handleApiError(error);
  }
}
