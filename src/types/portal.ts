export type UserRole = 'admin' | 'member';

export type QuizSubject = 'git' | 'prompt';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export type QuestionType = 'mcq' | 'scenario' | 'code' | 'troubleshooting';

export type ScheduleStatus =
  | 'draft'
  | 'scheduled'
  | 'live'
  | 'completed'
  | 'rescheduled'
  | 'cancelled';

export type AttemptStatus =
  | 'in_progress'
  | 'submitted'
  | 'expired_submitted'
  | 'absent'
  | 'retake_authorized';

export type EvaluationStatus = 'pending' | 'evaluated' | 'approved';

export type OptionId = 'a' | 'b' | 'c' | 'd';

export interface QuestionOption {
  id: OptionId;
  text: string;
}

/**
 * Exam-safe question payload. NEVER includes correctOptionId or explanation.
 */
export interface PublicQuestion {
  id: string;
  quizId: string;
  order: number;
  difficulty: QuestionDifficulty;
  topic: string;
  type: QuestionType;
  prompt: string;
  codeSnippet?: string;
  options: QuestionOption[];
  marks: number;
  active: boolean;
}

/**
 * Server-only answer key document. Firestore denies ALL client reads/writes.
 */
export interface QuestionKey {
  questionId: string;
  quizId: string;
  correctOptionId: OptionId;
  explanation: string;
  referenceUrl?: string;
  topic: string;
  difficulty: QuestionDifficulty;
  marks: number;
}

/**
 * Admin-only merged view of a question and its answer key.
 */
export interface AdminQuestion extends PublicQuestion {
  correctOptionId: OptionId;
  explanation: string;
  referenceUrl?: string;
}

export interface QuizDocument {
  id: string;
  slug: string;
  code: string;
  title: string;
  shortTitle: string;
  subject: QuizSubject;
  difficulty: 'Foundations' | 'Intermediate' | 'Advanced';
  description: string;
  topics: string[];
  questionCount: number;
  totalMarks: number;
  durationMinutes: number;
  active: boolean;
  isPrebuilt: boolean;
  order: number;
  referenceLinks: Array<{ label: string; url: string }>;
  createdAt: number;
  updatedAt: number;
}

export interface QuizLibraryItem extends QuizDocument {
  attemptCount: number;
  submittedCount: number;
  averageScore: number | null;
  averagePercentage: number | null;
  scheduleStatus: ScheduleStatus | 'unscheduled';
  activeScheduleCount: number;
}

export interface UserProfile {
  uid: string;
  name: string;
  username: string;
  usernameNormalized: string;
  role: UserRole;
  active: boolean;
  slotNumber: number;
  mustChangePassword: boolean;
  contactEmail?: string;
  createdAt: number;
  updatedAt: number;
  lastLoginAt?: number;
}

export interface ScheduleRecord {
  id: string;
  quizId: string;
  quizTitle: string;
  quizSubject: QuizSubject;
  title: string;
  instructions?: string;
  participantUids: string[];
  participantNames?: Record<string, string>;
  startAt: number;
  endAt: number;
  durationMinutes: number;
  status: ScheduleStatus;
  isIndividualReschedule?: boolean;
  parentScheduleId?: string;
  targetUid?: string;
  reason?: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  publishedAt?: number;
}

export interface QuestionResponseState {
  questionId: string;
  selectedOptionId: OptionId | null;
  markedForReview: boolean;
  firstViewedAt: number | null;
  lastInteractionAt: number | null;
  activeTimeSeconds: number;
  visitCount: number;
  updatedAt: number;
}

