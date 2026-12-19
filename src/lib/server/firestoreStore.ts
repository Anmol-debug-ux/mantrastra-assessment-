import crypto from 'crypto';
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
import { deriveAuthEmail, getAdminAuth, getAdminDb } from './firebaseAdmin';
import { ApiError } from './http';
import type { PortalStore, SaveResponseInput } from './store';

const DEFAULT_SETTINGS: PortalSettings = {
  portalName: 'MANTRASTRA – Team Assessment Portal',
  maxActiveAccounts: 4,
  gitWeight: 50,
  promptWeight: 50,
  updatedAt: Date.now(),
  updatedBy: 'system',
};

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function createFirestoreStore(): PortalStore {
  const db = getAdminDb();
  const auth = getAdminAuth();
  let seededChecked = false;

  async function writeAudit(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>) {
    const id = newId('aud');
    const record: AuditLogRecord = {
      ...entry,
      id,
      createdAt: Date.now(),
    };
    await db.collection('auditLogs').doc(id).set(record);
  }

  async function writeNotification(
    entry: Omit<NotificationRecord, 'id' | 'createdAt' | 'read'>
  ) {
    const id = newId('ntf');
    const record: NotificationRecord = {
      ...entry,
      id,
      read: false,
      createdAt: Date.now(),
    };
    await db.collection('notifications').doc(id).set(record);
  }

  async function recomputeQuizTotals(quizId: string) {
    const snap = await db.collection('questions').where('quizId', '==', quizId).get();
    const activeQs = snap.docs.map((d) => d.data() as PublicQuestion).filter((q) => q.active);
    const totalMarks = activeQs.reduce((sum, q) => sum + (q.marks || 1), 0);
    await db.collection('quizzes').doc(quizId).update({
      questionCount: activeQs.length,
      totalMarks,
      updatedAt: Date.now(),
    });
  }

  async function finalizeSingleAttemptTx(attemptId: string, forceExpired: boolean): Promise<AttemptRecord> {
    const attemptRef = db.collection('attempts').doc(attemptId);
    const respRef = db.collection('attemptResponses').doc(attemptId);

    const [attemptSnap, respSnap] = await Promise.all([attemptRef.get(), respRef.get()]);
    if (!attemptSnap.exists) {
      throw new ApiError(404, 'Attempt not found.', 'ATTEMPT_NOT_FOUND');
    }
    const attempt = attemptSnap.data() as AttemptRecord;
    if (attempt.status === 'submitted' || attempt.status === 'expired_submitted') {
      return attempt;
    }
    if (attempt.status !== 'in_progress') {
      throw new ApiError(400, 'This attempt cannot be submitted.', 'INVALID_ATTEMPT_STATE');
    }

    const now = Date.now();
    const isExpired = forceExpired || now >= attempt.expiresAt;
    const effectiveSubmittedAt = isExpired ? Math.min(now, attempt.expiresAt) : now;

    const quizSnap = await db.collection('quizzes').doc(attempt.quizId).get();
    if (!quizSnap.exists) throw new ApiError(404, 'Quiz not found.', 'QUIZ_NOT_FOUND');
    const quiz = quizSnap.data() as QuizDocument;

    const [qSnap, kSnap] = await Promise.all([
      db.collection('questions').where('quizId', '==', attempt.quizId).get(),
      db.collection('questionKeys').where('quizId', '==', attempt.quizId).get(),
    ]);

    const questionSet = new Set(attempt.questionOrder);
    const questions = qSnap.docs
      .map((d) => d.data() as PublicQuestion)
      .filter((q) => questionSet.has(q.id));
    const keys = kSnap.docs
      .map((d) => d.data() as QuestionKey)
      .filter((k) => questionSet.has(k.questionId));

    const responsesDoc: AttemptResponsesDoc = respSnap.exists
      ? (respSnap.data() as AttemptResponsesDoc)
      : { attemptId, uid: attempt.uid, answers: {}, updatedAt: effectiveSubmittedAt };

    const computed = evaluateAttemptResponses({
      quiz,
      questions,
      keys,
      responsesDoc,
      attempt,
      submittedAt: effectiveSubmittedAt,
    });

    const resultId = newId('res');
    const resultRecord: ResultRecord = {
      ...computed,
      id: resultId,
      evaluationNotes: '',
      evaluationStatus: 'pending',
      released: false,
      createdAt: now,
      updatedAt: now,
    };

    const nextStatus = isExpired ? 'expired_submitted' : 'submitted';

    // Atomic transaction preventing double submission / race conditions
    const updatedAttempt = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(attemptRef);
      const freshData = fresh.data() as AttemptRecord;
      if (freshData.status === 'submitted' || freshData.status === 'expired_submitted') {
        return freshData;
      }
      const nextAttempt: AttemptRecord = {
        ...freshData,
        status: nextStatus,
        submittedAt: effectiveSubmittedAt,
        totalDurationSeconds: computed.completionTimeSeconds,
        activeTimeSeconds: computed.activeTimeSeconds,
        answeredCount: computed.correctCount + computed.incorrectCount,
        resultId,
        evaluationStatus: 'pending',
        released: false,
        updatedAt: now,
      };
      tx.set(attemptRef, nextAttempt);
      tx.set(db.collection('results').doc(resultId), resultRecord);
      return nextAttempt;
    });

    await writeNotification({
      recipientUid: 'admin',
      type: 'attempt_submitted',
      title: isExpired ? 'Attempt Auto-Submitted (Time Expired)' : 'Quiz Attempt Submitted',
      message: `${attempt.memberName} submitted ${attempt.quizTitle}. Ready for evaluation.`,
      quizId: attempt.quizId,
      scheduleId: attempt.scheduleId,
      resultId: updatedAttempt.resultId,
    });

    return updatedAttempt;
  }

  return {
    mode: 'firebase',

    async checkRateLimit(key: string, maxAttempts: number, windowMs: number): Promise<boolean> {
      const docKey = crypto.createHash('sha256').update(key).digest('hex').slice(0, 40);
      const ref = db.collection('rateLimits').doc(docKey);
      const now = Date.now();
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists ? (snap.data() as { count: number; resetAt: number }) : null;
        if (!data || now >= data.resetAt) {
          tx.set(ref, { count: 1, resetAt: now + windowMs });
          return true;
        }
        if (data.count >= maxAttempts) {
          return false;
        }
        tx.update(ref, { count: data.count + 1 });
        return true;
      });
    },

    async getUserByUid(uid: string): Promise<UserProfile | null> {
      const snap = await db.collection('users').doc(uid).get();
      return snap.exists ? (snap.data() as UserProfile) : null;
    },

    async lookupUidByUsername(usernameNormalized: string): Promise<string | null> {
      const docId = usernameDocKey(usernameNormalized);
      if (!docId) return null;
      const snap = await db.collection('usernames').doc(docId).get();
      return snap.exists ? ((snap.data() as { uid?: string }).uid ?? null) : null;
    },

    async getAuthEmailForUid(uid: string): Promise<string | null> {
      const snap = await db.collection('userAuthMeta').doc(uid).get();
      return snap.exists ? ((snap.data() as { authEmail?: string }).authEmail ?? null) : null;
    },

    async listUsers(): Promise<UserProfile[]> {
      const snap = await db.collection('users').get();
      return snap.docs
        .map((d) => d.data() as UserProfile)
        .sort((a, b) => a.slotNumber - b.slotNumber || a.createdAt - b.createdAt);
    },

    async updateLastLogin(uid: string): Promise<void> {
      await db.collection('users').doc(uid).update({ lastLoginAt: Date.now(), updatedAt: Date.now() });
    },

    async createMemberAccount({ name, username, password, contactEmail, actor }) {
      const usernameNormalized = normalizeUsername(username);
      const uKey = usernameDocKey(usernameNormalized);
      if (!uKey) throw new ApiError(400, 'Invalid username format.', 'INVALID_USERNAME');

      const settings = await this.getSettings();
      const users = await this.listUsers();
      const activeCount = users.filter((u) => u.active).length;
      if (activeCount >= settings.maxActiveAccounts) {
        throw new ApiError(
          409,
          `Maximum of ${settings.maxActiveAccounts} active accounts reached. Deactivate an account or increase slot limit in Settings.`,
          'ACCOUNT_LIMIT_REACHED'
        );
      }

      const existing = await db.collection('usernames').doc(uKey).get();
      if (existing.exists) {
        throw new ApiError(409, 'That username is already taken.', 'USERNAME_EXISTS');
      }

      const usedSlots = new Set(users.map((u) => u.slotNumber));
      let slotNumber = 1;
      while (usedSlots.has(slotNumber)) slotNumber += 1;

      const authEmail = deriveAuthEmail(usernameNormalized);
      const userRecord = await auth.createUser({
        email: authEmail,
        password,
        displayName: name.trim(),
        disabled: false,
      });
      await auth.setCustomUserClaims(userRecord.uid, { role: 'member' });

      const now = Date.now();
      const profile: UserProfile = {
        uid: userRecord.uid,
        name: name.trim(),
        username: username.trim().replace(/\s+/g, ' '),
        usernameNormalized,
        role: 'member',
        active: true,
        slotNumber,
        mustChangePassword: true,
        contactEmail: contactEmail?.trim() || '',
        createdAt: now,
        updatedAt: now,
      };

      const batch = db.batch();
      batch.set(db.collection('users').doc(userRecord.uid), profile);
      batch.set(db.collection('usernames').doc(uKey), { uid: userRecord.uid });
      batch.set(db.collection('userAuthMeta').doc(userRecord.uid), {
        uid: userRecord.uid,
        authEmail,
        usernameNormalized,
      });
      await batch.commit();

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MEMBER_CREATED',
        targetType: 'user',
        targetId: userRecord.uid,
        summary: `Created member account "${profile.name}" (@${profile.username}, Slot ${slotNumber}).`,
      });

      return { user: profile, temporaryPasswordUsed: true };
    },

    async updateMemberAccount({ uid, name, active, contactEmail, actor }) {
      const ref = db.collection('users').doc(uid);
      const snap = await ref.get();
      if (!snap.exists) throw new ApiError(404, 'Member account not found.', 'USER_NOT_FOUND');
      const existing = snap.data() as UserProfile;

      if (existing.role === 'admin' && active === false) {
        throw new ApiError(400, 'The primary admin account cannot be deactivated.', 'CANNOT_DEACTIVATE_ADMIN');
      }

      if (active === true && !existing.active) {
        const settings = await this.getSettings();
        const users = await this.listUsers();
        const activeCount = users.filter((u) => u.active).length;
        if (activeCount >= settings.maxActiveAccounts) {
          throw new ApiError(
            409,
            `All ${settings.maxActiveAccounts} active account slots are occupied.`,
            'ACCOUNT_LIMIT_REACHED'
          );
        }
      }

      const patch: Partial<UserProfile> = { updatedAt: Date.now() };
      if (name !== undefined) patch.name = name.trim();
      if (active !== undefined) patch.active = active;
      if (contactEmail !== undefined) patch.contactEmail = contactEmail.trim();

      await ref.update(patch);
      if (active !== undefined) {
        await auth.updateUser(uid, { disabled: !active });
        if (!active) await auth.revokeRefreshTokens(uid);
      }
      if (name !== undefined) {
        await auth.updateUser(uid, { displayName: name.trim() });
      }

      const updated = { ...existing, ...patch };
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: active === false ? 'MEMBER_DEACTIVATED' : active === true ? 'MEMBER_ACTIVATED' : 'MEMBER_UPDATED',
        targetType: 'user',
        targetId: uid,
        summary: `Updated account "${updated.name}".`,
      });
      return updated;
    },

    async resetMemberPassword({ uid, newPassword, mustChangePassword, actor }) {
      const target = await this.getUserByUid(uid);
      if (!target) throw new ApiError(404, 'User not found.', 'USER_NOT_FOUND');
      await auth.updateUser(uid, { password: newPassword });
      await auth.revokeRefreshTokens(uid);
      await db.collection('users').doc(uid).update({
        mustChangePassword,
        updatedAt: Date.now(),
      });
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MEMBER_PASSWORD_RESET',
        targetType: 'user',
        targetId: uid,
        summary: `Reset password for "${target.name}" (password change prompt: ${mustChangePassword}).`,
      });
    },

    async clearMustChangePassword(uid: string) {
      await db.collection('users').doc(uid).update({
        mustChangePassword: false,
        updatedAt: Date.now(),
      });
    },

    async createRecoveryRequest({ usernameInput, note }) {
      const normalized = normalizeUsername(usernameInput);
      const matchedUid = await this.lookupUidByUsername(normalized);
      const matchedUser = matchedUid ? await this.getUserByUid(matchedUid) : null;
      const id = newId('rec');
      const req: PasswordRecoveryRequest = {
        id,
        usernameInput: usernameInput.trim(),
        matchedUid: matchedUser?.uid,
        matchedName: matchedUser?.name,
        note: note?.trim(),
        status: 'pending',
        createdAt: Date.now(),
      };
      await db.collection('passwordRecoveryRequests').doc(id).set(req);
      await writeNotification({
        recipientUid: 'admin',
        type: 'recovery_request',
        title: 'Password Recovery Request',
        message: `Recovery requested for username "${usernameInput.trim()}".`,
      });
    },

    async listRecoveryRequests(): Promise<PasswordRecoveryRequest[]> {
      const snap = await db.collection('passwordRecoveryRequests').get();
      return snap.docs
        .map((d) => d.data() as PasswordRecoveryRequest)
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    async resolveRecoveryRequest({ id, status, actor }) {
      const ref = db.collection('passwordRecoveryRequests').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw new ApiError(404, 'Recovery request not found.');
      await ref.update({
        status,
        resolvedAt: Date.now(),
        resolvedBy: actor.name,
      });
    },

    async ensurePrebuiltQuizzesSeeded(): Promise<void> {
      if (seededChecked) return;
      const existing = await db.collection('quizzes').doc(PREBUILT_QUIZ_BUNDLES[0].quiz.id).get();
      if (existing.exists) {
        seededChecked = true;
        return;
      }

      const now = Date.now();
      for (const bundle of PREBUILT_QUIZ_BUNDLES) {
        const batch = db.batch();
        const quizDoc: QuizDocument = {
          ...bundle.quiz,
          createdAt: now,
          updatedAt: now,
        };
        batch.set(db.collection('quizzes').doc(quizDoc.id), quizDoc, { merge: true });

        for (const q of bundle.questions) {
          const publicQ: PublicQuestion = {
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
          const keyQ: QuestionKey = {
            questionId: q.id,
            quizId: q.quizId,
            correctOptionId: q.correctOptionId,
            explanation: q.explanation,
            referenceUrl: q.referenceUrl,
            topic: q.topic,
            difficulty: q.difficulty,
            marks: q.marks,
          };
          batch.set(db.collection('questions').doc(q.id), publicQ, { merge: true });
          batch.set(db.collection('questionKeys').doc(q.id), keyQ, { merge: true });
        }
        await batch.commit();
      }
      seededChecked = true;
    },

    async listQuizzes(): Promise<QuizDocument[]> {
      const snap = await db.collection('quizzes').get();
      return snap.docs
        .map((d) => d.data() as QuizDocument)
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    },

    async getQuizById(quizId: string): Promise<QuizDocument | null> {
      const snap = await db.collection('quizzes').doc(quizId).get();
      return snap.exists ? (snap.data() as QuizDocument) : null;
    },

    async updateQuiz(quizId, patch, actor) {
      const ref = db.collection('quizzes').doc(quizId);
      const snap = await ref.get();
      if (!snap.exists) throw new ApiError(404, 'Quiz not found.');
      const nextPatch = { ...patch, updatedAt: Date.now() };
      await ref.update(nextPatch);
      const updated = { ...(snap.data() as QuizDocument), ...nextPatch };
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUIZ_UPDATED',
        targetType: 'quiz',
        targetId: quizId,
        summary: `Updated quiz "${updated.title}".`,
      });
      return updated;
    },

    async duplicateQuiz(quizId, actor) {
      const original = await this.getQuizById(quizId);
      if (!original) throw new ApiError(404, 'Quiz not found.');
      const questions = await this.listAdminQuestions(quizId);
      const quizzes = await this.listQuizzes();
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
        order: quizzes.length + 1,
        createdAt: now,
        updatedAt: now,
      };
      const batch = db.batch();
      batch.set(db.collection('quizzes').doc(copyId), copyDoc);
      questions.forEach((q, idx) => {
        const qId = newId('q');
        const publicQ: PublicQuestion = {
          id: qId,
          quizId: copyId,
          order: idx + 1,
          difficulty: q.difficulty,
          topic: q.topic,
          type: q.type,
          prompt: q.prompt,
          ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
          options: q.options,
          marks: q.marks,
          active: q.active,
        };
        const keyQ: QuestionKey = {
          questionId: qId,
          quizId: copyId,
          correctOptionId: q.correctOptionId,
          explanation: q.explanation,
          referenceUrl: q.referenceUrl,
          topic: q.topic,
          difficulty: q.difficulty,
          marks: q.marks,
        };
        batch.set(db.collection('questions').doc(qId), publicQ);
        batch.set(db.collection('questionKeys').doc(qId), keyQ);
      });
      await batch.commit();

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUIZ_DUPLICATED',
        targetType: 'quiz',
        targetId: copyId,
        summary: `Duplicated quiz "${original.title}" -> "${copyDoc.title}".`,
      });
      return copyDoc;
    },

    async listAdminQuestions(quizId?: string): Promise<AdminQuestion[]> {
      const qQuery = quizId
        ? db.collection('questions').where('quizId', '==', quizId)
        : db.collection('questions');
      const kQuery = quizId
        ? db.collection('questionKeys').where('quizId', '==', quizId)
        : db.collection('questionKeys');

      const [qSnap, kSnap] = await Promise.all([qQuery.get(), kQuery.get()]);
      const keyMap = new Map(kSnap.docs.map((d) => [d.id, d.data() as QuestionKey]));

      return qSnap.docs
        .map((d) => {
          const q = d.data() as PublicQuestion;
          const k = keyMap.get(q.id);
          return {
            ...q,
            correctOptionId: (k?.correctOptionId ?? 'a') as OptionId,
            explanation: k?.explanation ?? '',
            referenceUrl: k?.referenceUrl,
          };
        })
        .sort((a, b) => a.quizId.localeCompare(b.quizId) || a.order - b.order);
    },

    async listPublicQuestions(quizId: string): Promise<PublicQuestion[]> {
      const snap = await db.collection('questions').where('quizId', '==', quizId).get();
      return snap.docs
        .map((d) => d.data() as PublicQuestion)
        .filter((q) => q.active)
        .sort((a, b) => a.order - b.order);
    },

    async listQuestionKeys(quizId: string): Promise<QuestionKey[]> {
      const snap = await db.collection('questionKeys').where('quizId', '==', quizId).get();
      return snap.docs.map((d) => d.data() as QuestionKey);
    },

    async createQuestion(input, actor) {
      const existing = await this.listAdminQuestions(input.quizId);
      const id = newId('q');
      const order = existing.length + 1;
      const publicQ: PublicQuestion = {
        id,
        quizId: input.quizId,
        order,
        difficulty: input.difficulty,
        topic: input.topic,
        type: input.type,
        prompt: input.prompt,
        ...(input.codeSnippet ? { codeSnippet: input.codeSnippet } : {}),
        options: input.options,
        marks: input.marks || 1,
        active: true,
      };
      const keyQ: QuestionKey = {
        questionId: id,
        quizId: input.quizId,
        correctOptionId: input.correctOptionId,
        explanation: input.explanation,
        referenceUrl: input.referenceUrl,
        topic: input.topic,
        difficulty: input.difficulty,
        marks: input.marks || 1,
      };
      const batch = db.batch();
      batch.set(db.collection('questions').doc(id), publicQ);
      batch.set(db.collection('questionKeys').doc(id), keyQ);
      await batch.commit();
      await recomputeQuizTotals(input.quizId);
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUESTION_CREATED',
        targetType: 'question',
        targetId: id,
        summary: `Added question to ${input.quizId} (${input.topic}).`,
      });
      return { ...publicQ, correctOptionId: input.correctOptionId, explanation: input.explanation, referenceUrl: input.referenceUrl };
    },

    async updateQuestion(questionId, patch, actor) {
      const qRef = db.collection('questions').doc(questionId);
      const kRef = db.collection('questionKeys').doc(questionId);
      const [qSnap, kSnap] = await Promise.all([qRef.get(), kRef.get()]);
      if (!qSnap.exists || !kSnap.exists) throw new ApiError(404, 'Question not found.');
      const curQ = qSnap.data() as PublicQuestion;
      const curK = kSnap.data() as QuestionKey;

      const publicPatch: Partial<PublicQuestion> = {};
      if (patch.difficulty !== undefined) publicPatch.difficulty = patch.difficulty;
      if (patch.topic !== undefined) publicPatch.topic = patch.topic;
      if (patch.type !== undefined) publicPatch.type = patch.type;
      if (patch.prompt !== undefined) publicPatch.prompt = patch.prompt;
      if (patch.codeSnippet !== undefined) publicPatch.codeSnippet = patch.codeSnippet;
      if (patch.options !== undefined) publicPatch.options = patch.options;
      if (patch.marks !== undefined) publicPatch.marks = patch.marks;
      if (patch.active !== undefined) publicPatch.active = patch.active;

      const keyPatch: Partial<QuestionKey> = {};
      if (patch.correctOptionId !== undefined) keyPatch.correctOptionId = patch.correctOptionId;
      if (patch.explanation !== undefined) keyPatch.explanation = patch.explanation;
      if (patch.referenceUrl !== undefined) keyPatch.referenceUrl = patch.referenceUrl;
      if (patch.topic !== undefined) keyPatch.topic = patch.topic;
      if (patch.difficulty !== undefined) keyPatch.difficulty = patch.difficulty;
      if (patch.marks !== undefined) keyPatch.marks = patch.marks;

      const batch = db.batch();
      if (Object.keys(publicPatch).length > 0) batch.update(qRef, publicPatch);
      if (Object.keys(keyPatch).length > 0) batch.update(kRef, keyPatch);
      await batch.commit();
      await recomputeQuizTotals(curQ.quizId);

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUESTION_UPDATED',
        targetType: 'question',
        targetId: questionId,
        summary: `Updated question ${questionId} in ${curQ.quizId}.`,
      });

      const mergedQ = { ...curQ, ...publicPatch };
      const mergedK = { ...curK, ...keyPatch };
      return {
        ...mergedQ,
        correctOptionId: mergedK.correctOptionId,
        explanation: mergedK.explanation,
        referenceUrl: mergedK.referenceUrl,
      };
    },

    async deleteQuestion(questionId, actor) {
      const qRef = db.collection('questions').doc(questionId);
      const qSnap = await qRef.get();
      if (!qSnap.exists) throw new ApiError(404, 'Question not found.');
      const quizId = (qSnap.data() as PublicQuestion).quizId;
      const batch = db.batch();
      batch.delete(qRef);
      batch.delete(db.collection('questionKeys').doc(questionId));
      await batch.commit();
      await recomputeQuizTotals(quizId);
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'QUESTION_DELETED',
        targetType: 'question',
        targetId: questionId,
        summary: `Deleted question ${questionId} from ${quizId}.`,
      });
    },

    async listSchedules(): Promise<ScheduleRecord[]> {
      const snap = await db.collection('schedules').get();
      return snap.docs
        .map((d) => d.data() as ScheduleRecord)
        .sort((a, b) => b.startAt - a.startAt);
    },

    async getScheduleById(scheduleId: string): Promise<ScheduleRecord | null> {
      const snap = await db.collection('schedules').doc(scheduleId).get();
      return snap.exists ? (snap.data() as ScheduleRecord) : null;
    },

    async createSchedule({ quizId, title, instructions, participantUids, startAt, endAt, publish, actor }) {
      const quiz = await this.getQuizById(quizId);
      if (!quiz) throw new ApiError(404, 'Quiz not found.');
      if (!quiz.active) throw new ApiError(400, 'Cannot schedule an inactive quiz.');

      const users = await this.listUsers();
      const memberMap = new Map(users.filter((u) => u.role === 'member').map((u) => [u.uid, u]));
      const validUids = Array.from(new Set(participantUids)).filter((uid) => memberMap.has(uid));
      if (validUids.length === 0) {
        throw new ApiError(400, 'Select at least one valid team member.');
      }

      const participantNames: Record<string, string> = {};
      for (const uid of validUids) participantNames[uid] = memberMap.get(uid)!.name;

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
      await db.collection('schedules').doc(id).set(record);

      if (publish) {
        for (const uid of validUids) {
          await writeNotification({
            recipientUid: uid,
            type: 'schedule_published',
            title: 'New Quiz Scheduled',
            message: `${quiz.shortTitle}: "${record.title}" is now scheduled.`,
            scheduleId: id,
            quizId,
          });
        }
      }

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: publish ? 'SCHEDULE_PUBLISHED' : 'SCHEDULE_DRAFTED',
        targetType: 'schedule',
        targetId: id,
        summary: `${publish ? 'Published' : 'Created draft'} schedule "${record.title}" for ${validUids.length} member(s).`,
      });
      return record;
    },

    async updateSchedule(scheduleId, patch, actor) {
      const ref = db.collection('schedules').doc(scheduleId);
      const snap = await ref.get();
      if (!snap.exists) throw new ApiError(404, 'Schedule not found.');
      const existing = snap.data() as ScheduleRecord;
      const now = Date.now();

      if (existing.status !== 'draft' && now >= existing.startAt && patch.status !== 'cancelled') {
        throw new ApiError(
          400,
          'Active or past schedules cannot be edited directly. Use Individual Rescheduling for absent members.',
          'SCHEDULE_ALREADY_STARTED'
        );
      }

      const next: ScheduleRecord = {
        ...existing,
        ...patch,
        updatedAt: now,
      };
      if (patch.participantUids) {
        const users = await this.listUsers();
        const nameMap: Record<string, string> = {};
        for (const uid of patch.participantUids) {
          const found = users.find((u) => u.uid === uid);
          if (found) nameMap[uid] = found.name;
        }
        next.participantNames = nameMap;
      }
      if (existing.status === 'draft' && patch.status === 'scheduled') {
        next.publishedAt = now;
      }

      await ref.set(next);

      if (patch.status === 'cancelled') {
        for (const uid of next.participantUids) {
          await writeNotification({
            recipientUid: uid,
            type: 'schedule_cancelled',
            title: 'Quiz Schedule Cancelled',
            message: `Schedule "${next.title}" has been cancelled by the team leader.`,
            scheduleId,
            quizId: next.quizId,
          });
        }
      } else if (existing.status === 'draft' && patch.status === 'scheduled') {
        for (const uid of next.participantUids) {
          await writeNotification({
            recipientUid: uid,
            type: 'schedule_published',
            title: 'New Quiz Scheduled',
            message: `${next.quizTitle}: "${next.title}" is now live on your schedule.`,
            scheduleId,
            quizId: next.quizId,
          });
        }
      }

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: patch.status === 'cancelled' ? 'SCHEDULE_CANCELLED' : 'SCHEDULE_UPDATED',
        targetType: 'schedule',
        targetId: scheduleId,
        summary: `Updated schedule "${next.title}" (${next.status}).`,
      });
      return next;
    },

    async finalizeExpiredAttempts(): Promise<number> {
      const now = Date.now();
      const snap = await db.collection('attempts').where('status', '==', 'in_progress').get();
      let count = 0;
      for (const doc of snap.docs) {
        const att = doc.data() as AttemptRecord;
        if (now >= att.expiresAt) {
          try {
            await finalizeSingleAttemptTx(att.id, true);
            count += 1;
          } catch (err) {
            console.error('[finalizeExpiredAttempts] failed for', att.id, err);
          }
        }
      }
      return count;
    },

    async listAttempts(): Promise<AttemptRecord[]> {
      const snap = await db.collection('attempts').get();
      return snap.docs
        .map((d) => d.data() as AttemptRecord)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async getAttemptById(attemptId: string): Promise<AttemptRecord | null> {
      const snap = await db.collection('attempts').doc(attemptId).get();
      return snap.exists ? (snap.data() as AttemptRecord) : null;
    },

    async getAttemptResponses(attemptId: string): Promise<AttemptResponsesDoc | null> {
      const snap = await db.collection('attemptResponses').doc(attemptId).get();
      return snap.exists ? (snap.data() as AttemptResponsesDoc) : null;
    },

    async startOrResumeAttempt({ scheduleId, member }) {
      const now = Date.now();
      const schedule = await this.getScheduleById(scheduleId);
      if (!schedule) throw new ApiError(404, 'Schedule not found.', 'SCHEDULE_NOT_FOUND');
      if (schedule.status === 'draft' || schedule.status === 'cancelled') {
        throw new ApiError(403, 'This quiz schedule is not available.', 'SCHEDULE_UNAVAILABLE');
      }
      if (!schedule.participantUids.includes(member.uid)) {
        throw new ApiError(403, 'You are not assigned to this quiz schedule.', 'NOT_ASSIGNED');
      }

      const existingSnap = await db
        .collection('attempts')
        .where('scheduleId', '==', scheduleId)
        .where('uid', '==', member.uid)
        .get();
      const existingAttempts = existingSnap.docs
        .map((d) => d.data() as AttemptRecord)
        .sort((a, b) => b.version - a.version || b.updatedAt - a.updatedAt);

      const latest = existingAttempts[0];
      if (latest) {
        if (latest.status === 'submitted' || latest.status === 'expired_submitted') {
          throw new ApiError(
            409,
            'You have already submitted this quiz. Results will be announced soon.',
            'ALREADY_SUBMITTED'
          );
        }
        if (latest.status === 'absent') {
          throw new ApiError(
            403,
            'This attempt was marked absent. Ask the team leader for rescheduling.',
            'MARKED_ABSENT'
          );
        }
        if (latest.status === 'in_progress') {
          if (now >= latest.expiresAt) {
            await finalizeSingleAttemptTx(latest.id, true);
            throw new ApiError(
              409,
              'Your examination time expired and your responses were automatically submitted.',
              'ATTEMPT_EXPIRED'
            );
          }
          const [questions, respDoc] = await Promise.all([
            this.listPublicQuestions(schedule.quizId),
            this.getAttemptResponses(latest.id),
          ]);
          const orderedQuestions = orderQuestionsForAttempt(questions, latest);
          return {
            attempt: latest,
            questions: orderedQuestions,
            responses: respDoc ?? { attemptId: latest.id, uid: member.uid, answers: {}, updatedAt: now },
            serverNow: now,
          };
        }
      }

      // Starting a brand-new attempt: enforce server-side start & deadline window strictly!
      if (now < schedule.startAt) {
        throw new ApiError(403, 'This examination has not started yet.', 'EXAM_NOT_STARTED');
      }
      if (now >= schedule.endAt) {
        throw new ApiError(403, 'The examination window has ended.', 'EXAM_WINDOW_ENDED');
      }

      // Prevent simultaneous in-progress attempts across any quiz
      const activeOther = await db
        .collection('attempts')
        .where('uid', '==', member.uid)
        .where('status', '==', 'in_progress')
        .get();
      for (const doc of activeOther.docs) {
        const other = doc.data() as AttemptRecord;
        if (now >= other.expiresAt) {
          await finalizeSingleAttemptTx(other.id, true);
        } else {
          throw new ApiError(
            409,
            `You already have an active attempt in progress (${other.quizTitle}). Complete it first.`,
            'SIMULTANEOUS_ATTEMPT_BLOCKED'
          );
        }
      }

      const quiz = await this.getQuizById(schedule.quizId);
      if (!quiz) throw new ApiError(404, 'Quiz not found.');
      const questions = await this.listPublicQuestions(quiz.id);
      if (questions.length === 0) throw new ApiError(400, 'Quiz has no active questions.');

      const attemptId = newId('att');
      const expiresAt = Math.min(schedule.endAt, now + quiz.durationMinutes * 60 * 1000);
      const shuffledQs = seededShuffle(questions, `${attemptId}:${member.uid}:qs`);
      const questionOrder = shuffledQs.map((q) => q.id);
      const optionOrders: Record<string, OptionId[]> = {};
      for (const q of shuffledQs) {
        optionOrders[q.id] = seededShuffle(
          q.options.map((o) => o.id),
          `${attemptId}:${q.id}:opts`
        );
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
        questionOrder,
        optionOrders,
        totalQuestions: shuffledQs.length,
        answeredCount: 0,
        markedForReviewCount: 0,
        currentQuestionIndex: 0,
        tabHiddenCount: 0,
        isRetake: Boolean(schedule.isIndividualReschedule || latest?.status === 'retake_authorized'),
        version: latest ? latest.version + 1 : 1,
        updatedAt: now,
      };

      const responses: AttemptResponsesDoc = {
        attemptId,
        uid: member.uid,
        answers: {},
        updatedAt: now,
      };

      const batch = db.batch();
      batch.set(db.collection('attempts').doc(attemptId), attempt);
      batch.set(db.collection('attemptResponses').doc(attemptId), responses);
      await batch.commit();

      return {
        attempt,
        questions: orderQuestionsForAttempt(questions, attempt),
        responses,
        serverNow: now,
      };
    },

    async saveAttemptResponses({ attemptId, member, input }: { attemptId: string; member: UserProfile; input: SaveResponseInput }) {
      const attemptRef = db.collection('attempts').doc(attemptId);
      const respRef = db.collection('attemptResponses').doc(attemptId);
      const [attSnap, respSnap] = await Promise.all([attemptRef.get(), respRef.get()]);
      if (!attSnap.exists) throw new ApiError(404, 'Attempt not found.', 'ATTEMPT_NOT_FOUND');
      const attempt = attSnap.data() as AttemptRecord;
      if (attempt.uid !== member.uid) {
        throw new ApiError(403, 'You cannot modify another member’s attempt.', 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') {
        throw new ApiError(409, 'This attempt has already been finalized.', 'ALREADY_FINALIZED');
      }

      const now = Date.now();
      if (now >= attempt.expiresAt) {
        const finalized = await finalizeSingleAttemptTx(attemptId, true);
        return { attempt: finalized, serverNow: now, expired: true };
      }

      const validIds = new Set(attempt.questionOrder);
      const respDoc: AttemptResponsesDoc = respSnap.exists
        ? (respSnap.data() as AttemptResponsesDoc)
        : { attemptId, uid: member.uid, answers: {}, updatedAt: now };

      const answers = { ...respDoc.answers };
      for (const u of input.updates) {
        if (!validIds.has(u.questionId)) continue;
        const prev = answers[u.questionId] ?? {
          questionId: u.questionId,
          selectedOptionId: null,
          markedForReview: false,
          firstViewedAt: null,
          lastInteractionAt: null,
          activeTimeSeconds: 0,
          visitCount: 0,
          updatedAt: now,
        };
        const clampedDelta = Math.min(180, Math.max(0, u.activeTimeDeltaSeconds || 0));
        answers[u.questionId] = {
          questionId: u.questionId,
          selectedOptionId:
            u.selectedOptionId !== undefined ? u.selectedOptionId : prev.selectedOptionId,
          markedForReview:
            u.markedForReview !== undefined ? u.markedForReview : prev.markedForReview,
          firstViewedAt: prev.firstViewedAt ?? (u.visited || clampedDelta > 0 ? now : null),
          lastInteractionAt: now,
          activeTimeSeconds: Math.round((prev.activeTimeSeconds + clampedDelta) * 10) / 10,
          visitCount: u.visited ? prev.visitCount + 1 : prev.visitCount,
          updatedAt: now,
        };
      }

      const values = Object.values(answers);
      const answeredCount = values.filter((v) => v.selectedOptionId !== null).length;
      const markedForReviewCount = values.filter((v) => v.markedForReview).length;
      const activeTimeSeconds = Math.round(
        values.reduce((sum, v) => sum + v.activeTimeSeconds, 0) * 10
      ) / 10;

      const updatedAttempt: AttemptRecord = {
        ...attempt,
        answeredCount,
        markedForReviewCount,
        activeTimeSeconds,
        currentQuestionIndex:
          input.currentQuestionIndex !== undefined
            ? Math.min(Math.max(0, input.currentQuestionIndex), Math.max(0, attempt.totalQuestions - 1))
            : attempt.currentQuestionIndex,
        tabHiddenCount: attempt.tabHiddenCount + (input.tabHiddenIncrement ?? 0),
        updatedAt: now,
      };

      const batch = db.batch();
      batch.set(respRef, { ...respDoc, answers, updatedAt: now });
      batch.set(attemptRef, updatedAttempt);
      await batch.commit();

      return { attempt: updatedAttempt, serverNow: now, expired: false };
    },

    async submitAttempt({ attemptId, member, forceExpired }) {
      const attempt = await this.getAttemptById(attemptId);
      if (!attempt) throw new ApiError(404, 'Attempt not found.', 'ATTEMPT_NOT_FOUND');
      if (attempt.uid !== member.uid) {
        throw new ApiError(403, 'You cannot submit another member’s attempt.', 'FORBIDDEN');
      }
      if (attempt.status === 'submitted' || attempt.status === 'expired_submitted') {
        throw new ApiError(409, 'This attempt was already submitted.', 'ALREADY_SUBMITTED');
      }
      const finalized = await finalizeSingleAttemptTx(attemptId, Boolean(forceExpired));
      return {
        attempt: finalized,
        serverNow: Date.now(),
        message: 'Your responses have been recorded. Results will be announced soon.',
      };
    },

    async markMemberAbsent({ scheduleId, uid, attendanceNote, actor }) {
      const schedule = await this.getScheduleById(scheduleId);
      if (!schedule) throw new ApiError(404, 'Schedule not found.');
      const member = await this.getUserByUid(uid);
      if (!member) throw new ApiError(404, 'Member not found.');

      const existing = await db
        .collection('attempts')
        .where('scheduleId', '==', scheduleId)
        .where('uid', '==', uid)
        .get();
      if (
        existing.docs.some((d) => {
          const s = (d.data() as AttemptRecord).status;
          return s === 'submitted' || s === 'expired_submitted';
        })
      ) {
        throw new ApiError(409, 'Member already submitted this quiz.');
      }

      const now = Date.now();
      const id = newId('att');
      const record: AttemptRecord = {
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
        updatedAt: now,
      };
      await db.collection('attempts').doc(id).set(record);
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MEMBER_MARKED_ABSENT',
        targetType: 'attempt',
        targetId: id,
        summary: `Marked ${member.name} absent for "${schedule.title}". Note: ${attendanceNote}`,
      });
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
      const original = await this.getScheduleById(originalScheduleId);
      if (!original) throw new ApiError(404, 'Original schedule not found.');
      const member = await this.getUserByUid(uid);
      if (!member) throw new ApiError(404, 'Member not found.');

      const attemptsSnap = await db
        .collection('attempts')
        .where('scheduleId', '==', originalScheduleId)
        .where('uid', '==', uid)
        .get();
      const priorSubmitted = attemptsSnap.docs.some((d) => {
        const st = (d.data() as AttemptRecord).status;
        return st === 'submitted' || st === 'expired_submitted';
      });
      if (priorSubmitted && !authorizeRetake) {
        throw new ApiError(
          409,
          'This member has already submitted an attempt. Check "Explicitly authorize retake" to issue a new attempt without overwriting their previous submission.',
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

      const batch = db.batch();
      batch.set(db.collection('schedules').doc(newScheduleId), newSchedule);
      batch.set(db.collection('rescheduleHistory').doc(historyId), history);
      await batch.commit();

      await writeNotification({
        recipientUid: uid,
        type: authorizeRetake ? 'retake_authorized' : 'attempt_rescheduled',
        title: authorizeRetake ? 'Retake Attempt Authorized' : 'Quiz Attempt Rescheduled',
        message: `${original.quizTitle} has been rescheduled for you. Reason: ${reason.trim()}`,
        scheduleId: newScheduleId,
        quizId: original.quizId,
      });

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: authorizeRetake ? 'RETAKE_AUTHORIZED' : 'ATTEMPT_RESCHEDULED',
        targetType: 'schedule',
        targetId: newScheduleId,
        summary: `Rescheduled "${original.quizTitle}" for ${member.name}. Original attempt preserved.`,
      });

      return { schedule: newSchedule, history };
    },

    async listRescheduleHistory(uid?: string): Promise<RescheduleHistoryRecord[]> {
      const q = uid
        ? db.collection('rescheduleHistory').where('uid', '==', uid)
        : db.collection('rescheduleHistory');
      const snap = await q.get();
      return snap.docs
        .map((d) => d.data() as RescheduleHistoryRecord)
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    async listResults(filter?: { uid?: string; releasedOnly?: boolean }): Promise<ResultRecord[]> {
      let query: FirebaseFirestore.Query = db.collection('results');
      if (filter?.uid) query = query.where('uid', '==', filter.uid);
      if (filter?.releasedOnly) query = query.where('released', '==', true);
      const snap = await query.get();
      return snap.docs
        .map((d) => d.data() as ResultRecord)
        .sort((a, b) => b.submittedAt - a.submittedAt);
    },

    async getResultById(resultId: string): Promise<ResultRecord | null> {
      const snap = await db.collection('results').doc(resultId).get();
      return snap.exists ? (snap.data() as ResultRecord) : null;
    },

    async evaluateResult({ resultId, evaluationNotes, evaluationStatus, actor }) {
      const ref = db.collection('results').doc(resultId);
      const snap = await ref.get();
      if (!snap.exists) throw new ApiError(404, 'Result not found.');
      const existing = snap.data() as ResultRecord;
      const now = Date.now();
      const nextStatus: EvaluationStatus = evaluationStatus ?? existing.evaluationStatus;
      const updated: ResultRecord = {
        ...existing,
        evaluationNotes: evaluationNotes ?? existing.evaluationNotes,
        evaluationStatus: nextStatus,
        evaluatedAt: now,
        evaluatedBy: actor.name,
        updatedAt: now,
      };
      const batch = db.batch();
      batch.set(ref, updated);
      batch.update(db.collection('attempts').doc(existing.attemptId), {
        evaluationStatus: nextStatus,
        updatedAt: now,
      });
      await batch.commit();
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'RESULT_EVALUATED',
        targetType: 'result',
        targetId: resultId,
        summary: `Updated evaluation for ${existing.memberName} – ${existing.quizTitle} (${nextStatus}).`,
      });
      return updated;
    },

    async releaseResults({ resultIds, release, actor }) {
      const now = Date.now();
      let updatedCount = 0;
      for (const resultId of resultIds) {
        const ref = db.collection('results').doc(resultId);
        const snap = await ref.get();
        if (!snap.exists) continue;
        const existing = snap.data() as ResultRecord;
        const batch = db.batch();
        batch.update(ref, {
          released: release,
          releasedAt: release ? now : null,
          releasedBy: release ? actor.name : null,
          evaluationStatus: release && existing.evaluationStatus === 'pending' ? 'approved' : existing.evaluationStatus,
          updatedAt: now,
        });
        batch.update(db.collection('attempts').doc(existing.attemptId), {
          released: release,
          updatedAt: now,
        });
        await batch.commit();

        if (release && !existing.released) {
          await writeNotification({
            recipientUid: existing.uid,
            type: 'result_released',
            title: 'Quiz Result Released',
            message: `Your result and performance analytics for ${existing.quizTitle} are now available.`,
            quizId: existing.quizId,
            resultId,
          });
        }
        updatedCount += 1;
      }

      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: release ? 'RESULTS_RELEASED' : 'RESULTS_HIDDEN',
        targetType: 'result',
        targetId: resultIds.join(',').slice(0, 120),
        summary: `${release ? 'Released' : 'Hid'} ${updatedCount} result(s).`,
      });
      return updatedCount;
    },

    async listNotifications(recipientUid: string): Promise<NotificationRecord[]> {
      const snap = await db.collection('notifications').where('recipientUid', '==', recipientUid).get();
      return snap.docs
        .map((d) => d.data() as NotificationRecord)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50);
    },

    async markNotificationRead(notificationId, recipientUid, isAdmin) {
      const ref = db.collection('notifications').doc(notificationId);
      const snap = await ref.get();
      if (!snap.exists) return;
      const n = snap.data() as NotificationRecord;
      if (!isAdmin && n.recipientUid !== recipientUid) {
        throw new ApiError(403, 'Not authorized.');
      }
      await ref.update({ read: true });
    },

    createAuditLog: writeAudit,

    async listAuditLogs(limit = 50): Promise<AuditLogRecord[]> {
      const snap = await db.collection('auditLogs').get();
      return snap.docs
        .map((d) => d.data() as AuditLogRecord)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit);
    },

    async getSettings(): Promise<PortalSettings> {
      const snap = await db.collection('settings').doc('portal').get();
      if (!snap.exists) {
        await db.collection('settings').doc('portal').set(DEFAULT_SETTINGS);
        return DEFAULT_SETTINGS;
      }
      return snap.data() as PortalSettings;
    },

    async updateSettings(patch, actor): Promise<PortalSettings> {
      const current = await this.getSettings();
      const next: PortalSettings = {
        ...current,
        ...patch,
        updatedAt: Date.now(),
        updatedBy: actor.name,
      };
      await db.collection('settings').doc('portal').set(next);
      await writeAudit({
        actorUid: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'SETTINGS_UPDATED',
        targetType: 'settings',
        targetId: 'portal',
        summary: `Updated portal settings (Git ${next.gitWeight}% / Prompt ${next.promptWeight}%, Max slots ${next.maxActiveAccounts}).`,
      });
      return next;
    },
  };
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
      const orderedOpts = optOrder.map((oid) => optMap.get(oid)).filter((o): o is NonNullable<typeof o> => Boolean(o));
      return { ...q, options: orderedOpts.length === q.options.length ? orderedOpts : q.options };
    })
    .filter((q): q is PublicQuestion => Boolean(q));
}
