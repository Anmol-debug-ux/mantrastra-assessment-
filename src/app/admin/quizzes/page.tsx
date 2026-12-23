'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  GitBranch,
  Sparkles,
  Clock,
  FileQuestion,
  Award,
  Copy,
  Eye,
  Power,
  CalendarClock,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  GlassCard,
  PageLoader,
  humanizeStatus,
  statusBadgeTone,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { safeErrorMessage } from '@/lib/utils';
import type { QuizLibraryItem } from '@/types/portal';

export default function AdminQuizLibraryPage() {
  const { toast } = useToast();
  const [quizzes, setQuizzes] = useState<QuizLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'git' | 'prompt'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ quizzes: QuizLibraryItem[] }>('/api/admin/quizzes');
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

  async function toggleActive(quiz: QuizLibraryItem) {
    setBusyId(quiz.id);
    try {
      await apiFetch(`/api/admin/quizzes/${quiz.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !quiz.active }),
      });
      toast(`"${quiz.shortTitle}" ${quiz.active ? 'deactivated' : 'activated'}.`, 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function duplicate(quiz: QuizLibraryItem) {
    setBusyId(quiz.id);
    try {
      await apiFetch(`/api/admin/quizzes/${quiz.id}/duplicate`, { method: 'POST' });
      toast(`Duplicated "${quiz.shortTitle}".`, 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  }

  const visible = quizzes.filter((q) => (filter === 'all' ? true : q.subject === filter));

  return (
    <AdminShell
      title="Prebuilt Quiz Library"
      subtitle="All six curated 30-minute assessments are preloaded and ready to preview, customize, or schedule."
      actions={
        <Link href="/admin/schedule">
          <Button size="sm">
            <CalendarClock className="h-3.5 w-3.5" />
            Schedule a Quiz
          </Button>
        </Link>
      }
    >
      {loading ? (
        <PageLoader label="Loading quiz library..." />
      ) : (
        <div className="space-y-5">
          {/* Subject Filter */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: `All Quizzes (${quizzes.length})` },
              {
                id: 'git',
                label: `Git & GitHub (${quizzes.filter((q) => q.subject === 'git').length})`,
              },
              {
                id: 'prompt',
                label: `Prompt Engineering (${quizzes.filter((q) => q.subject === 'prompt').length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id as 'all' | 'git' | 'prompt')}
                className={`rounded-xl px-4 py-2 text-xs font-medium border transition-all cursor-pointer ${
                  filter === tab.id
                    ? 'bg-blue-600/20 border-blue-400/35 text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {visible.map((quiz) => (
              <GlassCard
                key={quiz.id}
                hover
                className={`p-5 flex flex-col justify-between gap-5 ${
                  !quiz.active ? 'opacity-65' : ''
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge tone={quiz.subject === 'git' ? 'blue' : 'violet'}>
                        {quiz.subject === 'git' ? (
                          <GitBranch className="h-3 w-3" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {quiz.subject === 'git' ? 'Git & GitHub' : 'Prompt Engineering'}
                      </Badge>
                      <Badge tone="neutral">{quiz.difficulty}</Badge>
                    </div>
                    <Badge tone={statusBadgeTone(quiz.active ? quiz.scheduleStatus : 'inactive')}>
                      {quiz.active ? humanizeStatus(quiz.scheduleStatus) : 'Inactive'}
                    </Badge>
                  </div>

                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                      {quiz.code}
                    </div>
                    <h3 className="mt-0.5 text-base font-bold text-white leading-snug">
                      {quiz.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-slate-400 line-clamp-2 leading-relaxed">
                      {quiz.description}
                    </p>
                  </div>

                  {/* Specs */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-950/60 border border-white/[0.06] p-3 text-center">
                    <div>
                      <FileQuestion className="h-3.5 w-3.5 text-blue-400 mx-auto" />
                      <div className="mt-1 text-xs font-bold text-white tabular-nums">
                        {quiz.questionCount}
                      </div>
                      <div className="text-[10px] text-slate-500">Questions</div>
                    </div>
                    <div>
                      <Award className="h-3.5 w-3.5 text-violet-400 mx-auto" />
                      <div className="mt-1 text-xs font-bold text-white tabular-nums">
                        {quiz.totalMarks}
                      </div>
                      <div className="text-[10px] text-slate-500">Total Marks</div>
                    </div>
                    <div>
                      <Clock className="h-3.5 w-3.5 text-cyan-300 mx-auto" />
                      <div className="mt-1 text-xs font-bold text-white tabular-nums">
                        {quiz.durationMinutes}m
                      </div>
                      <div className="text-[10px] text-slate-500">Duration</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
                    <span>
                      Attempts: <strong className="text-slate-200">{quiz.submittedCount}</strong>
                      {quiz.attemptCount > quiz.submittedCount && ` (${quiz.attemptCount} total)`}
                    </span>
                    <span>
                      Avg Score:{' '}
                      <strong className="text-slate-200">
                        {quiz.averagePercentage !== null
                          ? `${quiz.averagePercentage}% (${quiz.averageScore}/${quiz.totalMarks})`
                          : 'No attempts'}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-3 border-t border-white/[0.06]">
                  <Link href={`/admin/quizzes/${quiz.id}`} className="flex-1">
                    <Button size="sm" className="w-full">
                      <Eye className="h-3.5 w-3.5" />
                      Preview &amp; Edit
                    </Button>
                  </Link>
                  <Button
                    size="icon"
                    variant="secondary"
                    title="Duplicate quiz"
                    disabled={busyId === quiz.id}
                    onClick={() => duplicate(quiz)}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant={quiz.active ? 'secondary' : 'success'}
                    title={quiz.active ? 'Deactivate quiz' : 'Activate quiz'}
                    disabled={busyId === quiz.id}
                    onClick={() => toggleActive(quiz)}
                  >
                    <Power className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
