import type {
  AttemptRecord,
  AttemptResponsesDoc,
  DifficultyStat,
  MemberAnalyticsSummary,
  OptionId,
  PortalSettings,
  PublicQuestion,
  QuestionDifficulty,
  QuestionKey,
  QuestionResultDetail,
  QuizDocument,
  QuizSubject,
  RankingRow,
  ResultRecord,
  ScheduleRecord,
  ScheduleStatus,
  TopicStat,
  UserProfile,
} from '@/types/portal';
import { roundTo } from '@/lib/utils';

/**
 * Simple deterministic string hash (FNV-1a 32-bit) for repeatable per-attempt ordering.
 */
function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic PRNG (Mulberry32).
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seedText: string): T[] {
  const arr = [...items];
  const rand = createRng(hashString(seedText));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Authoritative server-side derivation of schedule status from trusted server clock.
 */
export function deriveScheduleStatus(schedule: ScheduleRecord, nowMs: number): ScheduleStatus {
  if (schedule.status === 'draft' || schedule.status === 'cancelled') {
    return schedule.status;
  }
  if (nowMs >= schedule.endAt) {
    return 'completed';
  }
  if (nowMs >= schedule.startAt) {
    return 'live';
  }
  return schedule.isIndividualReschedule ? 'rescheduled' : 'scheduled';
}

/**
 * Build data-grounded strengths, weaknesses, and improvement recommendations.
 * Strictly based on actual quiz response metrics (no psychological/personality claims).
 */
export function generateFeedback(
  topicStats: TopicStat[],
  difficultyStats: DifficultyStat[],
  quizTitle?: string
): { strengths: string[]; weaknesses: string[]; recommendations: string[] } {
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const recommendations: string[] = [];

  const sortedTopics = [...topicStats].sort((a, b) => b.accuracy - a.accuracy);
  const strongTopics = sortedTopics.filter((t) => t.total > 0 && t.accuracy >= 75);
  const weakTopics = [...sortedTopics].reverse().filter((t) => t.total > 0 && t.accuracy < 55);
  const moderateTopics = sortedTopics.filter((t) => t.total > 0 && t.accuracy >= 55 && t.accuracy < 75);

  for (const t of strongTopics.slice(0, 4)) {
    strengths.push(
      `Strong accuracy in ${t.topic} (${t.correct}/${t.total} correct, ${roundTo(t.accuracy)}%).`
    );
  }

  const hardStat = difficultyStats.find((d) => d.difficulty === 'hard');
  if (hardStat && hardStat.total > 0 && hardStat.accuracy >= 70) {
    strengths.push(
      `Solid performance on hard scenario/troubleshooting questions (${hardStat.correct}/${hardStat.total}, ${roundTo(hardStat.accuracy)}%).`
    );
  }

  if (strengths.length === 0 && sortedTopics[0]) {
    strengths.push(
      `Highest relative accuracy observed in ${sortedTopics[0].topic} (${roundTo(sortedTopics[0].accuracy)}%).`
    );
  }

  for (const t of weakTopics.slice(0, 4)) {
    weaknesses.push(
      `Lower accuracy in ${t.topic} (${t.correct}/${t.total} correct, ${roundTo(t.accuracy)}%).`
    );
    recommendations.push(
      `Review ${t.topic} fundamentals and practice targeted troubleshooting scenarios before the competition round.`
    );
  }

  if (weakTopics.length === 0 && moderateTopics.length > 0) {
    for (const t of moderateTopics.slice(0, 3)) {
      recommendations.push(
        `Push ${t.topic} from ${roundTo(t.accuracy)}% toward 85%+ with timed hands-on drills.`
      );
    }
  }

  const totalUnanswered = topicStats.reduce((sum, t) => sum + t.unanswered, 0);
  if (totalUnanswered > 0) {
    weaknesses.push(
      `${totalUnanswered} question${totalUnanswered === 1 ? '' : 's'} remained unanswered at submission.`
    );
    recommendations.push(
      'Improve pacing during timed 30-minute windows: flag tough items early and return for a final pass.'
    );
  }

  if (hardStat && hardStat.total > 0 && hardStat.accuracy < 50) {
    recommendations.push(
      'Prioritize complex multi-step, code interpretation, and real-world troubleshooting questions.'
    );
  }

  if (weaknesses.length === 0) {
    weaknesses.push(
      quizTitle
        ? `No major weak topics detected in ${quizTitle}; focus on consistency and edge-case speed.`
        : 'No major weak topics detected across completed assessments.'
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(
      'Maintain accuracy through periodic timed mock reviews and peer walkthroughs of edge cases.'
    );
  }

  return {
    strengths: strengths.slice(0, 5),
    weaknesses: weaknesses.slice(0, 5),
    recommendations: recommendations.slice(0, 5),
  };
}

/**
 * Evaluates a submitted/expired attempt deterministically using server-only answer keys.
 */
export function evaluateAttemptResponses(params: {
  quiz: QuizDocument;
  questions: PublicQuestion[];
  keys: QuestionKey[];
  responsesDoc: AttemptResponsesDoc;
  attempt: AttemptRecord;
  submittedAt: number;
}): Omit<
  ResultRecord,
  'id' | 'evaluationNotes' | 'evaluationStatus' | 'released' | 'createdAt' | 'updatedAt'
> {
  const { quiz, questions, keys, responsesDoc, attempt, submittedAt } = params;
  const keyMap = new Map(keys.map((k) => [k.questionId, k]));
  const orderedIds =
    attempt.questionOrder.length > 0
      ? attempt.questionOrder
      : questions.map((q) => q.id);
  const questionMap = new Map(questions.map((q) => [q.id, q]));

  const orderedQuestions = orderedIds
    .map((id) => questionMap.get(id))
    .filter((q): q is PublicQuestion => Boolean(q));

  // Include any question missing from questionOrder (defensive)
  for (const q of questions) {
    if (!orderedQuestions.find((oq) => oq.id === q.id)) orderedQuestions.push(q);
  }

  let totalMarks = 0;
  let score = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let totalActiveTime = 0;

  const topicBuckets = new Map<
    string,
    {
      total: number;
      correct: number;
      incorrect: number;
      unanswered: number;
      time: number;
      marksEarned: number;
      totalMarks: number;
    }
  >();
  const diffBuckets = new Map<
    QuestionDifficulty,
    { total: number; correct: number; incorrect: number; unanswered: number; time: number }
  >([
    ['easy', { total: 0, correct: 0, incorrect: 0, unanswered: 0, time: 0 }],
    ['medium', { total: 0, correct: 0, incorrect: 0, unanswered: 0, time: 0 }],
    ['hard', { total: 0, correct: 0, incorrect: 0, unanswered: 0, time: 0 }],
  ]);

  const questionBreakdown: QuestionResultDetail[] = orderedQuestions.map((q, idx) => {
    const key = keyMap.get(q.id);
    if (!key) {
      throw new Error(`Missing answer key for question ${q.id}`);
    }
    const resp = responsesDoc.answers[q.id];
    const selectedOptionId: OptionId | null = resp?.selectedOptionId ?? null;
    const isUnanswered = selectedOptionId === null;
    const isCorrect = !isUnanswered && selectedOptionId === key.correctOptionId;
    const marks = q.marks || key.marks || 1;
    const marksEarned = isCorrect ? marks : 0;
    const activeTimeSeconds = roundTo(Math.max(0, resp?.activeTimeSeconds ?? 0), 1);

    totalMarks += marks;
    score += marksEarned;
    totalActiveTime += activeTimeSeconds;
    if (isUnanswered) unansweredCount += 1;
    else if (isCorrect) correctCount += 1;
    else incorrectCount += 1;

    const tb = topicBuckets.get(q.topic) ?? {
      total: 0,
      correct: 0,
      incorrect: 0,
      unanswered: 0,
      time: 0,
      marksEarned: 0,
      totalMarks: 0,
    };
    tb.total += 1;
    tb.time += activeTimeSeconds;
    tb.marksEarned += marksEarned;
    tb.totalMarks += marks;
    if (isUnanswered) tb.unanswered += 1;
    else if (isCorrect) tb.correct += 1;
    else tb.incorrect += 1;
    topicBuckets.set(q.topic, tb);

    const db = diffBuckets.get(q.difficulty)!;
    db.total += 1;
    db.time += activeTimeSeconds;
    if (isUnanswered) db.unanswered += 1;
    else if (isCorrect) db.correct += 1;
    else db.incorrect += 1;

    return {
      questionId: q.id,
      order: idx + 1,
      prompt: q.prompt,
      ...(q.codeSnippet !== undefined ? { codeSnippet: q.codeSnippet } : {}),
      topic: q.topic,
      difficulty: q.difficulty,
      type: q.type,
      options: q.options,
      selectedOptionId,
      correctOptionId: key.correctOptionId,
      isCorrect,
      isUnanswered,
      marks,
      marksEarned,
      explanation: key.explanation,
      ...(key.referenceUrl !== undefined ? { referenceUrl: key.referenceUrl } : {}),
      activeTimeSeconds,
      markedForReview: Boolean(resp?.markedForReview),
      firstViewedAt: resp?.firstViewedAt ?? null,
      lastInteractionAt: resp?.lastInteractionAt ?? null,
    };
  });

  const topicStats: TopicStat[] = Array.from(topicBuckets.entries())
    .map(([topic, b]) => ({
      topic,
      total: b.total,
      correct: b.correct,
      incorrect: b.incorrect,
      unanswered: b.unanswered,
      accuracy: b.total > 0 ? roundTo((b.correct / b.total) * 100) : 0,
      averageTimeSeconds: b.total > 0 ? roundTo(b.time / b.total) : 0,
      marksEarned: roundTo(b.marksEarned, 2),
      totalMarks: roundTo(b.totalMarks, 2),
    }))
    .sort((a, b) => a.accuracy - b.accuracy || a.topic.localeCompare(b.topic));

  const difficultyStats: DifficultyStat[] = (['easy', 'medium', 'hard'] as QuestionDifficulty[]).map(
    (difficulty) => {
      const b = diffBuckets.get(difficulty)!;
      return {
        difficulty,
        total: b.total,
        correct: b.correct,
        incorrect: b.incorrect,
        unanswered: b.unanswered,
        accuracy: b.total > 0 ? roundTo((b.correct / b.total) * 100) : 0,
        averageTimeSeconds: b.total > 0 ? roundTo(b.time / b.total) : 0,
      };
    }
  );

  const answeredCount = correctCount + incorrectCount;
  const maxAllowedSeconds = quiz.durationMinutes * 60;
  const completionTimeSeconds = Math.min(
    maxAllowedSeconds,
    Math.max(0, Math.round((submittedAt - attempt.startedAt) / 1000))
  );
  const percentage = totalMarks > 0 ? roundTo((score / totalMarks) * 100) : 0;
  const accuracy = answeredCount > 0 ? roundTo((correctCount / answeredCount) * 100) : 0;
  const averageTimePerQuestion =
    orderedQuestions.length > 0 ? roundTo(totalActiveTime / orderedQuestions.length) : 0;

  const { strengths, weaknesses, recommendations } = generateFeedback(
    topicStats,
    difficultyStats,
    quiz.shortTitle
  );

  return {
    attemptId: attempt.id,
    scheduleId: attempt.scheduleId,
    quizId: quiz.id,
    quizTitle: quiz.title,
    quizSubject: quiz.subject,
    uid: attempt.uid,
    memberName: attempt.memberName,
    totalQuestions: orderedQuestions.length,
    totalMarks: roundTo(totalMarks, 2),
    score: roundTo(score, 2),
    percentage,
    accuracy,
    correctCount,
    incorrectCount,
    unansweredCount,
    completionTimeSeconds,
    activeTimeSeconds: roundTo(totalActiveTime, 1),
    averageTimePerQuestion,
    topicStats,
    difficultyStats,
    questionBreakdown,
    strengths,
    weaknesses,
    recommendations,
    submittedAt,
  };
}

/**
 * Aggregates cross-quiz performance analytics for a single member.
 */
export function computeMemberAnalytics(
  member: Pick<UserProfile, 'uid' | 'name' | 'username'>,
  memberResults: ResultRecord[]
): MemberAnalyticsSummary {
  const sortedResults = [...memberResults].sort((a, b) => a.submittedAt - b.submittedAt);

  if (sortedResults.length === 0) {
    return {
      uid: member.uid,
      memberName: member.name,
      username: member.username,
      completedAttempts: 0,
      totalScore: 0,
      totalPossibleMarks: 0,
      averagePercentage: 0,
      averageAccuracy: 0,
      averageCompletionTimeSeconds: 0,
      averageTimePerQuestion: 0,
      topicStats: [],
      difficultyStats: (['easy', 'medium', 'hard'] as QuestionDifficulty[]).map((difficulty) => ({
        difficulty,
        total: 0,
        correct: 0,
        incorrect: 0,
        unanswered: 0,
        accuracy: 0,
        averageTimeSeconds: 0,
      })),
      strongTopics: [],
      weakTopics: [],
      improvingTopics: [],
      timeConsumingQuestions: [],
      tooQuickQuestions: [],
      reviewedQuestionsCount: 0,
      strengths: ['No completed assessments recorded yet.'],
      weaknesses: ['Complete scheduled quizzes to unlock topic diagnostics.'],
      recommendations: ['Take assigned assessments on time to build performance analytics.'],
      trend: [],
    };
  }

  let totalScore = 0;
  let totalPossibleMarks = 0;
  let sumPercentage = 0;
  let sumAccuracy = 0;
  let sumCompletionTime = 0;
  let sumQuestionTime = 0;
  let totalQuestions = 0;
  let reviewedQuestionsCount = 0;

  const topicMap = new Map<
    string,
    {
      total: number;
      correct: number;
      incorrect: number;
      unanswered: number;
      time: number;
      marksEarned: number;
      totalMarks: number;
    }
  >();
  const diffMap = new Map<
    QuestionDifficulty,
    { total: number; correct: number; incorrect: number; unanswered: number; time: number }
  >([
    ['easy', { total: 0, correct: 0, incorrect: 0, unanswered: 0, time: 0 }],
    ['medium', { total: 0, correct: 0, incorrect: 0, unanswered: 0, time: 0 }],
    ['hard', { total: 0, correct: 0, incorrect: 0, unanswered: 0, time: 0 }],
  ]);

  const allQuestionDetails: Array<{
    quizTitle: string;
    prompt: string;
    topic: string;
    activeTimeSeconds: number;
    isCorrect: boolean;
    isUnanswered: boolean;
  }> = [];

  for (const r of sortedResults) {
    totalScore += r.score;
    totalPossibleMarks += r.totalMarks;
    sumPercentage += r.percentage;
    sumAccuracy += r.accuracy;
    sumCompletionTime += r.completionTimeSeconds;

    for (const q of r.questionBreakdown) {
      totalQuestions += 1;
      sumQuestionTime += q.activeTimeSeconds;
      if (q.markedForReview) reviewedQuestionsCount += 1;

      const tb = topicMap.get(q.topic) ?? {
        total: 0,
        correct: 0,
        incorrect: 0,
        unanswered: 0,
        time: 0,
        marksEarned: 0,
        totalMarks: 0,
      };
      tb.total += 1;
      tb.time += q.activeTimeSeconds;
      tb.marksEarned += q.marksEarned;
      tb.totalMarks += q.marks;
      if (q.isUnanswered) tb.unanswered += 1;
      else if (q.isCorrect) tb.correct += 1;
      else tb.incorrect += 1;
      topicMap.set(q.topic, tb);

      const db = diffMap.get(q.difficulty)!;
      db.total += 1;
      db.time += q.activeTimeSeconds;
      if (q.isUnanswered) db.unanswered += 1;
      else if (q.isCorrect) db.correct += 1;
      else db.incorrect += 1;

      allQuestionDetails.push({
        quizTitle: r.quizTitle,
        prompt: q.prompt,
        topic: q.topic,
        activeTimeSeconds: q.activeTimeSeconds,
        isCorrect: q.isCorrect,
        isUnanswered: q.isUnanswered,
      });
    }
  }

  const topicStats: TopicStat[] = Array.from(topicMap.entries())
    .map(([topic, b]) => ({
      topic,
      total: b.total,
      correct: b.correct,
      incorrect: b.incorrect,
      unanswered: b.unanswered,
      accuracy: b.total > 0 ? roundTo((b.correct / b.total) * 100) : 0,
      averageTimeSeconds: b.total > 0 ? roundTo(b.time / b.total) : 0,
      marksEarned: roundTo(b.marksEarned, 2),
      totalMarks: roundTo(b.totalMarks, 2),
    }))
    .sort((a, b) => b.accuracy - a.accuracy || a.topic.localeCompare(b.topic));

  const difficultyStats: DifficultyStat[] = (['easy', 'medium', 'hard'] as QuestionDifficulty[]).map(
    (difficulty) => {
      const b = diffMap.get(difficulty)!;
      return {
        difficulty,
        total: b.total,
        correct: b.correct,
        incorrect: b.incorrect,
        unanswered: b.unanswered,
        accuracy: b.total > 0 ? roundTo((b.correct / b.total) * 100) : 0,
        averageTimeSeconds: b.total > 0 ? roundTo(b.time / b.total) : 0,
      };
    }
  );

  const avgQTime = totalQuestions > 0 ? roundTo(sumQuestionTime / totalQuestions) : 0;
  const strongTopics = topicStats.filter((t) => t.accuracy >= 75);
  const improvingTopics = topicStats.filter((t) => t.accuracy >= 55 && t.accuracy < 75);
  const weakTopics = topicStats.filter((t) => t.accuracy < 55).reverse();

  const timeConsumingQuestions = [...allQuestionDetails]
    .filter((q) => q.activeTimeSeconds > 0)
    .sort((a, b) => b.activeTimeSeconds - a.activeTimeSeconds)
    .slice(0, 6)
    .map(({ quizTitle, prompt, topic, activeTimeSeconds, isCorrect }) => ({
      quizTitle,
      prompt,
      topic,
      activeTimeSeconds,
      isCorrect,
    }));

  const tooQuickQuestions = allQuestionDetails
    .filter((q) => !q.isUnanswered && q.activeTimeSeconds > 0 && q.activeTimeSeconds <= 8)
    .sort((a, b) => a.activeTimeSeconds - b.activeTimeSeconds)
    .slice(0, 6)
    .map(({ quizTitle, prompt, topic, activeTimeSeconds, isCorrect }) => ({
      quizTitle,
      prompt,
      topic,
      activeTimeSeconds,
      isCorrect,
    }));

  const { strengths, weaknesses, recommendations } = generateFeedback(topicStats, difficultyStats);

  return {
    uid: member.uid,
    memberName: member.name,
    username: member.username,
    completedAttempts: sortedResults.length,
    totalScore: roundTo(totalScore, 2),
    totalPossibleMarks: roundTo(totalPossibleMarks, 2),
    averagePercentage: roundTo(sumPercentage / sortedResults.length),
    averageAccuracy: roundTo(sumAccuracy / sortedResults.length),
    averageCompletionTimeSeconds: Math.round(sumCompletionTime / sortedResults.length),
    averageTimePerQuestion: avgQTime,
    topicStats,
    difficultyStats,
    strongTopics,
    weakTopics,
    improvingTopics,
    timeConsumingQuestions,
    tooQuickQuestions,
    reviewedQuestionsCount,
    strengths,
    weaknesses,
    recommendations,
    trend: sortedResults.map((r) => ({
      quizId: r.quizId,
      quizTitle: r.quizTitle,
      shortTitle: r.quizTitle.split(':')[0] || r.quizTitle,
      subject: r.quizSubject,
      percentage: r.percentage,
      accuracy: r.accuracy,
      completionTimeSeconds: r.completionTimeSeconds,
      submittedAt: r.submittedAt,
    })),
  };
}

/**
 * Computes authoritative ranking tables for Overall, Git & GitHub, and Prompt Engineering.
 * Never ranks members with incomplete assessments as if they finished every quiz.
 */
export function computeRankings(params: {
  members: UserProfile[];
  quizzes: QuizDocument[];
  results: ResultRecord[];
  settings: Pick<PortalSettings, 'gitWeight' | 'promptWeight'>;
  scope: 'overall' | QuizSubject;
}): RankingRow[] {
  const { members, quizzes, results, settings, scope } = params;
  const activeQuizzes = quizzes.filter((q) => q.active);
  const gitQuizzes = activeQuizzes.filter((q) => q.subject === 'git');
  const promptQuizzes = activeQuizzes.filter((q) => q.subject === 'prompt');

  const requiredQuizzes =
    scope === 'git' ? gitQuizzes : scope === 'prompt' ? promptQuizzes : activeQuizzes;

  // Use each member's latest result per quizId (in case an admin authorized a retake)
  const latestByMemberQuiz = new Map<string, ResultRecord>();
  for (const r of [...results].sort((a, b) => a.submittedAt - b.submittedAt)) {
    latestByMemberQuiz.set(`${r.uid}::${r.quizId}`, r);
  }

  const rows: RankingRow[] = members
    .filter((m) => m.role === 'member')
    .map((member) => {
      const memberGitResults = gitQuizzes
        .map((q) => latestByMemberQuiz.get(`${member.uid}::${q.id}`))
        .filter((r): r is ResultRecord => Boolean(r));
      const memberPromptResults = promptQuizzes
        .map((q) => latestByMemberQuiz.get(`${member.uid}::${q.id}`))
        .filter((r): r is ResultRecord => Boolean(r));
      const scopedResults =
        scope === 'git'
          ? memberGitResults
          : scope === 'prompt'
            ? memberPromptResults
            : [...memberGitResults, ...memberPromptResults];

      const missingQuizzes = requiredQuizzes
        .filter((q) => !latestByMemberQuiz.has(`${member.uid}::${q.id}`))
        .map((q) => ({ quizId: q.id, quizTitle: q.shortTitle || q.title, subject: q.subject }));

      const eligibleForFullRanking =
        requiredQuizzes.length > 0 && missingQuizzes.length === 0 && member.active;

      const gitAvg =
        memberGitResults.length > 0
          ? roundTo(
              memberGitResults.reduce((s, r) => s + r.percentage, 0) / memberGitResults.length
            )
          : null;
      const promptAvg =
        memberPromptResults.length > 0
          ? roundTo(
              memberPromptResults.reduce((s, r) => s + r.percentage, 0) / memberPromptResults.length
            )
          : null;

      let overallWeightedScore: number | null = null;
      if (scope === 'git') {
        overallWeightedScore = gitAvg;
      } else if (scope === 'prompt') {
        overallWeightedScore = promptAvg;
      } else if (gitAvg !== null && promptAvg !== null) {
        const wGit = settings.gitWeight / 100;
        const wPrompt = settings.promptWeight / 100;
        overallWeightedScore = roundTo(gitAvg * wGit + promptAvg * wPrompt);
      } else if (gitAvg !== null && promptQuizzes.length === 0) {
        overallWeightedScore = gitAvg;
      } else if (promptAvg !== null && gitQuizzes.length === 0) {
        overallWeightedScore = promptAvg;
      }

      const avgPct =
        scopedResults.length > 0
          ? roundTo(scopedResults.reduce((s, r) => s + r.percentage, 0) / scopedResults.length)
          : null;
      const avgAcc =
        scopedResults.length > 0
          ? roundTo(scopedResults.reduce((s, r) => s + r.accuracy, 0) / scopedResults.length)
          : null;
      const avgTime =
        scopedResults.length > 0
          ? Math.round(
              scopedResults.reduce((s, r) => s + r.completionTimeSeconds, 0) / scopedResults.length
            )
          : null;

      // Topic strengths / weaknesses within scope
      const topicAgg = new Map<string, { correct: number; total: number }>();
      for (const r of scopedResults) {
        for (const t of r.topicStats) {
          const prev = topicAgg.get(t.topic) ?? { correct: 0, total: 0 };
          prev.correct += t.correct;
          prev.total += t.total;
          topicAgg.set(t.topic, prev);
        }
      }
      const topicList = Array.from(topicAgg.entries())
        .map(([topic, v]) => ({ topic, acc: v.total > 0 ? v.correct / v.total : 0 }))
        .sort((a, b) => b.acc - a.acc || a.topic.localeCompare(b.topic));

      return {
        uid: member.uid,
        memberName: member.name,
        username: member.username,
        active: member.active,
        rank: null,
        eligibleForFullRanking,
        completedQuizzes: scopedResults.length,
        totalRequiredQuizzes: requiredQuizzes.length,
        gitCompleted: memberGitResults.length,
        gitTotal: gitQuizzes.length,
        promptCompleted: memberPromptResults.length,
        promptTotal: promptQuizzes.length,
        gitAveragePercentage: gitAvg,
        promptAveragePercentage: promptAvg,
        overallWeightedScore,
        averagePercentage: avgPct,
        averageAccuracy: avgAcc,
        averageCompletionTimeSeconds: avgTime,
        strongestTopic: topicList[0]?.topic ?? null,
        weakestTopic: topicList.length > 1 ? topicList[topicList.length - 1].topic : topicList[0]?.topic ?? null,
        missingQuizzes,
        isRecommendedTopTwo: false,
      };
    });

  // Sort eligible members strictly by: 1. weighted score desc, 2. accuracy desc, 3. completion time asc.
  const eligible = rows
    .filter((r) => r.eligibleForFullRanking)
    .sort((a, b) => {
      const scoreDiff = (b.overallWeightedScore ?? 0) - (a.overallWeightedScore ?? 0);
      if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
      const accDiff = (b.averageAccuracy ?? 0) - (a.averageAccuracy ?? 0);
      if (Math.abs(accDiff) > 0.001) return accDiff;
      return (a.averageCompletionTimeSeconds ?? Infinity) - (b.averageCompletionTimeSeconds ?? Infinity);
    });

  eligible.forEach((row, index) => {
    row.rank = index + 1;
    if (scope === 'overall' && index < 2) {
      row.isRecommendedTopTwo = true;
    }
  });

  // Incomplete members sorted by completed count desc, then average percentage desc (NO rank number).
  const incomplete = rows
    .filter((r) => !r.eligibleForFullRanking)
    .sort((a, b) => {
      const compDiff = b.completedQuizzes - a.completedQuizzes;
      if (compDiff !== 0) return compDiff;
      return (b.averagePercentage ?? -1) - (a.averagePercentage ?? -1);
    });

  return [...eligible, ...incomplete];
}