export interface AttemptRecord {
  id: string;
  scheduleId: string;
  quizId: string;
  quizTitle: string;
  quizSubject: QuizSubject;
  uid: string;
  memberName: string;
  status: AttemptStatus;
  startedAt: number;
  expiresAt: number;
  submittedAt?: number;
  totalDurationSeconds: number;
  activeTimeSeconds: number;
  questionOrder: string[];
  optionOrders: Record<string, OptionId[]>;
  totalQuestions: number;
  answeredCount: number;
  markedForReviewCount: number;
  currentQuestionIndex: number;
  tabHiddenCount: number;
  isRetake: boolean;
  retakeAuthorizedBy?: string;
  version: number;
  evaluationStatus?: EvaluationStatus;
  resultId?: string;
  released?: boolean;
  updatedAt: number;
  attendanceNote?: string;
}

export interface AttemptResponsesDoc {
  attemptId: string;
  uid: string;
  answers: Record<string, QuestionResponseState>;
  updatedAt: number;
}

export interface TopicStat {
  topic: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracy: number;
  averageTimeSeconds: number;
  marksEarned: number;
  totalMarks: number;
}

export interface DifficultyStat {
  difficulty: QuestionDifficulty;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracy: number;
  averageTimeSeconds: number;
}

export interface QuestionResultDetail {
  questionId: string;
  order: number;
  prompt: string;
  codeSnippet?: string;
  topic: string;
  difficulty: QuestionDifficulty;
  type: QuestionType;
  options: QuestionOption[];
  selectedOptionId: OptionId | null;
  correctOptionId: OptionId;
  isCorrect: boolean;
  isUnanswered: boolean;
  marks: number;
  marksEarned: number;
  explanation: string;
  referenceUrl?: string;
  activeTimeSeconds: number;
  markedForReview: boolean;
  firstViewedAt: number | null;
  lastInteractionAt: number | null;
}

