import { z } from 'zod';

const optionIdSchema = z.enum(['a', 'b', 'c', 'd']);
const difficultySchema = z.enum(['easy', 'medium', 'hard']);
const questionTypeSchema = z.enum(['mcq', 'scenario', 'code', 'troubleshooting']);

export const loginSchema = z.object({
  username: z.string().trim().min(2, 'Enter your username.').max(64),
  password: z.string().min(1, 'Enter your password.').max(128),
  loginMode: z.enum(['admin', 'member']),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(128),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters.')
    .max(128)
    .regex(/[A-Za-z]/, 'Include at least one letter.')
    .regex(/[0-9]/, 'Include at least one number.'),
});

export const recoveryRequestSchema = z.object({
  username: z.string().trim().min(2, 'Enter your username.').max(64),
  note: z.string().trim().max(400).optional(),
});

export const createMemberSchema = z.object({
  name: z.string().trim().min(2, 'Full name is required.').max(80),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(48)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9 ._'-]*$/, 'Use letters, numbers, spaces, dots, hyphens, or underscores.'),
  password: z
    .string()
    .min(8, 'Initial password must be at least 8 characters.')
    .max(128)
    .optional(),
  contactEmail: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
});

export const updateMemberSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  active: z.boolean().optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal('')),
});

export const resetMemberPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters.').max(128).optional(),
  mustChangePassword: z.boolean().optional(),
});

export const updateQuizSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  shortTitle: z.string().trim().min(2).max(40).optional(),
  description: z.string().trim().min(10).max(800).optional(),
  difficulty: z.enum(['Foundations', 'Intermediate', 'Advanced']).optional(),
  durationMinutes: z.number().int().min(5).max(120).optional(),
  active: z.boolean().optional(),
});

export const questionOptionSchema = z.object({
  id: optionIdSchema,
  text: z.string().trim().min(1, 'Option text cannot be empty.').max(500),
});

export const createQuestionSchema = z.object({
  quizId: z.string().trim().min(2).max(80),
  difficulty: difficultySchema,
  topic: z.string().trim().min(2).max(80),
  type: questionTypeSchema,
  prompt: z.string().trim().min(10, 'Question prompt is too short.').max(1500),
  codeSnippet: z.string().max(2500).optional(),
  options: z
    .array(questionOptionSchema)
    .length(4, 'Provide exactly 4 options (a, b, c, d).')
    .refine((opts) => new Set(opts.map((o) => o.id)).size === 4, 'Options must have unique IDs a, b, c, d.'),
  correctOptionId: optionIdSchema,
  explanation: z.string().trim().min(10, 'Include a clear explanation.').max(1500),
  referenceUrl: z.string().trim().url('Provide a valid reference URL.').optional().or(z.literal('')),
  marks: z.number().min(0.5).max(10).default(1),
});

export const updateQuestionSchema = createQuestionSchema.partial().extend({
  active: z.boolean().optional(),
});

export const createScheduleSchema = z
  .object({
    quizId: z.string().trim().min(2).max(80),
    title: z.string().trim().min(3, 'Schedule title is required.').max(120),
    instructions: z.string().trim().max(1000).optional(),
    participantUids: z.array(z.string().trim().min(1)).min(1, 'Select at least one team member.'),
    startAt: z.number().int().positive(),
    endAt: z.number().int().positive(),
    publish: z.boolean().default(true),
  })
  .refine((v) => v.endAt > v.startAt, {
    message: 'End time must be after start time.',
    path: ['endAt'],
  });

export const updateScheduleSchema = z
  .object({
    title: z.string().trim().min(3).max(120).optional(),
    instructions: z.string().trim().max(1000).optional(),
    participantUids: z.array(z.string().trim().min(1)).min(1).optional(),
    startAt: z.number().int().positive().optional(),
    endAt: z.number().int().positive().optional(),
    status: z.enum(['draft', 'scheduled', 'cancelled']).optional(),
  })
  .refine((v) => (v.startAt && v.endAt ? v.endAt > v.startAt : true), {
    message: 'End time must be after start time.',
    path: ['endAt'],
  });

export const rescheduleAttemptSchema = z
  .object({
    originalScheduleId: z.string().trim().min(1),
    uid: z.string().trim().min(1),
    newStartAt: z.number().int().positive(),
    newEndAt: z.number().int().positive(),
    reason: z.string().trim().min(3, 'Provide a reason for rescheduling.').max(500),
    attendanceNote: z.string().trim().max(500).optional(),
    originalAttemptId: z.string().trim().optional(),
    authorizeRetake: z.boolean().optional(),
  })
  .refine((v) => v.newEndAt > v.newStartAt, {
    message: 'New end time must be after start time.',
    path: ['newEndAt'],
  });

export const markAbsentSchema = z.object({
  scheduleId: z.string().trim().min(1),
  uid: z.string().trim().min(1),
  attendanceNote: z.string().trim().min(2).max(500),
});

export const saveResponseSchema = z.object({
  currentQuestionIndex: z.number().int().min(0).max(200).optional(),
  tabHiddenIncrement: z.number().int().min(0).max(20).optional(),
  updates: z
    .array(
      z.object({
        questionId: z.string().trim().min(1).max(80),
        selectedOptionId: optionIdSchema.nullable().optional(),
        markedForReview: z.boolean().optional(),
        activeTimeDeltaSeconds: z.number().min(0).max(180).default(0),
        visited: z.boolean().optional(),
      })
    )
    .max(50),
});

export const evaluateResultSchema = z.object({
  evaluationNotes: z.string().trim().max(2000).optional(),
  evaluationStatus: z.enum(['pending', 'evaluated', 'approved']).optional(),
});

export const releaseResultsSchema = z.object({
  resultIds: z.array(z.string().trim().min(1)).min(1, 'Select at least one result.').max(50),
  release: z.boolean().default(true),
});

export const updateSettingsSchema = z
  .object({
    portalName: z.string().trim().min(3).max(80).optional(),
    maxActiveAccounts: z.number().int().min(2).max(20).optional(),
    gitWeight: z.number().min(0).max(100).optional(),
    promptWeight: z.number().min(0).max(100).optional(),
  })
  .refine(
    (v) =>
      v.gitWeight !== undefined && v.promptWeight !== undefined
        ? Math.abs(v.gitWeight + v.promptWeight - 100) < 0.01
        : true,
    { message: 'Git and Prompt weights must sum to 100%.' }
  );
