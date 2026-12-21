import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PREBUILT_QUIZ_BUNDLES, ALL_PREBUILT_QUESTIONS } from '../src/data/quizzes';
import {
  computeMemberAnalytics,
  computeRankings,
  deriveScheduleStatus,
  evaluateAttemptResponses,
  seededShuffle,
} from '../src/lib/domain/evaluation';
import { generateTempPassword, normalizeUsername, usernameDocKey } from '../src/lib/utils';
import { createScheduleSchema, loginSchema, updateSettingsSchema } from '../src/lib/validation';
import type { AttemptRecord, QuizDocument, ResultRecord, ScheduleRecord, UserProfile } from '../src/types/portal';

describe('Prebuilt 6-Quiz Question Bank Integrity', () => {
  it('contains exactly 6 quizzes (3 Git & GitHub, 3 Prompt Engineering) with 30 questions each', () => {
    assert.equal(PREBUILT_QUIZ_BUNDLES.length, 6);
    assert.equal(
      PREBUILT_QUIZ_BUNDLES.filter((b) => b.quiz.subject === 'git').length,
      3
    );
    assert.equal(
      PREBUILT_QUIZ_BUNDLES.filter((b) => b.quiz.subject === 'prompt').length,
      3
    );
    assert.equal(ALL_PREBUILT_QUESTIONS.length, 180);

    for (const bundle of PREBUILT_QUIZ_BUNDLES) {
      assert.equal(bundle.quiz.durationMinutes, 30, `${bundle.quiz.id} must be 30 min`);
      assert.equal(bundle.quiz.questionCount, 30, `${bundle.quiz.id} questionCount must be 30`);
      assert.equal(bundle.quiz.totalMarks, 30, `${bundle.quiz.id} totalMarks must be 30`);
      assert.equal(bundle.questions.length, 30, `${bundle.quiz.id} must have 30 questions`);

      const easy = bundle.questions.filter((q) => q.difficulty === 'easy').length;
      const medium = bundle.questions.filter((q) => q.difficulty === 'medium').length;
      const hard = bundle.questions.filter((q) => q.difficulty === 'hard').length;
      assert.equal(easy, 10, `${bundle.quiz.id} must have 10 easy questions`);
      assert.equal(medium, 12, `${bundle.quiz.id} must have 12 medium questions`);
      assert.equal(hard, 8, `${bundle.quiz.id} must have 8 hard questions`);
    }
  });

  it('has unique IDs, zero repeated question prompts across all 6 quizzes, 4 unique options, valid keys, and balanced answer distribution', () => {
    const ids = new Set<string>();
    const prompts = new Set<string>();
    const keyCounts = { a: 0, b: 0, c: 0, d: 0 };

    for (const q of ALL_PREBUILT_QUESTIONS) {
      assert.ok(!ids.has(q.id), `Duplicate question ID: ${q.id}`);
      ids.add(q.id);

      const normPrompt = q.prompt.toLowerCase().replace(/\s+/g, ' ').trim();
      assert.ok(!prompts.has(normPrompt), `Duplicate question prompt found: ${q.id}`);
      prompts.add(normPrompt);

      assert.equal(q.options.length, 4, `${q.id} must have 4 options`);
      const optIds = new Set(q.options.map((o) => o.id));
      assert.deepEqual([...optIds].sort(), ['a', 'b', 'c', 'd']);
      assert.ok(optIds.has(q.correctOptionId), `${q.id} correctOptionId invalid`);
      assert.ok(q.explanation.length >= 20, `${q.id} explanation too short`);
      assert.ok(q.marks === 1, `${q.id} default mark must be 1`);
      keyCounts[q.correctOptionId] += 1;
    }

    // Ensure answer letters aren't heavily skewed (each between 30 and 60 out of 180)
    for (const letter of ['a', 'b', 'c', 'd'] as const) {
      assert.ok(
        keyCounts[letter] >= 30 && keyCounts[letter] <= 60,
        `Answer distribution skewed: ${JSON.stringify(keyCounts)}`
      );
    }
  });
});

