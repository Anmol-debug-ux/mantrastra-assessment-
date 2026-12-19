import { requireMember } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const member = await requireMember(req);
    const { attemptId } = await context.params;
    const store = await getStore();
    const result = await store.submitAttempt({ attemptId, member });
    // Strictly hide score, answers, ranking, and explanations on submission
    return jsonOk({
      submitted: true,
      attemptId: result.attempt.id,
      status: result.attempt.status,
      submittedAt: result.attempt.submittedAt,
      serverNow: result.serverNow,
      headline: 'QUIZ SUBMITTED SUCCESSFULLY',
      message: result.message,
      note: 'Your performance is currently under evaluation by the team leader.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
