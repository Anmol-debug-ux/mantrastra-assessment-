import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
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
import { PREBUILT_QUIZ_BUNDLES } from '@/data/quizzes';
import { evaluateAttemptResponses, seededShuffle } from '@/lib/domain/evaluation';
import { normalizeUsername, usernameDocKey } from '@/lib/utils';
import { deriveAuthEmail } from './firebaseAdmin';
import { ApiError } from './http';
import type { PortalStore, SaveResponseInput } from './store';

interface LocalDbShape {
  users: Record<string, UserProfile>;
  usernames: Record<string, string>; // usernameDocKey -> uid
  passwords: Record<string, string>; // uid -> salt:scryptHash
  authEmails: Record<string, string>; // uid -> email
  sessions: Record<string, { uid: string; expiresAt: number }>;
  quizzes: Record<string, QuizDocument>;
  questions: Record<string, PublicQuestion>;
  questionKeys: Record<string, QuestionKey>;
  schedules: Record<string, ScheduleRecord>;
  attempts: Record<string, AttemptRecord>;
  attemptResponses: Record<string, AttemptResponsesDoc>;
  results: Record<string, ResultRecord>;
  notifications: Record<string, NotificationRecord>;
  rescheduleHistory: Record<string, RescheduleHistoryRecord>;
  auditLogs: Record<string, AuditLogRecord>;
  recoveryRequests: Record<string, PasswordRecoveryRequest>;
  rateLimits: Record<string, { count: number; resetAt: number }>;
  settings: PortalSettings;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function orderQuestionsForAttempt(
  allQuestions: PublicQuestion[],
  attempt: AttemptRecord
): PublicQuestion[] {
  const map = new Map(allQuestions.map((q) => [q.id, q]));
  return attempt.questionOrder
    .map((qId) => {
      const q = map.get(qId);
      if (!q) return null;
      const optOrder = attempt.optionOrders[qId];
      if (!optOrder) return q;
      const optMap = new Map(q.options.map((o) => [o.id, o]));
      const orderedOpts = optOrder
        .map((oid) => optMap.get(oid))
        .filter((o): o is NonNullable<typeof o> => Boolean(o));
      return { ...q, options: orderedOpts.length === q.options.length ? orderedOpts : q.options };
    })
    .filter((q): q is PublicQuestion => Boolean(q));
}

/**
 * Strictly development/QA-only local store mirroring Firestore behavior.
 * Refuses to initialize in production. Contains zero hardcoded passwords.
 */
export function createLocalTestStore(): PortalStore {
  if (process.env.NODE_ENV === 'production' || process.env.ENABLE_LOCAL_TEST_STORE !== 'true') {
    throw new Error('Local test store is strictly disabled in production.');
  }

  const filePath = path.join(/*turbopackIgnore: true*/ process.cwd(), '.local-test-store.json');

  function load(): LocalDbShape {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as LocalDbShape;
    }
    const now = Date.now();
    const fresh: LocalDbShape = {
      users: {},
      usernames: {},
      passwords: {},
      authEmails: {},
      sessions: {},
      quizzes: {},
      questions: {},
      questionKeys: {},
      schedules: {},
      attempts: {},
      attemptResponses: {},
      results: {},
      notifications: {},
      rescheduleHistory: {},
      auditLogs: {},
      recoveryRequests: {},
      rateLimits: {},
      settings: {
        portalName: 'MANTRASTRA – Team Assessment Portal',
        maxActiveAccounts: 4,
        gitWeight: 50,
        promptWeight: 50,
        updatedAt: now,
        updatedBy: 'system',
      },
    };
    seedQuizzesInto(fresh);
    provisionEnvUsersInto(fresh);
    save(fresh);
    return fresh;
  }

  function save(db: LocalDbShape) {
    fs.writeFileSync(filePath, JSON.stringify(db, null, 2), 'utf8');
  }

  function seedQuizzesInto(db: LocalDbShape) {
    if (Object.keys(db.quizzes).length > 0) return;
    const now = Date.now();
    for (const bundle of PREBUILT_QUIZ_BUNDLES) {
      db.quizzes[bundle.quiz.id] = { ...bundle.quiz, createdAt: now, updatedAt: now };
      for (const q of bundle.questions) {
        db.questions[q.id] = {
          id: q.id,
          quizId: q.quizId,
          order: q.order,
          difficulty: q.difficulty,
          topic: q.topic,
          type: q.type,
          prompt: q.prompt,
          ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
          options: q.options,
          marks: q.marks,
          active: true,
        };
        db.questionKeys[q.id] = {
          questionId: q.id,
          quizId: q.quizId,
          correctOptionId: q.correctOptionId,
          explanation: q.explanation,
          referenceUrl: q.referenceUrl,
          topic: q.topic,
          difficulty: q.difficulty,
          marks: q.marks,
        };
      }
    }
  }

