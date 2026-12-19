import type {
  AdminOverviewStats,
  LiveMonitorRow,
  QuizLibraryItem,
  QuizSubject,
} from '@/types/portal';
import {
  computeRankings,
  deriveScheduleStatus,
} from '@/lib/domain/evaluation';
import { roundTo } from '@/lib/utils';
import type { PortalStore } from './store';

export async function buildQuizLibrary(store: PortalStore): Promise<QuizLibraryItem[]> {
  await store.ensurePrebuiltQuizzesSeeded();
  const [quizzes, attempts, results, schedules] = await Promise.all([
    store.listQuizzes(),
    store.listAttempts(),
    store.listResults(),
    store.listSchedules(),
  ]);
  const now = Date.now();

  return quizzes.map((quiz) => {
    const qAttempts = attempts.filter((a) => a.quizId === quiz.id);
    const submitted = qAttempts.filter(
      (a) => a.status === 'submitted' || a.status === 'expired_submitted'
    );
    const qResults = results.filter((r) => r.quizId === quiz.id);
    const avgScore =
      qResults.length > 0
        ? roundTo(qResults.reduce((s, r) => s + r.score, 0) / qResults.length)
        : null;
    const avgPct =
      qResults.length > 0
        ? roundTo(qResults.reduce((s, r) => s + r.percentage, 0) / qResults.length)
        : null;

    const qSchedules = schedules.filter((s) => s.quizId === quiz.id && s.status !== 'cancelled');
    const derived = qSchedules.map((s) => deriveScheduleStatus(s, now));
    let scheduleStatus: QuizLibraryItem['scheduleStatus'] = 'unscheduled';
    if (derived.includes('live')) scheduleStatus = 'live';
    else if (derived.includes('scheduled') || derived.includes('rescheduled')) scheduleStatus = 'scheduled';
    else if (derived.includes('draft')) scheduleStatus = 'draft';
    else if (derived.includes('completed')) scheduleStatus = 'completed';

    return {
      ...quiz,
      attemptCount: qAttempts.length,
      submittedCount: submitted.length,
      averageScore: avgScore,
      averagePercentage: avgPct,
      scheduleStatus,
      activeScheduleCount: qSchedules.length,
    };
  });
}

export async function buildAdminOverview(store: PortalStore): Promise<{
  stats: AdminOverviewStats;
  rankings: ReturnType<typeof computeRankings>;
}> {
  await store.ensurePrebuiltQuizzesSeeded();
  await store.finalizeExpiredAttempts();

  const [users, quizzes, schedules, attempts, results, settings, recoveryReqs] = await Promise.all([
    store.listUsers(),
    store.listQuizzes(),
    store.listSchedules(),
    store.listAttempts(),
    store.listResults(),
    store.getSettings(),
    store.listRecoveryRequests(),
  ]);

  const now = Date.now();
  const members = users.filter((u) => u.role === 'member');
  const activeAccountsCount = users.filter((u) => u.active).length;

  const derivedSchedules = schedules.map((s) => ({
    ...s,
    derivedStatus: deriveScheduleStatus(s, now),
  }));

  const scheduledQuizIds = new Set(
    derivedSchedules
      .filter((s) => s.derivedStatus === 'scheduled' || s.derivedStatus === 'rescheduled' || s.derivedStatus === 'live')
      .map((s) => s.quizId)
  );
  const liveQuizIds = new Set(
    derivedSchedules.filter((s) => s.derivedStatus === 'live').map((s) => s.quizId)
  );

  const completedAttempts = attempts.filter(
    (a) => a.status === 'submitted' || a.status === 'expired_submitted'
  ).length;
  const absentCount = attempts.filter((a) => a.status === 'absent').length;
  const pendingEvaluations = results.filter((r) => r.evaluationStatus === 'pending').length;
  const resultsAwaitingRelease = results.filter((r) => !r.released).length;

  const avgTeamPerf =
    results.length > 0
      ? roundTo(results.reduce((s, r) => s + r.percentage, 0) / results.length)
      : null;

  const rankings = computeRankings({
    members,
    quizzes,
    results,
    settings,
    scope: 'overall',
  });

  // Highest scoring member (prefer eligible full ranking; fallback to highest completed average clearly labeled)
  const topEligible = rankings.find((r) => r.rank === 1);
  const topFallback =
    topEligible ||
    [...rankings]
      .filter((r) => r.averagePercentage !== null)
      .sort((a, b) => (b.averagePercentage ?? 0) - (a.averagePercentage ?? 0))[0];

  const highestScoringMember = topFallback
    ? {
        name: topFallback.memberName,
        percentage: topFallback.overallWeightedScore ?? topFallback.averagePercentage ?? 0,
        completedQuizzes: topFallback.completedQuizzes,
      }
    : null;

  return {
    stats: {
      totalRegisteredMembers: members.length,
      activeAccountsCount,
      maxActiveAccounts: settings.maxActiveAccounts,
      availableAccountSlots: Math.max(0, settings.maxActiveAccounts - activeAccountsCount),
      totalQuizzesAvailable: quizzes.filter((q) => q.active).length,
      scheduledQuizzes: scheduledQuizIds.size,
      liveQuizzes: liveQuizIds.size,
      completedAttempts,
      pendingEvaluations,
      resultsAwaitingRelease,
      averageTeamPerformance: avgTeamPerf,
      highestScoringMember,
      absentCount,
      pendingRecoveryRequests: recoveryReqs.filter((r) => r.status === 'pending').length,
    },
    rankings,
  };
}

