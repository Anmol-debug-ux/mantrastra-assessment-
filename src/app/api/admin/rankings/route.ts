import { computeRankings } from '@/lib/domain/evaluation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    await store.ensurePrebuiltQuizzesSeeded();
    await store.finalizeExpiredAttempts();
    const [users, quizzes, results, settings] = await Promise.all([
      store.listUsers(),
      store.listQuizzes(),
      store.listResults(),
      store.getSettings(),
    ]);
    const members = users.filter((u) => u.role === 'member');
    const overall = computeRankings({ members, quizzes, results, settings, scope: 'overall' });
    const git = computeRankings({ members, quizzes, results, settings, scope: 'git' });
    const prompt = computeRankings({ members, quizzes, results, settings, scope: 'prompt' });

    return jsonOk({
      settings: { gitWeight: settings.gitWeight, promptWeight: settings.promptWeight },
      overall,
      git,
      prompt,
      recommendedTopTwo: overall.filter((r) => r.isRecommendedTopTwo),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
