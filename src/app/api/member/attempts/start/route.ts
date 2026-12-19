import { z } from 'zod';
import { requireMember } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

const schema = z.object({ scheduleId: z.string().trim().min(1) });

export async function POST(req: Request) {
  try {
    const member = await requireMember(req);
    const body = schema.parse(await req.json());
    const store = await getStore();
    const result = await store.startOrResumeAttempt({
      scheduleId: body.scheduleId,
      member,
    });
    // Guarantee zero answer keys / explanations exist in the returned questions payload
    const sanitizedQuestions = result.questions.map((q) => ({
      id: q.id,
      quizId: q.quizId,
      order: q.order,
      difficulty: q.difficulty,
      topic: q.topic,
      type: q.type,
      prompt: q.prompt,
      codeSnippet: q.codeSnippet,
      options: q.options,
      marks: q.marks,
      active: q.active,
    }));
    return jsonOk({
      attempt: result.attempt,
      questions: sanitizedQuestions,
      responses: result.responses,
      serverNow: result.serverNow,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
