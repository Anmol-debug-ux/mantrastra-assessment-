import { createScheduleSchema } from '@/lib/validation';
import { deriveScheduleStatus } from '@/lib/domain/evaluation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    await store.ensurePrebuiltQuizzesSeeded();
    const [schedules, quizzes, users, history] = await Promise.all([
      store.listSchedules(),
      store.listQuizzes(),
      store.listUsers(),
      store.listRescheduleHistory(),
    ]);
    const now = Date.now();
    return jsonOk({
      schedules: schedules.map((s) => ({ ...s, status: deriveScheduleStatus(s, now) })),
      quizzes,
      members: users.filter((u) => u.role === 'member'),
      rescheduleHistory: history,
      serverNow: now,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = createScheduleSchema.parse(await req.json());
    const store = await getStore();
    const schedule = await store.createSchedule({ ...body, actor: admin });
    return jsonOk({ schedule }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
