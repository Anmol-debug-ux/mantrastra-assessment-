import { computeMemberAnalytics } from '@/lib/domain/evaluation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    await store.finalizeExpiredAttempts();
    const [users, results, quizzes] = await Promise.all([
      store.listUsers(),
      store.listResults(),
      store.listQuizzes(),
    ]);
    const members = users.filter((u) => u.role === 'member');
    const memberAnalytics = members.map((m) =>
      computeMemberAnalytics(
        m,
        results.filter((r) => r.uid === m.uid)
      )
    );

    // Aggregate quiz-level summary
    const quizStats = quizzes.map((q) => {
      const qRes = results.filter((r) => r.quizId === q.id);
      return {
        quizId: q.id,
        shortTitle: q.shortTitle,
        subject: q.subject,
        attempts: qRes.length,
        avgPercentage:
          qRes.length > 0
            ? Math.round((qRes.reduce((s, r) => s + r.percentage, 0) / qRes.length) * 10) / 10
            : 0,
        avgTimeMinutes:
          qRes.length > 0
            ? Math.round((qRes.reduce((s, r) => s + r.completionTimeSeconds, 0) / qRes.length / 60) * 10) / 10
            : 0,
      };
    });

    return jsonOk({ memberAnalytics, quizStats, totalResults: results.length });
  } catch (error) {
    return handleApiError(error);
  }
}
