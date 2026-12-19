import { deriveScheduleStatus } from '@/lib/domain/evaluation';
import { requireMember } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';
import type { AttemptRecord, UnreleasedAttemptSummary } from '@/types/portal';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const store = await getStore();
    await store.finalizeExpiredAttempts();

    const [allSchedules, allAttempts, releasedResults, notifications, rescheduleHistory] =
      await Promise.all([
        store.listSchedules(),
        store.listAttempts(),
        store.listResults({ uid: member.uid, releasedOnly: true }),
        store.listNotifications(member.uid),
        store.listRescheduleHistory(member.uid),
      ]);

    const now = Date.now();

    // Only expose non-draft schedules specifically assigned to this member
    const assignedSchedules = allSchedules
      .filter((s) => s.status !== 'draft' && s.participantUids.includes(member.uid))
      .map((s) => {
        const derivedStatus = deriveScheduleStatus(s, now);
        const myAttempts = allAttempts
          .filter((a) => a.scheduleId === s.id && a.uid === member.uid)
          .sort((a, b) => b.version - a.version || b.updatedAt - a.updatedAt);
        const latest: AttemptRecord | undefined = myAttempts[0];
        const releasedRes = latest?.resultId
          ? releasedResults.find((r) => r.id === latest.resultId)
          : undefined;

        let memberAction: 'upcoming' | 'can_start' | 'resume' | 'submitted_hidden' | 'released' | 'missed' | 'cancelled' = 'upcoming';
        if (derivedStatus === 'cancelled') {
          memberAction = 'cancelled';
        } else if (latest?.status === 'in_progress') {
          memberAction = now < latest.expiresAt ? 'resume' : 'submitted_hidden';
        } else if (latest?.status === 'submitted' || latest?.status === 'expired_submitted') {
          memberAction = releasedRes ? 'released' : 'submitted_hidden';
        } else if (latest?.status === 'absent') {
          memberAction = 'missed';
        } else if (now < s.startAt) {
          memberAction = 'upcoming';
        } else if (now >= s.endAt) {
          memberAction = 'missed';
        } else {
          memberAction = 'can_start';
        }

        return {
          ...s,
          status: derivedStatus,
          memberAction,
          activeAttemptId: latest?.status === 'in_progress' ? latest.id : null,
          activeAttemptExpiresAt: latest?.status === 'in_progress' ? latest.expiresAt : null,
          submittedAt: latest?.submittedAt ?? null,
          releasedResultId: releasedRes?.id ?? null,
          answeredCount: latest?.answeredCount ?? 0,
          totalQuestions: latest?.totalQuestions ?? 30,
        };
      });

    // Unreleased submitted attempts contain ZERO score/correctness/ranking data!
    const mySubmittedAttempts = allAttempts.filter(
      (a) =>
        a.uid === member.uid &&
        (a.status === 'submitted' || a.status === 'expired_submitted') &&
        !releasedResults.some((r) => r.attemptId === a.id)
    );

    const unreleased: UnreleasedAttemptSummary[] = mySubmittedAttempts.map((a) => ({
      attemptId: a.id,
      scheduleId: a.scheduleId,
      quizId: a.quizId,
      quizTitle: a.quizTitle,
      quizSubject: a.quizSubject,
      status: a.status,
      submittedAt: a.submittedAt,
      released: false,
      message: 'Results will be announced soon.',
    }));

    return jsonOk({
      member,
      serverNow: now,
      schedules: assignedSchedules,
      releasedResults: releasedResults.map((r) => ({
        id: r.id,
        quizId: r.quizId,
        quizTitle: r.quizTitle,
        quizSubject: r.quizSubject,
        score: r.score,
        totalMarks: r.totalMarks,
        percentage: r.percentage,
        accuracy: r.accuracy,
        correctCount: r.correctCount,
        incorrectCount: r.incorrectCount,
        unansweredCount: r.unansweredCount,
        completionTimeSeconds: r.completionTimeSeconds,
        submittedAt: r.submittedAt,
        releasedAt: r.releasedAt,
      })),
      unreleasedAttempts: unreleased,
      notifications,
      rescheduleHistory,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
