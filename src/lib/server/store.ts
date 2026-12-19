import type {
  AdminQuestion,
  AttemptRecord,
  AttemptResponsesDoc,
  AuditLogRecord,
  EvaluationStatus,
  NotificationRecord,
  OptionId,
  PasswordRecoveryRequest,
  PortalSettings,
  PublicQuestion,
  QuestionKey,
  QuizDocument,
  RescheduleHistoryRecord,
  ResultRecord,
  ScheduleRecord,
  UserProfile,
} from '@/types/portal';
import { getBackendMode } from './firebaseAdmin';
import { ApiError } from './http';

export interface SaveResponseInput {
  currentQuestionIndex?: number;
  tabHiddenIncrement?: number;
  updates: Array<{
    questionId: string;
    selectedOptionId?: OptionId | null;
    markedForReview?: boolean;
    activeTimeDeltaSeconds: number;
    visited?: boolean;
  }>;
}

export interface PortalStore {
  readonly mode: 'firebase' | 'local-test';

  // Rate limiting
  checkRateLimit(key: string, maxAttempts: number, windowMs: number): Promise<boolean>;

  // Auth & Users
  getUserByUid(uid: string): Promise<UserProfile | null>;
  lookupUidByUsername(usernameNormalized: string): Promise<string | null>;
  getAuthEmailForUid(uid: string): Promise<string | null>;
  listUsers(): Promise<UserProfile[]>;
  updateLastLogin(uid: string): Promise<void>;
  createMemberAccount(params: {
    name: string;
    username: string;
    password: string;
    contactEmail?: string;
    actor: UserProfile;
  }): Promise<{ user: UserProfile; temporaryPasswordUsed: boolean }>;
  updateMemberAccount(params: {
    uid: string;
    name?: string;
    active?: boolean;
    contactEmail?: string;
    actor: UserProfile;
  }): Promise<UserProfile>;
  resetMemberPassword(params: {
    uid: string;
    newPassword: string;
    mustChangePassword: boolean;
    actor: UserProfile;
  }): Promise<void>;
  clearMustChangePassword(uid: string): Promise<void>;
  createRecoveryRequest(params: { usernameInput: string; note?: string }): Promise<void>;
  listRecoveryRequests(): Promise<PasswordRecoveryRequest[]>;
  resolveRecoveryRequest(params: {
    id: string;
    status: 'resolved' | 'dismissed';
    actor: UserProfile;
  }): Promise<void>;

  // Local test auth helpers (only implemented in local-test mode)
  verifyLocalPassword?(uid: string, password: string): Promise<boolean>;
  setLocalPassword?(uid: string, newPassword: string): Promise<void>;
  createLocalSession?(uid: string): Promise<string>;
  verifyLocalSession?(token: string): Promise<string | null>;
  revokeLocalSession?(token: string): Promise<void>;

  // Quizzes & Question Bank
  ensurePrebuiltQuizzesSeeded(): Promise<void>;
  listQuizzes(): Promise<QuizDocument[]>;
  getQuizById(quizId: string): Promise<QuizDocument | null>;
  updateQuiz(quizId: string, patch: Partial<QuizDocument>, actor: UserProfile): Promise<QuizDocument>;
  duplicateQuiz(quizId: string, actor: UserProfile): Promise<QuizDocument>;
  listAdminQuestions(quizId?: string): Promise<AdminQuestion[]>;
  listPublicQuestions(quizId: string): Promise<PublicQuestion[]>;
  listQuestionKeys(quizId: string): Promise<QuestionKey[]>;
  createQuestion(
    input: Omit<AdminQuestion, 'id' | 'order' | 'active'>,
    actor: UserProfile
  ): Promise<AdminQuestion>;
  updateQuestion(
    questionId: string,
    patch: Partial<Omit<AdminQuestion, 'id' | 'quizId'>>,
    actor: UserProfile
  ): Promise<AdminQuestion>;
  deleteQuestion(questionId: string, actor: UserProfile): Promise<void>;