export interface ResultRecord {
  id: string;
  attemptId: string;
  scheduleId: string;
  quizId: string;
  quizTitle: string;
  quizSubject: QuizSubject;
  uid: string;
  memberName: string;
  totalQuestions: number;
  totalMarks: number;
  score: number;
  percentage: number;
  accuracy: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  completionTimeSeconds: number;
  activeTimeSeconds: number;
  averageTimePerQuestion: number;
  topicStats: TopicStat[];
  difficultyStats: DifficultyStat[];
  questionBreakdown: QuestionResultDetail[];
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  evaluationNotes: string;
  evaluationStatus: EvaluationStatus;
  released: boolean;
  releasedAt?: number;
  releasedBy?: string;
  evaluatedAt?: number;
  evaluatedBy?: string;
  submittedAt: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * Member-safe result view before release (NO scores, answers, or rankings).
 */
export interface UnreleasedAttemptSummary {
  attemptId: string;
  scheduleId: string;
  quizId: string;
  quizTitle: string;
  quizSubject: QuizSubject;
  status: AttemptStatus;
  submittedAt?: number;
  released: false;
  message: string;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string; // specific uid or 'admin'
  type:
    | 'schedule_published'
    | 'schedule_updated'
    | 'schedule_cancelled'
    | 'attempt_rescheduled'
    | 'retake_authorized'
    | 'result_released'
    | 'attempt_submitted'
    | 'recovery_request'
    | 'account_notice';
  title: string;
  message: string;
  scheduleId?: string;
  quizId?: string;
  resultId?: string;
  read: boolean;
  createdAt: number;
}

export interface RescheduleHistoryRecord {
  id: string;
  originalScheduleId: string;
  newScheduleId: string;
  quizId: string;
  quizTitle: string;
  uid: string;
  memberName: string;
  previousStartAt: number;
  previousEndAt: number;
  newStartAt: number;
  newEndAt: number;
  reason: string;
  attendanceNote: string;
  originalAttemptId?: string;
  createdBy: string;
  createdAt: number;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType:
    | 'user'
    | 'quiz'
    | 'question'
    | 'schedule'
    | 'attempt'
    | 'result'
    | 'settings'
    | 'auth';
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
}

export interface PortalSettings {
  portalName: string;
  maxActiveAccounts: number;
  gitWeight: number;
  promptWeight: number;
  updatedAt: number;
  updatedBy: string;
}

export interface PasswordRecoveryRequest {
  id: string;
  usernameInput: string;
  matchedUid?: string;
  matchedName?: string;
  note?: string;
  status: 'pending' | 'resolved' | 'dismissed';
  createdAt: number;
  resolvedAt?: number;
  resolvedBy?: string;
}

export interface RankingRow {
  uid: string;
  memberName: string;
  username: string;
  active: boolean;
  rank: number | null;
  eligibleForFullRanking: boolean;
  completedQuizzes: number;
  totalRequiredQuizzes: number;
  gitCompleted: number;
  gitTotal: number;
  promptCompleted: number;
  promptTotal: number;
  gitAveragePercentage: number | null;
  promptAveragePercentage: number | null;
  overallWeightedScore: number | null;
  averagePercentage: number | null;
  averageAccuracy: number | null;
  averageCompletionTimeSeconds: number | null;
  strongestTopic: string | null;
  weakestTopic: string | null;
  missingQuizzes: Array<{ quizId: string; quizTitle: string; subject: QuizSubject }>;
  isRecommendedTopTwo: boolean;
}

export interface MemberAnalyticsSummary {
  uid: string;
  memberName: string;
  username: string;
  completedAttempts: number;
  totalScore: number;
  totalPossibleMarks: number;
  averagePercentage: number;
  averageAccuracy: number;
  averageCompletionTimeSeconds: number;
  averageTimePerQuestion: number;
  topicStats: TopicStat[];
  difficultyStats: DifficultyStat[];
  strongTopics: TopicStat[];
  weakTopics: TopicStat[];
  improvingTopics: TopicStat[];
  timeConsumingQuestions: Array<{
    quizTitle: string;
    prompt: string;
    topic: string;
    activeTimeSeconds: number;
    isCorrect: boolean;
  }>;
  tooQuickQuestions: Array<{
    quizTitle: string;
    prompt: string;
    topic: string;
    activeTimeSeconds: number;
    isCorrect: boolean;
  }>;
  reviewedQuestionsCount: number;
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  trend: Array<{
    quizId: string;
    quizTitle: string;
    shortTitle: string;
    subject: QuizSubject;
    percentage: number;
    accuracy: number;
    completionTimeSeconds: number;
    submittedAt: number;
  }>;
}

export interface LiveMonitorRow {
  scheduleId: string;
  scheduleTitle: string;
  quizId: string;
  quizTitle: string;
  quizSubject: QuizSubject;
  scheduleStartAt: number;
  scheduleEndAt: number;
  uid: string;
  memberName: string;
  username: string;
  status: 'not_started' | 'in_progress' | 'submitted' | 'expired_submitted' | 'absent';
  attemptId?: string;
  startedAt?: number;
  expiresAt?: number;
  submittedAt?: number;
  remainingSeconds: number | null;
  answeredCount: number;
  totalQuestions: number;
  markedForReviewCount: number;
  tabHiddenCount: number;
  attendanceNote?: string;
  updatedAt?: number;
}

export interface AdminOverviewStats {
  totalRegisteredMembers: number;
  activeAccountsCount: number;
  maxActiveAccounts: number;
  availableAccountSlots: number;
  totalQuizzesAvailable: number;
  scheduledQuizzes: number;
  liveQuizzes: number;
  completedAttempts: number;
  pendingEvaluations: number;
  resultsAwaitingRelease: number;
  averageTeamPerformance: number | null;
  highestScoringMember: { name: string; percentage: number; completedQuizzes: number } | null;
  absentCount: number;
  pendingRecoveryRequests: number;
}

export interface SeedQuestion {
  id: string;
  quizId: string;
  order: number;
  difficulty: QuestionDifficulty;
  topic: string;
  type: QuestionType;
  prompt: string;
  codeSnippet?: string;
  options: QuestionOption[];
  correctOptionId: OptionId;
  explanation: string;
  referenceUrl: string;
  marks: number;
}

export interface SeedQuizBundle {
  quiz: Omit<QuizDocument, 'createdAt' | 'updatedAt'>;
  questions: SeedQuestion[];
}