  function provisionEnvUsersInto(db: LocalDbShape) {
    const accounts: Array<{
      uid: string;
      name: string;
      username: string;
      role: 'admin' | 'member';
      slotNumber: number;
      password: string | undefined;
      contactEmail?: string;
    }> = [
      {
        uid: 'usr_anmol_admin',
        name: process.env.INITIAL_ADMIN_NAME || 'Anmol Che',
        username: process.env.INITIAL_ADMIN_USERNAME || 'anmol che',
        role: 'admin',
        slotNumber: 1,
        password: process.env.INITIAL_ADMIN_PASSWORD,
        contactEmail: process.env.INITIAL_ADMIN_CONTACT_EMAIL || '',
      },
      {
        uid: 'usr_amit_member',
        name: process.env.INITIAL_MEMBER_1_NAME || 'Amit Che',
        username: process.env.INITIAL_MEMBER_1_USERNAME || 'amit che',
        role: 'member',
        slotNumber: 2,
        password: process.env.INITIAL_MEMBER_1_PASSWORD,
        contactEmail: process.env.INITIAL_MEMBER_1_CONTACT_EMAIL || '',
      },
      {
        uid: 'usr_janvi_member',
        name: process.env.INITIAL_MEMBER_2_NAME || 'Janvi Che',
        username: process.env.INITIAL_MEMBER_2_USERNAME || 'janvi che',
        role: 'member',
        slotNumber: 3,
        password: process.env.INITIAL_MEMBER_2_PASSWORD,
        contactEmail: process.env.INITIAL_MEMBER_2_CONTACT_EMAIL || '',
      },
    ];

    const now = Date.now();
    for (const acc of accounts) {
      if (!acc.password || db.users[acc.uid]) continue;
      const norm = normalizeUsername(acc.username);
      const uKey = usernameDocKey(norm);
      db.users[acc.uid] = {
        uid: acc.uid,
        name: acc.name,
        username: acc.username,
        usernameNormalized: norm,
        role: acc.role,
        active: true,
        slotNumber: acc.slotNumber,
        mustChangePassword: false,
        contactEmail: acc.contactEmail,
        createdAt: now,
        updatedAt: now,
      };
      db.usernames[uKey] = acc.uid;
      db.passwords[acc.uid] = hashPassword(acc.password);
      db.authEmails[acc.uid] = deriveAuthEmail(norm);
    }
  }

  function pushAudit(db: LocalDbShape, entry: Omit<AuditLogRecord, 'id' | 'createdAt'>) {
    const id = newId('aud');
    db.auditLogs[id] = { ...entry, id, createdAt: Date.now() };
  }

  function pushNotification(
    db: LocalDbShape,
    entry: Omit<NotificationRecord, 'id' | 'createdAt' | 'read'>
  ) {
    const id = newId('ntf');
    db.notifications[id] = { ...entry, id, read: false, createdAt: Date.now() };
  }

  function recomputeQuizTotals(db: LocalDbShape, quizId: string) {
    const activeQs = Object.values(db.questions).filter((q) => q.quizId === quizId && q.active);
    if (db.quizzes[quizId]) {
      db.quizzes[quizId].questionCount = activeQs.length;
      db.quizzes[quizId].totalMarks = activeQs.reduce((s, q) => s + (q.marks || 1), 0);
      db.quizzes[quizId].updatedAt = Date.now();
    }
  }

  function finalizeAttempt(db: LocalDbShape, attemptId: string, forceExpired: boolean): AttemptRecord {
    const attempt = db.attempts[attemptId];
    if (!attempt) throw new ApiError(404, 'Attempt not found.', 'ATTEMPT_NOT_FOUND');
    if (attempt.status === 'submitted' || attempt.status === 'expired_submitted') return attempt;
    if (attempt.status !== 'in_progress') {
      throw new ApiError(400, 'This attempt cannot be submitted.', 'INVALID_ATTEMPT_STATE');
    }
    const now = Date.now();
    const isExpired = forceExpired || now >= attempt.expiresAt;
    const effectiveSubmittedAt = isExpired ? Math.min(now, attempt.expiresAt) : now;
    const quiz = db.quizzes[attempt.quizId];
    const qSet = new Set(attempt.questionOrder);
    const questions = Object.values(db.questions).filter((q) => qSet.has(q.id));
    const keys = Object.values(db.questionKeys).filter((k) => qSet.has(k.questionId));
    const respDoc: AttemptResponsesDoc = db.attemptResponses[attemptId] ?? {
      attemptId,
      uid: attempt.uid,
      answers: {},
      updatedAt: effectiveSubmittedAt,
    };

    const computed = evaluateAttemptResponses({
      quiz,
      questions,
      keys,
      responsesDoc: respDoc,
      attempt,
      submittedAt: effectiveSubmittedAt,
    });

    const resultId = newId('res');
    db.results[resultId] = {
      ...computed,
      id: resultId,
      evaluationNotes: '',
      evaluationStatus: 'pending',
      released: false,
      createdAt: now,
      updatedAt: now,
    };

    const updated: AttemptRecord = {
      ...attempt,
      status: isExpired ? 'expired_submitted' : 'submitted',
      submittedAt: effectiveSubmittedAt,
      totalDurationSeconds: computed.completionTimeSeconds,
      activeTimeSeconds: computed.activeTimeSeconds,
      answeredCount: computed.correctCount + computed.incorrectCount,
      resultId,
      evaluationStatus: 'pending',
      released: false,
      updatedAt: now,
    };
    db.attempts[attemptId] = updated;

    pushNotification(db, {
      recipientUid: 'admin',
      type: 'attempt_submitted',
      title: isExpired ? 'Attempt Auto-Submitted (Time Expired)' : 'Quiz Attempt Submitted',
      message: `${attempt.memberName} submitted ${attempt.quizTitle}. Ready for evaluation.`,
      quizId: attempt.quizId,
      scheduleId: attempt.scheduleId,
      resultId,
    });
    return updated;
  }