export async function buildLiveMonitorRows(store: PortalStore): Promise<{
  serverNow: number;
  rows: LiveMonitorRow[];
}> {
  await store.finalizeExpiredAttempts();
  const [schedules, users, attempts, quizzes] = await Promise.all([
    store.listSchedules(),
    store.listUsers(),
    store.listAttempts(),
    store.listQuizzes(),
  ]);

  const now = Date.now();
  const userMap = new Map(users.map((u) => [u.uid, u]));
  const quizMap = new Map(quizzes.map((q) => [q.id, q]));
  const rows: LiveMonitorRow[] = [];

  for (const sched of schedules) {
    if (sched.status === 'draft' || sched.status === 'cancelled') continue;
    const quiz = quizMap.get(sched.quizId);

    for (const uid of sched.participantUids) {
      const user = userMap.get(uid);
      if (!user) continue;

      const userAttempts = attempts
        .filter((a) => a.scheduleId === sched.id && a.uid === uid)
        .sort((a, b) => b.version - a.version || b.updatedAt - a.updatedAt);
      const latest = userAttempts[0];

      let status: LiveMonitorRow['status'] = 'not_started';
      if (latest) {
        if (latest.status === 'retake_authorized') status = 'not_started';
        else status = latest.status;
      } else if (now >= sched.endAt) {
        status = 'absent';
      }

      const remainingSeconds =
        latest && latest.status === 'in_progress'
          ? Math.max(0, Math.floor((latest.expiresAt - now) / 1000))
          : null;

      rows.push({
        scheduleId: sched.id,
        scheduleTitle: sched.title,
        quizId: sched.quizId,
        quizTitle: sched.quizTitle,
        quizSubject: sched.quizSubject as QuizSubject,
        scheduleStartAt: sched.startAt,
        scheduleEndAt: sched.endAt,
        uid,
        memberName: user.name,
        username: user.username,
        status,
        attemptId: latest?.id,
        startedAt: latest?.startedAt,
        expiresAt: latest?.expiresAt,
        submittedAt: latest?.submittedAt,
        remainingSeconds,
        answeredCount: latest?.answeredCount ?? 0,
        totalQuestions: latest?.totalQuestions ?? quiz?.questionCount ?? 30,
        markedForReviewCount: latest?.markedForReviewCount ?? 0,
        tabHiddenCount: latest?.tabHiddenCount ?? 0,
        attendanceNote: latest?.attendanceNote,
        updatedAt: latest?.updatedAt,
      });
    }
  }

  // Sort: in_progress first, then not_started, submitted, expired_submitted, absent
  const priority: Record<LiveMonitorRow['status'], number> = {
    in_progress: 0,
    not_started: 1,
    absent: 2,
    submitted: 3,
    expired_submitted: 4,
  };
  rows.sort(
    (a, b) =>
      priority[a.status] - priority[b.status] ||
      b.scheduleStartAt - a.scheduleStartAt ||
      a.memberName.localeCompare(b.memberName)
  );

  return { serverNow: now, rows };
}