describe('Domain Logic: Shuffle, Grading, Analytics & Rankings', () => {
  it('seededShuffle is deterministic for the same seed and differs across seeds', () => {
    const items = Array.from({ length: 30 }, (_, i) => `q${i}`);
    const run1 = seededShuffle(items, 'att_1:user_amit');
    const run2 = seededShuffle(items, 'att_1:user_amit');
    const other = seededShuffle(items, 'att_2:user_janvi');
    assert.deepEqual(run1, run2);
    assert.notDeepEqual(run1, other);
    assert.equal(new Set(run1).size, 30);
  });

  it('evaluates objective responses accurately and clamps completion time', () => {
    const bundle = PREBUILT_QUIZ_BUNDLES[0];
    const now = Date.now();
    const quiz: QuizDocument = { ...bundle.quiz, createdAt: now, updatedAt: now };
    const publicQs = bundle.questions.map((q) => ({
      id: q.id,
      quizId: q.quizId,
      order: q.order,
      difficulty: q.difficulty,
      topic: q.topic,
      type: q.type,
      prompt: q.prompt,
      options: q.options,
      marks: q.marks,
      active: true,
    }));
    const keys = bundle.questions.map((q) => ({
      questionId: q.id,
      quizId: q.quizId,
      correctOptionId: q.correctOptionId,
      explanation: q.explanation,
      topic: q.topic,
      difficulty: q.difficulty,
      marks: q.marks,
    }));

    const answers: Record<string, {
      questionId: string;
      selectedOptionId: 'a' | 'b' | 'c' | 'd' | null;
      markedForReview: boolean;
      firstViewedAt: number;
      lastInteractionAt: number;
      activeTimeSeconds: number;
      visitCount: number;
      updatedAt: number;
    }> = {};
    // 20 correct, 5 incorrect, 5 unanswered
    bundle.questions.forEach((q, idx) => {
      const wrong = q.correctOptionId === 'a' ? 'b' : 'a';
      answers[q.id] = {
        questionId: q.id,
        selectedOptionId: idx < 20 ? q.correctOptionId : idx < 25 ? wrong : null,
        markedForReview: idx === 2,
        firstViewedAt: now,
        lastInteractionAt: now + 5000,
        activeTimeSeconds: idx === 0 ? 120 : 12,
        visitCount: 1,
        updatedAt: now + 5000,
      };
    });

    const attempt: AttemptRecord = {
      id: 'att_test',
      scheduleId: 'sch_test',
      quizId: quiz.id,
      quizTitle: quiz.title,
      quizSubject: quiz.subject,
      uid: 'u1',
      memberName: 'Amit Che',
      status: 'in_progress',
      startedAt: now,
      expiresAt: now + 1800 * 1000,
      totalDurationSeconds: 0,
      activeTimeSeconds: 0,
      questionOrder: bundle.questions.map((q) => q.id),
      optionOrders: {},
      totalQuestions: 30,
      answeredCount: 25,
      markedForReviewCount: 1,
      currentQuestionIndex: 0,
      tabHiddenCount: 0,
      isRetake: false,
      version: 1,
      updatedAt: now,
    };

    // Submitted 200 seconds late (should clamp to 1800s max!)
    const evaluated = evaluateAttemptResponses({
      quiz,
      questions: publicQs,
      keys,
      responsesDoc: { attemptId: 'att_test', uid: 'u1', answers, updatedAt: now },
      attempt,
      submittedAt: now + 2000 * 1000,
    });

    assert.equal(evaluated.score, 20);
    assert.equal(evaluated.correctCount, 20);
    assert.equal(evaluated.incorrectCount, 5);
    assert.equal(evaluated.unansweredCount, 5);
    assert.equal(evaluated.percentage, 66.7);
    assert.equal(evaluated.accuracy, 80);
    assert.equal(evaluated.completionTimeSeconds, 1800);
    assert.ok(evaluated.strengths.length > 0);
    assert.ok(evaluated.weaknesses.length > 0);
    assert.ok(evaluated.recommendations.length > 0);

    // Ensure zero `undefined` values exist anywhere (Cloud Firestore rejects undefined)
    function assertNoUndefined(val: unknown, trail = 'root') {
      assert.notEqual(val, undefined, `Unexpected undefined at ${trail}`);
      if (Array.isArray(val)) {
        val.forEach((item, i) => assertNoUndefined(item, `${trail}[${i}]`));
      } else if (val && typeof val === 'object') {
        for (const [k, v] of Object.entries(val)) {
          assertNoUndefined(v, `${trail}.${k}`);
        }
      }
    }
    assertNoUndefined(evaluated);

    const analytics = computeMemberAnalytics(
      { uid: 'u1', name: 'Amit Che', username: 'amit che' },
      [
        {
          ...evaluated,
          id: 'res_1',
          evaluationNotes: '',
          evaluationStatus: 'approved',
          released: true,
          createdAt: now,
          updatedAt: now,
        },
      ]
    );
    assert.equal(analytics.completedAttempts, 1);
    assert.equal(analytics.reviewedQuestionsCount, 1);
  });

  it('ranks only eligible members with tie-breakers and keeps incomplete members unranked', () => {
    const now = Date.now();
    const members: UserProfile[] = [
      { uid: 'm1', name: 'Amit', username: 'amit', usernameNormalized: 'amit', role: 'member', active: true, slotNumber: 2, mustChangePassword: false, createdAt: now, updatedAt: now },
      { uid: 'm2', name: 'Janvi', username: 'janvi', usernameNormalized: 'janvi', role: 'member', active: true, slotNumber: 3, mustChangePassword: false, createdAt: now, updatedAt: now },
      { uid: 'm3', name: 'Slot4', username: 'slot4', usernameNormalized: 'slot4', role: 'member', active: true, slotNumber: 4, mustChangePassword: false, createdAt: now, updatedAt: now },
    ];
    const quizzes: QuizDocument[] = PREBUILT_QUIZ_BUNDLES.map((b) => ({
      ...b.quiz,
      createdAt: now,
      updatedAt: now,
    }));

    function makeRes(uid: string, name: string, quiz: QuizDocument, pct: number, acc: number, time: number): ResultRecord {
      return {
        id: `${uid}_${quiz.id}`,
        attemptId: `att_${uid}_${quiz.id}`,
        scheduleId: 's',
        quizId: quiz.id,
        quizTitle: quiz.title,
        quizSubject: quiz.subject,
        uid,
        memberName: name,
        totalQuestions: 30,
        totalMarks: 30,
        score: Math.round((pct / 100) * 30),
        percentage: pct,
        accuracy: acc,
        correctCount: 0,
        incorrectCount: 0,
        unansweredCount: 0,
        completionTimeSeconds: time,
        activeTimeSeconds: time,
        averageTimePerQuestion: time / 30,
        topicStats: [{ topic: 'Core', total: 10, correct: pct >= 80 ? 9 : 6, incorrect: 1, unanswered: 0, accuracy: pct, averageTimeSeconds: 20, marksEarned: 9, totalMarks: 10 }],
        difficultyStats: [],
        questionBreakdown: [],
        strengths: [],
        weaknesses: [],
        recommendations: [],
        evaluationNotes: '',
        evaluationStatus: 'approved',
        released: true,
        submittedAt: now,
        createdAt: now,
        updatedAt: now,
      };
    }

    const results: ResultRecord[] = [
      // m1: all 6 done, 85% avg, 90% accuracy, 1400s
      ...quizzes.map((q) => makeRes('m1', 'Amit', q, 85, 90, 1400)),
      // m2: all 6 done, 85% avg, 90% accuracy, 1100s (faster tie-breaker -> Rank #1!)
      ...quizzes.map((q) => makeRes('m2', 'Janvi', q, 85, 90, 1100)),
      // m3: only 1 quiz done at 100% -> MUST NOT outrank or receive rank #!
      makeRes('m3', 'Slot4', quizzes[0], 100, 100, 500),
    ];

    const rankings = computeRankings({
      members,
      quizzes,
      results,
      settings: { gitWeight: 50, promptWeight: 50 },
      scope: 'overall',
    });

    assert.equal(rankings[0].uid, 'm2');
    assert.equal(rankings[0].rank, 1);
    assert.equal(rankings[0].isRecommendedTopTwo, true);
    assert.equal(rankings[1].uid, 'm1');
    assert.equal(rankings[1].rank, 2);
    assert.equal(rankings[1].isRecommendedTopTwo, true);
    assert.equal(rankings[2].uid, 'm3');
    assert.equal(rankings[2].rank, null);
    assert.equal(rankings[2].eligibleForFullRanking, false);
    assert.equal(rankings[2].missingQuizzes.length, 5);
    assert.equal(rankings[2].isRecommendedTopTwo, false);
  });

  it('derives schedule status accurately from server clock', () => {
    const base: ScheduleRecord = {
      id: 's1',
      quizId: 'git-quiz-01',
      quizTitle: 'Git 1',
      quizSubject: 'git',
      title: 'Round 1',
      participantUids: ['m1'],
      startAt: 1000,
      endAt: 5000,
      durationMinutes: 30,
      status: 'scheduled',
      createdBy: 'Anmol',
      createdAt: 0,
      updatedAt: 0,
    };
    assert.equal(deriveScheduleStatus({ ...base, status: 'draft' }, 2000), 'draft');
    assert.equal(deriveScheduleStatus({ ...base, status: 'cancelled' }, 2000), 'cancelled');
    assert.equal(deriveScheduleStatus(base, 500), 'scheduled');
    assert.equal(deriveScheduleStatus({ ...base, isIndividualReschedule: true }, 500), 'rescheduled');
    assert.equal(deriveScheduleStatus(base, 2000), 'live');
    assert.equal(deriveScheduleStatus(base, 5000), 'completed');
  });
});