  // Schedules
  listSchedules(): Promise<ScheduleRecord[]>;
  getScheduleById(scheduleId: string): Promise<ScheduleRecord | null>;
  createSchedule(params: {
    quizId: string;
    title: string;
    instructions?: string;
    participantUids: string[];
    startAt: number;
    endAt: number;
    publish: boolean;
    actor: UserProfile;
  }): Promise<ScheduleRecord>;
  updateSchedule(
    scheduleId: string,
    patch: {
      title?: string;
      instructions?: string;
      participantUids?: string[];
      startAt?: number;
      endAt?: number;
      status?: 'draft' | 'scheduled' | 'cancelled';
    },
    actor: UserProfile
  ): Promise<ScheduleRecord>;

  // Attempts, Live Monitoring, Rescheduling & Auto-Expiry
  finalizeExpiredAttempts(): Promise<number>;
  listAttempts(): Promise<AttemptRecord[]>;
  getAttemptById(attemptId: string): Promise<AttemptRecord | null>;
  getAttemptResponses(attemptId: string): Promise<AttemptResponsesDoc | null>;
  startOrResumeAttempt(params: {
    scheduleId: string;
    member: UserProfile;
  }): Promise<{
    attempt: AttemptRecord;
    questions: PublicQuestion[];
    responses: AttemptResponsesDoc;
    serverNow: number;
  }>;
  saveAttemptResponses(params: {
    attemptId: string;
    member: UserProfile;
    input: SaveResponseInput;
  }): Promise<{ attempt: AttemptRecord; serverNow: number; expired: boolean }>;
  submitAttempt(params: {
    attemptId: string;
    member: UserProfile;
    forceExpired?: boolean;
  }): Promise<{ attempt: AttemptRecord; serverNow: number; message: string }>;
  markMemberAbsent(params: {
    scheduleId: string;
    uid: string;
    attendanceNote: string;
    actor: UserProfile;
  }): Promise<void>;
  rescheduleMemberAttempt(params: {
    originalScheduleId: string;
    uid: string;
    newStartAt: number;
    newEndAt: number;
    reason: string;
    attendanceNote?: string;
    originalAttemptId?: string;
    authorizeRetake?: boolean;
    actor: UserProfile;
  }): Promise<{ schedule: ScheduleRecord; history: RescheduleHistoryRecord }>;
  listRescheduleHistory(uid?: string): Promise<RescheduleHistoryRecord[]>;

  // Results
  listResults(filter?: { uid?: string; releasedOnly?: boolean }): Promise<ResultRecord[]>;
  getResultById(resultId: string): Promise<ResultRecord | null>;
  evaluateResult(params: {
    resultId: string;
    evaluationNotes?: string;
    evaluationStatus?: EvaluationStatus;
    actor: UserProfile;
  }): Promise<ResultRecord>;
  releaseResults(params: {
    resultIds: string[];
    release: boolean;
    actor: UserProfile;
  }): Promise<number>;

  // Notifications, Audit Logs, Settings
  listNotifications(recipientUid: string): Promise<NotificationRecord[]>;
  markNotificationRead(notificationId: string, recipientUid: string, isAdmin: boolean): Promise<void>;
  createAuditLog(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>): Promise<void>;
  listAuditLogs(limit?: number): Promise<AuditLogRecord[]>;
  getSettings(): Promise<PortalSettings>;
  updateSettings(patch: Partial<PortalSettings>, actor: UserProfile): Promise<PortalSettings>;
}

let cachedFirestoreStore: PortalStore | null = null;
let cachedLocalStore: PortalStore | null = null;

export async function getStore(): Promise<PortalStore> {
  const mode = getBackendMode();
  if (mode === 'firebase') {
    if (!cachedFirestoreStore) {
      const mod = await import('./firestoreStore');
      cachedFirestoreStore = mod.createFirestoreStore();
    }
    return cachedFirestoreStore;
  }
  if (mode === 'local-test') {
    if (!cachedLocalStore) {
      const mod = await import('./localTestStore');
      cachedLocalStore = mod.createLocalTestStore();
    }
    return cachedLocalStore;
  }
  throw new ApiError(
    503,
    'Firebase backend is not configured yet. Set the required Firebase environment variables in .env.local or Vercel.',
    'BACKEND_UNCONFIGURED'
  );
}
