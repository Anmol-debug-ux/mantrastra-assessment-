'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Plus,
  Edit3,
  Trash2,
  ExternalLink,
  Copy,
  Save,
  Code2,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { Badge, Button, GlassCard, Modal, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { safeErrorMessage } from '@/lib/utils';
import type {
  AdminQuestion,
  OptionId,
  QuestionDifficulty,
  QuestionType,
  QuizDocument,
} from '@/types/portal';

const EMPTY_FORM = {
  difficulty: 'medium' as QuestionDifficulty,
  topic: '',
  type: 'mcq' as QuestionType,
  prompt: '',
  codeSnippet: '',
  options: [
    { id: 'a' as OptionId, text: '' },
    { id: 'b' as OptionId, text: '' },
    { id: 'c' as OptionId, text: '' },
    { id: 'd' as OptionId, text: '' },
  ],
  correctOptionId: 'a' as OptionId,
  explanation: '',
  referenceUrl: '',
  marks: 1,
};

export default function AdminQuizDetailPage() {
  const { quizId } = useParams<{ quizId: string }>();
  const router = useRouter();
  const { toast } = useToast();

  const [quiz, setQuiz] = useState<QuizDocument | null>(null);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [diffFilter, setDiffFilter] = useState<'all' | QuestionDifficulty>('all');

  const [editQuizOpen, setEditQuizOpen] = useState(false);
  const [quizForm, setQuizForm] = useState({
    title: '',
    description: '',
    difficulty: 'Foundations' as QuizDocument['difficulty'],
    durationMinutes: 30,
  });

  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQ, setEditingQ] = useState<AdminQuestion | null>(null);
  const [qForm, setQForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ quiz: QuizDocument; questions: AdminQuestion[] }>(
        `/api/admin/quizzes/${quizId}`
      );
      setQuiz(data.quiz);
      setQuestions(data.questions);
      setQuizForm({
        title: data.quiz.title,
        description: data.quiz.description,
        difficulty: data.quiz.difficulty,
        durationMinutes: data.quiz.durationMinutes,
      });
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [quizId, toast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function openNewQuestion() {
    setEditingQ(null);
    setQForm({ ...EMPTY_FORM, topic: quiz?.topics[0] || '' });
    setQModalOpen(true);
  }

  function openEditQuestion(q: AdminQuestion) {
    setEditingQ(q);
    setQForm({
      difficulty: q.difficulty,
      topic: q.topic,
      type: q.type,
      prompt: q.prompt,
      codeSnippet: q.codeSnippet || '',
      options: q.options.map((o) => ({ ...o })),
      correctOptionId: q.correctOptionId,
      explanation: q.explanation,
      referenceUrl: q.referenceUrl || '',
      marks: q.marks,
    });
    setQModalOpen(true);
  }

  async function saveQuizMeta(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/admin/quizzes/${quizId}`, {
        method: 'PATCH',
        body: JSON.stringify(quizForm),
      });
      toast('Quiz details updated.', 'success');
      setEditQuizOpen(false);
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function saveQuestion(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...qForm,
        quizId,
        codeSnippet: qForm.codeSnippet.trim() || undefined,
        referenceUrl: qForm.referenceUrl.trim() || '',
      };
      if (editingQ) {
        await apiFetch(`/api/admin/questions/${editingQ.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast('Question updated.', 'success');
      } else {
        await apiFetch('/api/admin/questions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast('Question added to quiz.', 'success');
      }
      setQModalOpen(false);
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function removeQuestion(id: string) {
    if (!confirm('Delete this question from the quiz permanently?')) return;
    try {
      await apiFetch(`/api/admin/questions/${id}`, { method: 'DELETE' });
      toast('Question removed.', 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  async function handleDuplicate() {
    try {
      const res = await apiFetch<{ quiz: QuizDocument }>(
        `/api/admin/quizzes/${quizId}/duplicate`,
        { method: 'POST' }
      );
      toast('Quiz duplicated.', 'success');
      router.push(`/admin/quizzes/${res.quiz.id}`);
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  const visible = questions.filter((q) => (diffFilter === 'all' ? true : q.difficulty === diffFilter));
  const counts = {
    easy: questions.filter((q) => q.difficulty === 'easy').length,
    medium: questions.filter((q) => q.difficulty === 'medium').length,
    hard: questions.filter((q) => q.difficulty === 'hard').length,
  };

  return (
    <AdminShell
      title={quiz?.shortTitle || 'Quiz Preview'}
      subtitle={quiz?.title || 'Inspect questions, answer keys, marks, and explanations.'}
      actions={
        <div className="flex items-center gap-2">
          <Link href="/admin/quizzes">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Button>
          </Link>
          <Button variant="secondary" size="sm" onClick={handleDuplicate}>
            <Copy className="h-3.5 w-3.5" />
            Duplicate
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditQuizOpen(true)}>
            <Edit3 className="h-3.5 w-3.5" />
            Edit Quiz
          </Button>
          <Button size="sm" onClick={openNewQuestion}>
            <Plus className="h-3.5 w-3.5" />
            Add Question
          </Button>
        </div>
      }
    >
      {loading || !quiz ? (
        <PageLoader label="Loading quiz questions & answer keys..." />
      ) : (
        <div className="space-y-5">
          {/* Summary */}
          <GlassCard className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2 max-w-3xl">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge tone={quiz.subject === 'git' ? 'blue' : 'violet'}>{quiz.code}</Badge>
                <Badge tone="neutral">{quiz.difficulty}</Badge>
                <Badge tone="emerald">{quiz.questionCount} Questions · {quiz.totalMarks} Marks</Badge>
                <Badge tone="cyan">{quiz.durationMinutes} Minutes</Badge>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{quiz.description}</p>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span>Easy: <strong className="text-emerald-300">{counts.easy}</strong></span>
                <span>Medium: <strong className="text-blue-300">{counts.medium}</strong></span>
                <span>Hard: <strong className="text-violet-300">{counts.hard}</strong></span>
                <span className="text-amber-300/90">Admin-Only Answer Key View</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {quiz.referenceLinks?.map((ref) => (
                <a
                  key={ref.url}
                  href={ref.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] text-blue-300 hover:bg-blue-500/10"
                >
                  {ref.label}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </div>
          </GlassCard>

          {/* Difficulty Filter */}
          <div className="flex items-center gap-2 flex-wrap">
            {(['all', 'easy', 'medium', 'hard'] as const).map((d) => (
              <button
                key={d}
                onClick={() => setDiffFilter(d)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-medium border cursor-pointer capitalize ${
                  diffFilter === d
                    ? 'bg-blue-600/20 border-blue-400/35 text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
                }`}
              >
                {d === 'all' ? `All (${questions.length})` : `${d} (${counts[d]})`}
              </button>
            ))}
          </div>

          {/* Question List */}
          <div className="space-y-4">
            {visible.map((q) => (
              <GlassCard key={q.id} className="p-5 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-mono font-semibold text-blue-300">
                      Q{q.order}
                    </span>
                    <Badge
                      tone={
                        q.difficulty === 'easy'
                          ? 'emerald'
                          : q.difficulty === 'medium'
                            ? 'blue'
                            : 'violet'
                      }
                    >
                      {q.difficulty}
                    </Badge>
                    <Badge tone="neutral">{q.topic}</Badge>
                    <Badge tone="cyan">{q.type}</Badge>
                    <span className="text-[11px] text-slate-400">{q.marks} mark</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="icon" variant="secondary" onClick={() => openEditQuestion(q)}>
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="danger" onClick={() => removeQuestion(q.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <p className="text-sm font-medium text-white leading-relaxed whitespace-pre-line">
                  {q.prompt}
                </p>

                {q.codeSnippet && (
                  <div className="rounded-xl bg-[#f1e9dc] border border-[#d8ccbb] p-3.5 overflow-x-auto">
                    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500 mb-1.5">
                      <Code2 className="h-3 w-3" /> Snippet
                    </div>
                    <pre className="text-xs font-mono text-blue-200 leading-relaxed">
                      {q.codeSnippet}
                    </pre>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {q.options.map((opt) => {
                    const isCorrect = opt.id === q.correctOptionId;
                    return (
                      <div
                        key={opt.id}
                        className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                          isCorrect
                            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-100'
                            : 'border-white/[0.06] bg-white/[0.02] text-slate-300'
                        }`}
                      >
                        <span
                          className={`uppercase font-mono font-bold text-[11px] shrink-0 ${
                            isCorrect ? 'text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {opt.id}.
                        </span>
                        <span className="flex-1 leading-relaxed">{opt.text}</span>
                        {isCorrect && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />}
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-xl border border-blue-500/20 bg-blue-500/8 px-4 py-3 text-xs text-slate-300 leading-relaxed">
                  <span className="font-semibold text-blue-300 mr-1.5">Explanation:</span>
                  {q.explanation}
                  {q.referenceUrl && (
                    <a
                      href={q.referenceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-2 inline-flex items-center gap-1 text-blue-400 hover:underline"
                    >
                      Source <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </GlassCard>
            ))}
          </div>
        </div>
      )}

      {/* Edit Quiz Metadata Modal */}
      <Modal
        open={editQuizOpen}
        onClose={() => setEditQuizOpen(false)}
        title="Edit Quiz Settings"
        maxWidth="max-w-lg"
      >
        <form onSubmit={saveQuizMeta} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Quiz Title</label>
            <input
              value={quizForm.title}
              onChange={(e) => setQuizForm({ ...quizForm, title: e.target.value })}
              required
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Description</label>
            <textarea
              rows={3}
              value={quizForm.description}
              onChange={(e) => setQuizForm({ ...quizForm, description: e.target.value })}
              required
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Difficulty</label>
              <select
                value={quizForm.difficulty}
                onChange={(e) =>
                  setQuizForm({
                    ...quizForm,
                    difficulty: e.target.value as QuizDocument['difficulty'],
                  })
                }
                className="input-surface w-full rounded-xl px-3 py-2.5 text-sm"
              >
                <option value="Foundations">Foundations</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Duration (minutes)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={quizForm.durationMinutes}
                onChange={(e) =>
                  setQuizForm({ ...quizForm, durationMinutes: Number(e.target.value) })
                }
                className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditQuizOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              <Save className="h-3.5 w-3.5" />
              Save Quiz
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add/Edit Question Modal */}
      <Modal
        open={qModalOpen}
        onClose={() => setQModalOpen(false)}
        title={editingQ ? `Edit Question Q${editingQ.order}` : 'Add New Question'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={saveQuestion} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">Difficulty</label>
              <select
                value={qForm.difficulty}
                onChange={(e) =>
                  setQForm({ ...qForm, difficulty: e.target.value as QuestionDifficulty })
                }
                className="input-surface w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Type</label>
              <select
                value={qForm.type}
                onChange={(e) => setQForm({ ...qForm, type: e.target.value as QuestionType })}
                className="input-surface w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="mcq">MCQ</option>
                <option value="scenario">Scenario</option>
                <option value="code">Code</option>
                <option value="troubleshooting">Troubleshooting</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Marks</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="10"
                value={qForm.marks}
                onChange={(e) => setQForm({ ...qForm, marks: Number(e.target.value) })}
                className="input-surface w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Correct Answer</label>
              <select
                value={qForm.correctOptionId}
                onChange={(e) =>
                  setQForm({ ...qForm, correctOptionId: e.target.value as OptionId })
                }
                className="input-surface w-full rounded-xl px-3 py-2 text-xs uppercase"
              >
                <option value="a">Option A</option>
                <option value="b">Option B</option>
                <option value="c">Option C</option>
                <option value="d">Option D</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">Topic</label>
            <input
              required
              value={qForm.topic}
              onChange={(e) => setQForm({ ...qForm, topic: e.target.value })}
              className="input-surface w-full rounded-xl px-3 py-2 text-sm"
              placeholder="e.g. Reset vs Revert"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">Question Prompt</label>
            <textarea
              required
              rows={3}
              value={qForm.prompt}
              onChange={(e) => setQForm({ ...qForm, prompt: e.target.value })}
              className="input-surface w-full rounded-xl px-3 py-2 text-sm resize-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Code Snippet (Optional)
            </label>
            <textarea
              rows={2}
              value={qForm.codeSnippet}
              onChange={(e) => setQForm({ ...qForm, codeSnippet: e.target.value })}
              className="input-surface w-full rounded-xl px-3 py-2 text-xs font-mono resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {qForm.options.map((opt, idx) => (
              <div key={opt.id}>
                <label className="mb-1 block text-xs text-slate-300 uppercase">
                  Option {opt.id}
                </label>
                <input
                  required
                  value={opt.text}
                  onChange={(e) => {
                    const next = [...qForm.options];
                    next[idx] = { ...opt, text: e.target.value };
                    setQForm({ ...qForm, options: next });
                  }}
                  className="input-surface w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">Explanation</label>
            <textarea
              required
              rows={2}
              value={qForm.explanation}
              onChange={(e) => setQForm({ ...qForm, explanation: e.target.value })}
              className="input-surface w-full rounded-xl px-3 py-2 text-sm resize-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">Reference URL (Optional)</label>
            <input
              type="url"
              value={qForm.referenceUrl}
              onChange={(e) => setQForm({ ...qForm, referenceUrl: e.target.value })}
              className="input-surface w-full rounded-xl px-3 py-2 text-xs"
              placeholder="https://git-scm.com/docs/..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setQModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              <Save className="h-3.5 w-3.5" />
              {editingQ ? 'Save Changes' : 'Add Question'}
            </Button>
          </div>
        </form>
      </Modal>
    </AdminShell>
  );
}
