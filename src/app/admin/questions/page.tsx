'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, CheckCircle2, ExternalLink, Code2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { Badge, Button, GlassCard, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { safeErrorMessage } from '@/lib/utils';
import type { AdminQuestion, QuizDocument } from '@/types/portal';

export default function AdminQuestionBankPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [quizzes, setQuizzes] = useState<QuizDocument[]>([]);

  const [search, setSearch] = useState('');
  const [quizFilter, setQuizFilter] = useState('all');
  const [diffFilter, setDiffFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ questions: AdminQuestion[]; quizzes: QuizDocument[] }>(
        '/api/admin/questions'
      );
      setQuestions(data.questions);
      setQuizzes(data.quizzes);
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const quizNameMap = new Map(quizzes.map((q) => [q.id, q.shortTitle]));

  const filtered = questions.filter((q) => {
    if (quizFilter !== 'all' && q.quizId !== quizFilter) return false;
    if (diffFilter !== 'all' && q.difficulty !== diffFilter) return false;
    if (typeFilter !== 'all' && q.type !== typeFilter) return false;
    if (search.trim()) {
      const term = search.trim().toLowerCase();
      return (
        q.prompt.toLowerCase().includes(term) ||
        q.topic.toLowerCase().includes(term) ||
        q.explanation.toLowerCase().includes(term)
      );
    }
    return true;
  });

  return (
    <AdminShell
      title="Question Bank Explorer"
      subtitle={`Browse, search, and audit all ${questions.length} questions, isolated answer keys, and explanations.`}
    >
      {loading ? (
        <PageLoader label="Loading question bank..." />
      ) : (
        <div className="space-y-5">
          {/* Filters */}
          <GlassCard className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search prompt, topic, explanation..."
                className="input-surface w-full rounded-xl py-2 pl-9 pr-3 text-xs"
              />
            </div>
            <select
              value={quizFilter}
              onChange={(e) => setQuizFilter(e.target.value)}
              className="input-surface rounded-xl px-3 py-2 text-xs"
            >
              <option value="all">All Quizzes ({quizzes.length})</option>
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.code} · {q.shortTitle}
                </option>
              ))}
            </select>
            <select
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value)}
              className="input-surface rounded-xl px-3 py-2 text-xs"
            >
              <option value="all">All Difficulties</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="input-surface rounded-xl px-3 py-2 text-xs"
            >
              <option value="all">All Question Types</option>
              <option value="mcq">MCQ</option>
              <option value="scenario">Scenario</option>
              <option value="code">Code Interpretation</option>
              <option value="troubleshooting">Troubleshooting</option>
            </select>
          </GlassCard>

          <div className="text-xs text-slate-400">
            Showing <strong className="text-white">{filtered.length}</strong> of{' '}
            {questions.length} questions (admin-only key access).
          </div>

          <div className="space-y-3">
            {filtered.slice(0, 60).map((q) => (
              <GlassCard key={q.id} className="p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge tone={q.quizId.startsWith('git') ? 'blue' : 'violet'}>
                      {quizNameMap.get(q.quizId) || q.quizId} · Q{q.order}
                    </Badge>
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
                  </div>
                  <Link href={`/admin/quizzes/${q.quizId}`}>
                    <Button size="sm" variant="ghost">
                      Edit in Quiz
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>
                <p className="text-sm text-white font-medium leading-relaxed">{q.prompt}</p>
                {q.codeSnippet && (
                  <pre className="rounded-lg bg-[#040812] border border-slate-800 p-2.5 font-mono text-[11px] text-blue-200 overflow-x-auto flex items-start gap-2">
                    <Code2 className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <code>{q.codeSnippet}</code>
                  </pre>
                )}
                <div className="flex items-start gap-2 text-emerald-200/95 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="uppercase">{q.correctOptionId}:</strong>{' '}
                    {q.options.find((o) => o.id === q.correctOptionId)?.text}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">{q.explanation}</p>
              </GlassCard>
            ))}
            {filtered.length > 60 && (
              <div className="text-center text-xs text-slate-400 py-3">
                Showing first 60 matches. Narrow filters or select a specific quiz above to view all.
              </div>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