  return {
    mode: 'local-test',

    async checkRateLimit(key, maxAttempts, windowMs) {
      const db = load();
      const now = Date.now();
      const entry = db.rateLimits[key];
      if (!entry || now >= entry.resetAt) {
        db.rateLimits[key] = { count: 1, resetAt: now + windowMs };
        save(db);
        return true;
      }
      if (entry.count >= maxAttempts) return false;
      entry.count += 1;
      save(db);
      return true;
    },

    async getUserByUid(uid) {
      return load().users[uid] ?? null;
    },

    async lookupUidByUsername(usernameNormalized) {
      const key = usernameDocKey(usernameNormalized);
      return load().usernames[key] ?? null;
    },

    async getAuthEmailForUid(uid) {
      return load().authEmails[uid] ?? null;
    },

    async verifyLocalPassword(uid, password) {
      const hash = load().passwords[uid];
      return hash ? verifyPasswordHash(password, hash) : false;
    },

    async setLocalPassword(uid, newPassword) {
      const db = load();
      db.passwords[uid] = hashPassword(newPassword);
      for (const [tok, sess] of Object.entries(db.sessions)) {
        if (sess.uid === uid) delete db.sessions[tok];
      }
      save(db);
    },

    async createLocalSession(uid) {
      const db = load();
      const token = crypto.randomBytes(32).toString('base64url');
      db.sessions[token] = { uid, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 };
      save(db);
      return token;
    },

    async verifyLocalSession(token) {
      const db = load();
      const sess = db.sessions[token];
      if (!sess) return null;
      if (Date.now() >= sess.expiresAt) {
        delete db.sessions[token];
        save(db);
        return null;
      }
      return sess.uid;
    },

    async revokeLocalSession(token) {
      const db = load();
      delete db.sessions[token];
      save(db);
    },

    async listUsers() {
      return Object.values(load().users).sort(
        (a, b) => a.slotNumber - b.slotNumber || a.createdAt - b.createdAt
      );
    },

    async updateLastLogin(uid) {
      const db = load();
      if (db.users[uid]) {
        db.users[uid].lastLoginAt = Date.now();
        db.users[uid].updatedAt = Date.now();
        save(db);
      }
    },

    async createMemberAccount({ name, username, password, contactEmail, actor }) {
      const db = load();
      const norm = normalizeUsername(username);
      const uKey = usernameDocKey(norm);
      if (!uKey) throw new ApiError(400, 'Invalid username format.');
      const activeCount = Object.values(db.users).filter((u) => u.active).length;
      if (activeCount >= db.settings.maxActiveAccounts) {
        throw new ApiError(
          409,
          `Maximum of ${db.settings.maxActiveAccounts} active accounts reached. Deactivate an account or adjust slot limit in Settings.`,
          'ACCOUNT_LIMIT_REACHED'
        );
      }
      if (db.usernames[uKey]) {
        throw new ApiError(409, 'That username is already taken.', 'USERNAME_EXISTS');
      }

      const usedSlots = new Set(Object.values(db.users).map((u) => u.slotNumber));
      let slotNumber = 1;
      while (usedSlots.has(slotNumber)) slotNumber += 1;

      const uid = newId('usr');
      const now = Date.now();
      const profile: UserProfile = {
        uid,
        name: name.trim(),
        username: username.trim().replace(/\s+/g, ' '),
        usernameNormalized: norm,
        role: 'member',
        active: true,
        slotNumber,
        mustChangePassword: true,
        contactEmail: contactEmail?.trim() || '',
        createdAt: now,
        updatedAt: now,
      };
      db.users[uid] = profile;
      db.usernames[uKey] = uid;
      db.passwords[uid] = hashPassword(password);
      db.authEmails[uid] = deriveAuthEmail(norm);
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MEMBER_CREATED',
        targetType: 'user',
        targetId: uid,
        summary: `Created member account "${profile.name}" (@${profile.username}, Slot ${slotNumber}).`,
      });
      save(db);
      return { user: profile, temporaryPasswordUsed: true };
    },

    async updateMemberAccount({ uid, name, active, contactEmail, actor }) {
      const db = load();
      const existing = db.users[uid];
      if (!existing) throw new ApiError(404, 'Member account not found.');
      if (existing.role === 'admin' && active === false) {
        throw new ApiError(400, 'The primary admin account cannot be deactivated.');
      }
      if (active === true && !existing.active) {
        const activeCount = Object.values(db.users).filter((u) => u.active).length;
        if (activeCount >= db.settings.maxActiveAccounts) {
          throw new ApiError(409, `All ${db.settings.maxActiveAccounts} active account slots are occupied.`);
        }
      }
      if (name !== undefined) existing.name = name.trim();
      if (active !== undefined) {
        existing.active = active;
        if (!active) {
          for (const [tok, sess] of Object.entries(db.sessions)) {
            if (sess.uid === uid) delete db.sessions[tok];
          }
        }
      }
      if (contactEmail !== undefined) existing.contactEmail = contactEmail.trim();
      existing.updatedAt = Date.now();
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: active === false ? 'MEMBER_DEACTIVATED' : active === true ? 'MEMBER_ACTIVATED' : 'MEMBER_UPDATED',
        targetType: 'user',
        targetId: uid,
        summary: `Updated account "${existing.name}".`,
      });
      save(db);
      return existing;
    },

    async resetMemberPassword({ uid, newPassword, mustChangePassword, actor }) {
      const db = load();
      const target = db.users[uid];
      if (!target) throw new ApiError(404, 'User not found.');
      db.passwords[uid] = hashPassword(newPassword);
      for (const [tok, sess] of Object.entries(db.sessions)) {
        if (sess.uid === uid) delete db.sessions[tok];
      }
      target.mustChangePassword = mustChangePassword;
      target.updatedAt = Date.now();
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MEMBER_PASSWORD_RESET',
        targetType: 'user',
        targetId: uid,
        summary: `Reset password for "${target.name}".`,
      });
      save(db);
    },

    async clearMustChangePassword(uid) {
      const db = load();
      if (db.users[uid]) {
        db.users[uid].mustChangePassword = false;
        db.users[uid].updatedAt = Date.now();
        save(db);
      }
    },

    async createRecoveryRequest({ usernameInput, note }) {
      const db = load();
      const key = usernameDocKey(normalizeUsername(usernameInput));
      const matchedUid = db.usernames[key];
      const matchedUser = matchedUid ? db.users[matchedUid] : undefined;
      const id = newId('rec');
      db.recoveryRequests[id] = {
        id,
        usernameInput: usernameInput.trim(),
        matchedUid: matchedUser?.uid,
        matchedName: matchedUser?.name,
        note: note?.trim(),
        status: 'pending',
        createdAt: Date.now(),
      };
      pushNotification(db, {
        recipientUid: 'admin',
        type: 'recovery_request',
        title: 'Password Recovery Request',
        message: `Recovery requested for username "${usernameInput.trim()}".`,
      });
      save(db);
    },

    async listRecoveryRequests() {
      return Object.values(load().recoveryRequests).sort((a, b) => b.createdAt - a.createdAt);
    },

    async resolveRecoveryRequest({ id, status, actor }) {
      const db = load();
      const req = db.recoveryRequests[id];
      if (!req) throw new ApiError(404, 'Recovery request not found.');
      req.status = status;
      req.resolvedAt = Date.now();
      req.resolvedBy = actor.name;
      save(db);
    },

    async ensurePrebuiltQuizzesSeeded() {
      const db = load();
      if (Object.keys(db.quizzes).length === 0) {
        seedQuizzesInto(db);
        save(db);
      }
    },

    async listQuizzes() {
      return Object.values(load().quizzes).sort(
        (a, b) => a.order - b.order || a.createdAt - b.createdAt
      );
    },

    async getQuizById(quizId) {
      return load().quizzes[quizId] ?? null;
    },

    async updateQuiz(quizId, patch, actor) {
      const db = load();
      const cur = db.quizzes[quizId];
      if (!cur) throw new ApiError(404, 'Quiz not found.');
      const next = { ...cur, ...patch, updatedAt: Date.now() };
      db.quizzes[quizId] = next;
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUIZ_UPDATED',
        targetType: 'quiz',
        targetId: quizId,
        summary: `Updated quiz "${next.title}".`,
      });
      save(db);
      return next;
    },

    async duplicateQuiz(quizId, actor) {
      const db = load();
      const original = db.quizzes[quizId];
      if (!original) throw new ApiError(404, 'Quiz not found.');
      const now = Date.now();
      const copyId = newId('quiz');
      const copyDoc: QuizDocument = {
        ...original,
        id: copyId,
        slug: `${original.slug}-copy-${now.toString().slice(-4)}`,
        code: `${original.code}-C`,
        title: `${original.title} (Copy)`,
        shortTitle: `${original.shortTitle} Copy`,
        isPrebuilt: false,
        order: Object.keys(db.quizzes).length + 1,
        createdAt: now,
        updatedAt: now,
      };
      db.quizzes[copyId] = copyDoc;
      const qs = Object.values(db.questions)
        .filter((q) => q.quizId === quizId)
        .sort((a, b) => a.order - b.order);
      qs.forEach((q, idx) => {
        const k = db.questionKeys[q.id];
        const qId = newId('q');
        db.questions[qId] = { ...q, id: qId, quizId: copyId, order: idx + 1 };
        if (k) db.questionKeys[qId] = { ...k, questionId: qId, quizId: copyId };
      });
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUIZ_DUPLICATED',
        targetType: 'quiz',
        targetId: copyId,
        summary: `Duplicated quiz "${original.title}".`,
      });
      save(db);
      return copyDoc;
    },

    async listAdminQuestions(quizId) {
      const db = load();
      return Object.values(db.questions)
        .filter((q) => (quizId ? q.quizId === quizId : true))
        .map((q): AdminQuestion => {
          const k = db.questionKeys[q.id];
          return {
            ...q,
            correctOptionId: (k?.correctOptionId ?? 'a') as OptionId,
            explanation: k?.explanation ?? '',
            referenceUrl: k?.referenceUrl,
          };
        })
        .sort((a, b) => a.quizId.localeCompare(b.quizId) || a.order - b.order);
    },

    async listPublicQuestions(quizId) {
      return Object.values(load().questions)
        .filter((q) => q.quizId === quizId && q.active)
        .sort((a, b) => a.order - b.order);
    },

    async listQuestionKeys(quizId) {
      return Object.values(load().questionKeys).filter((k) => k.quizId === quizId);
    },

    async createQuestion(input, actor) {
      const db = load();
      const count = Object.values(db.questions).filter((q) => q.quizId === input.quizId).length;
      const id = newId('q');
      const publicQ: PublicQuestion = {
        id,
        quizId: input.quizId,
        order: count + 1,
        difficulty: input.difficulty,
        topic: input.topic,
        type: input.type,
        prompt: input.prompt,
        ...(input.codeSnippet ? { codeSnippet: input.codeSnippet } : {}),
        options: input.options,
        marks: input.marks || 1,
        active: true,
      };
      db.questions[id] = publicQ;
      db.questionKeys[id] = {
        questionId: id,
        quizId: input.quizId,
        correctOptionId: input.correctOptionId,
        explanation: input.explanation,
        referenceUrl: input.referenceUrl,
        topic: input.topic,
        difficulty: input.difficulty,
        marks: input.marks || 1,
      };
      recomputeQuizTotals(db, input.quizId);
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUESTION_CREATED',
        targetType: 'question',
        targetId: id,
        summary: `Added question to ${input.quizId} (${input.topic}).`,
      });
      save(db);
      return { ...publicQ, correctOptionId: input.correctOptionId, explanation: input.explanation, referenceUrl: input.referenceUrl };
    },

    async updateQuestion(questionId, patch, actor) {
      const db = load();
      const q = db.questions[questionId];
      const k = db.questionKeys[questionId];
      if (!q || !k) throw new ApiError(404, 'Question not found.');
      if (patch.difficulty !== undefined) { q.difficulty = patch.difficulty; k.difficulty = patch.difficulty; }
      if (patch.topic !== undefined) { q.topic = patch.topic; k.topic = patch.topic; }
      if (patch.type !== undefined) q.type = patch.type;
      if (patch.prompt !== undefined) q.prompt = patch.prompt;
      if (patch.codeSnippet !== undefined) q.codeSnippet = patch.codeSnippet;
      if (patch.options !== undefined) q.options = patch.options;
      if (patch.marks !== undefined) { q.marks = patch.marks; k.marks = patch.marks; }
      if (patch.active !== undefined) q.active = patch.active;
      if (patch.correctOptionId !== undefined) k.correctOptionId = patch.correctOptionId;
      if (patch.explanation !== undefined) k.explanation = patch.explanation;
      if (patch.referenceUrl !== undefined) k.referenceUrl = patch.referenceUrl;
      recomputeQuizTotals(db, q.quizId);
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUESTION_UPDATED',
        targetType: 'question',
        targetId: questionId,
        summary: `Updated question ${questionId}.`,
      });
      save(db);
      return { ...q, correctOptionId: k.correctOptionId, explanation: k.explanation, referenceUrl: k.referenceUrl };
    },

    async deleteQuestion(questionId, actor) {
      const db = load();
      const q = db.questions[questionId];
      if (!q) throw new ApiError(404, 'Question not found.');
      delete db.questions[questionId];
      delete db.questionKeys[questionId];
      recomputeQuizTotals(db, q.quizId);
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUESTION_DELETED',
        targetType: 'question',
        targetId: questionId,
        summary: `Deleted question ${questionId} from ${q.quizId}.`,
      });
      save(db);
    },

    async listSchedules() {
      return Object.values(load().schedules).sort((a, b) => b.startAt - a.startAt);
    },

    async getScheduleById(scheduleId) {
      return load().schedules[scheduleId] ?? null;
    },

    async createSchedule({ quizId, title, instructions, participantUids, startAt, endAt, publish, actor }) {
      const db = load();
      const quiz = db.quizzes[quizId];
      if (!quiz) throw new ApiError(404, 'Quiz not found.');
      if (!quiz.active) throw new ApiError(400, 'Cannot schedule an inactive quiz.');
      const validUids = Array.from(new Set(participantUids)).filter(
        (uid) => db.users[uid]?.role === 'member'
      );
      if (validUids.length === 0) throw new ApiError(400, 'Select at least one valid team member.');
      const participantNames: Record<string, string> = {};
      for (const uid of validUids) participantNames[uid] = db.users[uid].name;
      const id = newId('sch');
      const now = Date.now();
      const record: ScheduleRecord = {
        id,
        quizId,
        quizTitle: quiz.title,
        quizSubject: quiz.subject,
        title: title.trim(),
        instructions: instructions?.trim() || '',
        participantUids: validUids,
        participantNames,
        startAt,
        endAt,
        durationMinutes: quiz.durationMinutes,
        status: publish ? 'scheduled' : 'draft',
        createdBy: actor.name,
        createdAt: now,
        updatedAt: now,
        ...(publish ? { publishedAt: now } : {}),
      };
      db.schedules[id] = record;
      if (publish) {
        for (const uid of validUids) {
          pushNotification(db, {
            recipientUid: uid,
            type: 'schedule_published',
            title: 'New Quiz Scheduled',
            message: `${quiz.shortTitle}: "${record.title}" is now scheduled.`,
            scheduleId: id,
            quizId,
          });
        }
      }
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: publish ? 'SCHEDULE_PUBLISHED' : 'SCHEDULE_DRAFTED',
        targetType: 'schedule',
        targetId: id,
        summary: `${publish ? 'Published' : 'Drafted'} schedule "${record.title}".`,
      });
      save(db);
      return record;
    },

    async updateSchedule(scheduleId, patch, actor) {
      const db = load();
      const existing = db.schedules[scheduleId];
      if (!existing) throw new ApiError(404, 'Schedule not found.');
      const now = Date.now();
      if (existing.status !== 'draft' && now >= existing.startAt && patch.status !== 'cancelled') {
        throw new ApiError(400, 'Active or past schedules cannot be edited directly. Use rescheduling.');
      }
      const next: ScheduleRecord = { ...existing, ...patch, updatedAt: now };
      if (patch.participantUids) {
        const nameMap: Record<string, string> = {};
        for (const uid of patch.participantUids) {
          if (db.users[uid]) nameMap[uid] = db.users[uid].name;
        }
        next.participantNames = nameMap;
      }
      if (existing.status === 'draft' && patch.status === 'scheduled') {
        next.publishedAt = now;
        for (const uid of next.participantUids) {
          pushNotification(db, {
            recipientUid: uid,
            type: 'schedule_published',
            title: 'New Quiz Scheduled',
            message: `${next.quizTitle}: "${next.title}" is now scheduled.`,
            scheduleId,
            quizId: next.quizId,
          });
        }
      } else if (patch.status === 'cancelled') {
        for (const uid of next.participantUids) {
          pushNotification(db, {
            recipientUid: uid,
            type: 'schedule_cancelled',
            title: 'Quiz Schedule Cancelled',
            message: `Schedule "${next.title}" was cancelled.`,
            scheduleId,
            quizId: next.quizId,
          });
        }
      }
      db.schedules[scheduleId] = next;
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: patch.status === 'cancelled' ? 'SCHEDULE_CANCELLED' : 'SCHEDULE_UPDATED',
        targetType: 'schedule',
        targetId: scheduleId,
        summary: `Updated schedule "${next.title}" (${next.status}).`,
      });
      save(db);
      return next;
    },

    async finalizeExpiredAttempts() {
      const db = load();
      const now = Date.now();
      let count = 0;
      for (const att of Object.values(db.attempts)) {
        if (att.status === 'in_progress' && now >= att.expiresAt) {
          finalizeAttempt(db, att.id, true);
          count += 1;
        }
      }
      if (count > 0) save(db);
      return count;
    },

    async listAttempts() {
      return Object.values(load().attempts).sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async getAttemptById(attemptId) {
      return load().attempts[attemptId] ?? null;
    },

    async getAttemptResponses(attemptId) {
      return load().attemptResponses[attemptId] ?? null;
    },

    async startOrResumeAttempt({ scheduleId, member }) {
      const db = load();
      const now = Date.now();
      const schedule = db.schedules[scheduleId];
      if (!schedule) throw new ApiError(404, 'Schedule not found.');
      if (schedule.status === 'draft' || schedule.status === 'cancelled') {
        throw new ApiError(403, 'This quiz schedule is not available.');
      }
      if (!schedule.participantUids.includes(member.uid)) {
        throw new ApiError(403, 'You are not assigned to this quiz schedule.');
      }

      const existing = Object.values(db.attempts)
        .filter((a) => a.scheduleId === scheduleId && a.uid === member.uid)
        .sort((a, b) => b.version - a.version || b.updatedAt - a.updatedAt)[0];

      if (existing) {
        if (existing.status === 'submitted' || existing.status === 'expired_submitted') {
          throw new ApiError(409, 'You have already submitted this quiz. Results will be announced soon.');
        }
        if (existing.status === 'absent') {
          throw new ApiError(403, 'This attempt was marked absent.');
        }
        if (existing.status === 'in_progress') {
          if (now >= existing.expiresAt) {
            finalizeAttempt(db, existing.id, true);
            save(db);
            throw new ApiError(409, 'Examination time expired; responses were automatically submitted.', 'ATTEMPT_EXPIRED');
          }
          const qs = Object.values(db.questions).filter((q) => q.quizId === schedule.quizId && q.active);
          return {
            attempt: existing,
            questions: orderQuestionsForAttempt(qs, existing),
            responses: db.attemptResponses[existing.id] ?? {
              attemptId: existing.id,
              uid: member.uid,
              answers: {},
              updatedAt: now,
            },
            serverNow: now,
          };
        }
      }

      if (now < schedule.startAt) throw new ApiError(403, 'This examination has not started yet.', 'EXAM_NOT_STARTED');
      if (now >= schedule.endAt) throw new ApiError(403, 'The examination window has ended.', 'EXAM_WINDOW_ENDED');

      for (const other of Object.values(db.attempts)) {
        if (other.uid === member.uid && other.status === 'in_progress') {
          if (now >= other.expiresAt) {
            finalizeAttempt(db, other.id, true);
          } else {
            save(db);
            throw new ApiError(409, `Finish your active attempt (${other.quizTitle}) first.`, 'SIMULTANEOUS_ATTEMPT_BLOCKED');
          }
        }
      }

      const quiz = db.quizzes[schedule.quizId];
      const qs = Object.values(db.questions).filter((q) => q.quizId === quiz.id && q.active);
      const attemptId = newId('att');
      const expiresAt = Math.min(schedule.endAt, now + quiz.durationMinutes * 60 * 1000);
      const shuffledQs = seededShuffle(qs, `${attemptId}:${member.uid}:qs`);
      const optionOrders: Record<string, OptionId[]> = {};
      for (const q of shuffledQs) {
        optionOrders[q.id] = seededShuffle(q.options.map((o) => o.id), `${attemptId}:${q.id}:opts`);
      }

      const attempt: AttemptRecord = {
        id: attemptId,
        scheduleId,
        quizId: quiz.id,
        quizTitle: quiz.title,
        quizSubject: quiz.subject,
        uid: member.uid,
        memberName: member.name,
        status: 'in_progress',
        startedAt: now,
        expiresAt,
        totalDurationSeconds: 0,
        activeTimeSeconds: 0,
        questionOrder: shuffledQs.map((q) => q.id),
        optionOrders,
        totalQuestions: shuffledQs.length,
        answeredCount: 0,
        markedForReviewCount: 0,
        currentQuestionIndex: 0,
        tabHiddenCount: 0,
        isRetake: Boolean(schedule.isIndividualReschedule || existing?.status === 'retake_authorized'),
        version: existing ? existing.version + 1 : 1,
        updatedAt: now,
      };
      const responses: AttemptResponsesDoc = { attemptId, uid: member.uid, answers: {}, updatedAt: now };
      db.attempts[attemptId] = attempt;
      db.attemptResponses[attemptId] = responses;
      save(db);

      return { attempt, questions: orderQuestionsForAttempt(qs, attempt), responses, serverNow: now };
    },

    async saveAttemptResponses({ attemptId, member, input }: { attemptId: string; member: UserProfile; input: SaveResponseInput }) {
      const db = load();
      const attempt = db.attempts[attemptId];
      if (!attempt) throw new ApiError(404, 'Attempt not found.');
      if (attempt.uid !== member.uid) throw new ApiError(403, 'Forbidden.');
      if (attempt.status !== 'in_progress') throw new ApiError(409, 'Attempt already finalized.');
      const now = Date.now();
      if (now >= attempt.expiresAt) {
        const finalized = finalizeAttempt(db, attemptId, true);
        save(db);
        return { attempt: finalized, serverNow: now, expired: true };
      }

      const validIds = new Set(attempt.questionOrder);
      const respDoc = db.attemptResponses[attemptId] ?? { attemptId, uid: member.uid, answers: {}, updatedAt: now };
      for (const u of input.updates) {
        if (!validIds.has(u.questionId)) continue;
        const prev = respDoc.answers[u.questionId] ?? {
          questionId: u.questionId,
          selectedOptionId: null,
          markedForReview: false,
          firstViewedAt: null,
          lastInteractionAt: null,
          activeTimeSeconds: 0,
          visitCount: 0,
          updatedAt: now,
        };
        const delta = Math.min(180, Math.max(0, u.activeTimeDeltaSeconds || 0));
        respDoc.answers[u.questionId] = {
          questionId: u.questionId,
          selectedOptionId: u.selectedOptionId !== undefined ? u.selectedOptionId : prev.selectedOptionId,
          markedForReview: u.markedForReview !== undefined ? u.markedForReview : prev.markedForReview,
          firstViewedAt: prev.firstViewedAt ?? (u.visited || delta > 0 ? now : null),
          lastInteractionAt: now,
          activeTimeSeconds: Math.round((prev.activeTimeSeconds + delta) * 10) / 10,
          visitCount: u.visited ? prev.visitCount + 1 : prev.visitCount,
          updatedAt: now,
        };
      }
      respDoc.updatedAt = now;
      const vals = Object.values(respDoc.answers);
      attempt.answeredCount = vals.filter((v) => v.selectedOptionId !== null).length;
      attempt.markedForReviewCount = vals.filter((v) => v.markedForReview).length;
      attempt.activeTimeSeconds = Math.round(vals.reduce((s, v) => s + v.activeTimeSeconds, 0) * 10) / 10;
      if (input.currentQuestionIndex !== undefined) {
        attempt.currentQuestionIndex = Math.min(
          Math.max(0, input.currentQuestionIndex),
          Math.max(0, attempt.totalQuestions - 1)
        );
      }
      attempt.tabHiddenCount += input.tabHiddenIncrement ?? 0;
      attempt.updatedAt = now;

      db.attemptResponses[attemptId] = respDoc;
      db.attempts[attemptId] = attempt;
      save(db);
      return { attempt, serverNow: now, expired: false };
    },

    async submitAttempt({ attemptId, member, forceExpired }) {
      const db = load();
      const attempt = db.attempts[attemptId];
      if (!attempt) throw new ApiError(404, 'Attempt not found.');
      if (attempt.uid !== member.uid) throw new ApiError(403, 'Forbidden.');
      if (attempt.status === 'submitted' || attempt.status === 'expired_submitted') {
        throw new ApiError(409, 'This attempt was already submitted.');
      }
      const finalized = finalizeAttempt(db, attemptId, Boolean(forceExpired));
      save(db);
      return {
        attempt: finalized,
        serverNow: Date.now(),
        message: 'Your responses have been recorded. Results will be announced soon.',
      };
    },

    async markMemberAbsent({ scheduleId, uid, attendanceNote, actor }) {
      const db = load();
      const schedule = db.schedules[scheduleId];
      const member = db.users[uid];
      if (!schedule || !member) throw new ApiError(404, 'Schedule or member not found.');
      const alreadyDone = Object.values(db.attempts).some(
        (a) =>
          a.scheduleId === scheduleId &&
          a.uid === uid &&
          (a.status === 'submitted' || a.status === 'expired_submitted')
      );
      if (alreadyDone) throw new ApiError(409, 'Member already submitted this quiz.');
      const id = newId('att');
      db.attempts[id] = {
        id,
        scheduleId,
        quizId: schedule.quizId,
        quizTitle: schedule.quizTitle,
        quizSubject: schedule.quizSubject,
        uid,
        memberName: member.name,
        status: 'absent',
        startedAt: 0,
        expiresAt: 0,
        totalDurationSeconds: 0,
        activeTimeSeconds: 0,
        questionOrder: [],
        optionOrders: {},
        totalQuestions: 0,
        answeredCount: 0,
        markedForReviewCount: 0,
        currentQuestionIndex: 0,
        tabHiddenCount: 0,
        isRetake: false,
        version: 1,
        attendanceNote: attendanceNote.trim(),
        updatedAt: Date.now(),
      };
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MEMBER_MARKED_ABSENT',
        targetType: 'attempt',
        targetId: id,
        summary: `Marked ${member.name} absent for "${schedule.title}".`,
      });
      save(db);
    },

    async rescheduleMemberAttempt({
      originalScheduleId,
      uid,
      newStartAt,
      newEndAt,
      reason,
      attendanceNote,
      originalAttemptId,
      authorizeRetake,
      actor,
    }) {
      const db = load();
      const original = db.schedules[originalScheduleId];
      const member = db.users[uid];
      if (!original || !member) throw new ApiError(404, 'Schedule or member not found.');

      const priorSubmitted = Object.values(db.attempts).some(
        (a) =>
          a.scheduleId === originalScheduleId &&
          a.uid === uid &&
          (a.status === 'submitted' || a.status === 'expired_submitted')
      );
      if (priorSubmitted && !authorizeRetake) {
        throw new ApiError(
          409,
          'This member already submitted an attempt. Explicitly authorize a retake to issue another attempt.',
          'RETAKE_CONFIRMATION_REQUIRED'
        );
      }

      const now = Date.now();
      const newScheduleId = newId('sch');
      const newSchedule: ScheduleRecord = {
        id: newScheduleId,
        quizId: original.quizId,
        quizTitle: original.quizTitle,
        quizSubject: original.quizSubject,
        title: `${original.title} (Rescheduled – ${member.name})`,
        instructions: original.instructions,
        participantUids: [uid],
        participantNames: { [uid]: member.name },
        startAt: newStartAt,
        endAt: newEndAt,
        durationMinutes: original.durationMinutes,
        status: 'rescheduled',
        isIndividualReschedule: true,
        parentScheduleId: originalScheduleId,
        targetUid: uid,
        reason: reason.trim(),
        createdBy: actor.name,
        createdAt: now,
        updatedAt: now,
        publishedAt: now,
      };
      const historyId = newId('rsh');
      const history: RescheduleHistoryRecord = {
        id: historyId,
        originalScheduleId,
        newScheduleId,
        quizId: original.quizId,
        quizTitle: original.quizTitle,
        uid,
        memberName: member.name,
        previousStartAt: original.startAt,
        previousEndAt: original.endAt,
        newStartAt,
        newEndAt,
        reason: reason.trim(),
        attendanceNote: attendanceNote?.trim() || '',
        originalAttemptId,
        createdBy: actor.name,
        createdAt: now,
      };
      db.schedules[newScheduleId] = newSchedule;
      db.rescheduleHistory[historyId] = history;
      pushNotification(db, {
        recipientUid: uid,
        type: authorizeRetake ? 'retake_authorized' : 'attempt_rescheduled',
        title: authorizeRetake ? 'Retake Attempt Authorized' : 'Quiz Attempt Rescheduled',
        message: `${original.quizTitle} has been rescheduled for you. Reason: ${reason.trim()}`,
        scheduleId: newScheduleId,
        quizId: original.quizId,
      });
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: authorizeRetake ? 'RETAKE_AUTHORIZED' : 'ATTEMPT_RESCHEDULED',
        targetType: 'schedule',
        targetId: newScheduleId,
        summary: `Rescheduled "${original.quizTitle}" for ${member.name}.`,
      });
      save(db);
      return { schedule: newSchedule, history };
    },

    async listRescheduleHistory(uid) {
      return Object.values(load().rescheduleHistory)
        .filter((h) => (uid ? h.uid === uid : true))
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    async listResults(filter) {
      return Object.values(load().results)
        .filter((r) => {
          if (filter?.uid && r.uid !== filter.uid) return false;
          if (filter?.releasedOnly && !r.released) return false;
          return true;
        })
        .sort((a, b) => b.submittedAt - a.submittedAt);
    },

    async getResultById(resultId) {
      return load().results[resultId] ?? null;
    },

    async evaluateResult({ resultId, evaluationNotes, evaluationStatus, actor }) {
      const db = load();
      const existing = db.results[resultId];
      if (!existing) throw new ApiError(404, 'Result not found.');
      const now = Date.now();
      const nextStatus: EvaluationStatus = evaluationStatus ?? existing.evaluationStatus;
      existing.evaluationNotes = evaluationNotes ?? existing.evaluationNotes;
      existing.evaluationStatus = nextStatus;
      existing.evaluatedAt = now;
      existing.evaluatedBy = actor.name;
      existing.updatedAt = now;
      if (db.attempts[existing.attemptId]) {
        db.attempts[existing.attemptId].evaluationStatus = nextStatus;
        db.attempts[existing.attemptId].updatedAt = now;
      }
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'RESULT_EVALUATED',
        targetType: 'result',
        targetId: resultId,
        summary: `Evaluated ${existing.memberName} – ${existing.quizTitle} (${nextStatus}).`,
      });
      save(db);
      return existing;
    },

    async releaseResults({ resultIds, release, actor }) {
      const db = load();
      const now = Date.now();
      let count = 0;
      for (const id of resultIds) {
        const res = db.results[id];
        if (!res) continue;
        const wasReleased = res.released;
        res.released = release;
        res.releasedAt = release ? now : undefined;
        res.releasedBy = release ? actor.name : undefined;
        if (release && res.evaluationStatus === 'pending') res.evaluationStatus = 'approved';
        res.updatedAt = now;
        if (db.attempts[res.attemptId]) {
          db.attempts[res.attemptId].released = release;
          db.attempts[res.attemptId].updatedAt = now;
        }
        if (release && !wasReleased) {
          pushNotification(db, {
            recipientUid: res.uid,
            type: 'result_released',
            title: 'Quiz Result Released',
            message: `Your result for ${res.quizTitle} is now available.`,
            quizId: res.quizId,
            resultId: id,
          });
        }
        count += 1;
      }
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: release ? 'RESULTS_RELEASED' : 'RESULTS_HIDDEN',
        targetType: 'result',
        targetId: resultIds.join(',').slice(0, 120),
        summary: `${release ? 'Released' : 'Hid'} ${count} result(s).`,
      });
      save(db);
      return count;
    },

    async listNotifications(recipientUid) {
      return Object.values(load().notifications)
        .filter((n) => n.recipientUid === recipientUid)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50);
    },

    async markNotificationRead(notificationId, recipientUid, isAdmin) {
      const db = load();
      const n = db.notifications[notificationId];
      if (!n) return;
      if (!isAdmin && n.recipientUid !== recipientUid) throw new ApiError(403, 'Not authorized.');
      n.read = true;
      save(db);
    },

    async createAuditLog(entry) {
      const db = load();
      pushAudit(db, entry);
      save(db);
    },

    async listAuditLogs(limit = 50) {
      return Object.values(load().auditLogs)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit);
    },

    async getSettings() {
      return load().settings;
    },

    async updateSettings(patch, actor) {
      const db = load();
      db.settings = { ...db.settings, ...patch, updatedAt: Date.now(), updatedBy: actor.name };
      pushAudit(db, {
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'SETTINGS_UPDATED',
        targetType: 'settings',
        targetId: 'portal',
        summary: `Updated portal settings.`,
      });
      save(db);
      return db.settings;
    },
  };
}