describe('Security, Validation & Utilities', () => {
  it('normalizes usernames consistently and generates strong temporary passwords', () => {
    assert.equal(normalizeUsername('  Anmol   Che '), 'anmol che');
    assert.equal(usernameDocKey('  Anmol   Che '), 'anmol_che');
    const pw = generateTempPassword(14);
    assert.equal(pw.length, 14);
    assert.match(pw, /[A-Z]/);
    assert.match(pw, /[a-z]/);
    assert.match(pw, /[0-9]/);
  });

  it('validates Zod schemas properly', () => {
    assert.equal(loginSchema.safeParse({ username: 'a', password: 'x', loginMode: 'admin' }).success, false);
    assert.equal(
      createScheduleSchema.safeParse({
        quizId: 'git-quiz-01',
        title: 'Test',
        participantUids: ['u1'],
        startAt: 5000,
        endAt: 4000,
      }).success,
      false
    );
    assert.equal(updateSettingsSchema.safeParse({ gitWeight: 60, promptWeight: 50 }).success, false);
    assert.equal(updateSettingsSchema.safeParse({ gitWeight: 60, promptWeight: 40 }).success, true);
  });

  it('enforces zero-leak Firestore rules invariants', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf8');
    assert.match(rules, /match \/questionKeys\/\{questionId\}[\s\S]*?allow read, write: if false;/);
    assert.match(rules, /match \/usernames\/\{normalizedUsername\}[\s\S]*?allow read, write: if false;/);
    assert.match(rules, /match \/userAuthMeta\/\{uid\}[\s\S]*?allow read, write: if false;/);
    assert.match(rules, /resource\.data\.released == true/);
    assert.match(rules, /resource\.data\.uid == request\.auth\.uid/);
    assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  });
});
