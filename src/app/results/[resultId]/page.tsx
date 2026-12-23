'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Clock,
  ExternalLink,
  AlertTriangle,
  Lightbulb,
  Code2,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { DifficultyAccuracyChart, TopicAccuracyChart } from '@/components/AnalyticsCharts';
import { Badge, Button, GlassCard, PageLoader } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTime, formatDuration, safeErrorMessage } from '@/lib/utils';
import type { ResultRecord } from '@/types/portal';

export default function MemberResultDetailPage() {
  const { resultId } = useParams<{ resultId: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [result, setResult] = useState<ResultRecord | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/');
      return;
    }
    if (user.role === 'admin') {
      router.replace('/admin/results');
      return;
    }

    apiFetch<{ result: ResultRecord }>(`/api/member/results/${resultId}`)
      .then((res) => setResult(res.result))
      .catch((err) => setError(safeErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [authLoading, user, router, resultId]);

  if (authLoading || loading) {
    return <PageLoader label="Loading your released performance report..." />;
  }

  if (error || !result) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4">
        <div className="glass-panel max-w-md w-full rounded-3xl p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-2xl font-normal text-white">Report Unavailable</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {error || 'Results will be announced soon.'}
          </p>
          <Link href="/dashboard">
            <Button variant="secondary" className="w-full">
              Back to Dashboard
            </Button>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
          <h1 className="font-serif text-2xl sm:text-3xl font-normal text-white">{result.quizTitle}</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Submitted {formatDateTime(result.submittedAt)} · Released{' '}
            {formatDateTime(result.releasedAt)}
          </p>
        </div>
        <Badge tone={result.quizSubject === 'git' ? 'blue' : 'violet'}>
          {result.quizSubject === 'git' ? 'Git & GitHub' : 'Prompt Engineering'}
        </Badge>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Score', val: `${result.score} / ${result.totalMarks}` },
          { label: 'Percentage', val: `${result.percentage}%` },
          { label: 'Accuracy', val: `${result.accuracy}%` },
          { label: 'Completion Time', val: formatDuration(result.completionTimeSeconds) },
        ].map((s) => (
          <GlassCard key={s.label} className="p-4">
            <div className="text-[11px] text-slate-400">{s.label}</div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">{s.val}</div>
          </GlassCard>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3 text-center text-xs">
        <GlassCard className="p-3.5 border-emerald-500/20">
          <div className="text-lg font-bold text-emerald-300 tabular-nums">{result.correctCount}</div>
          <div className="text-slate-400">Correct</div>
        </GlassCard>
        <GlassCard className="p-3.5 border-rose-500/20">
          <div className="text-lg font-bold text-rose-300 tabular-nums">{result.incorrectCount}</div>
          <div className="text-slate-400">Incorrect</div>
        </GlassCard>
        <GlassCard className="p-3.5 border-slate-700/60">
          <div className="text-lg font-bold text-slate-200 tabular-nums">{result.unansweredCount}</div>
          <div className="text-slate-400">Unanswered</div>
        </GlassCard>
      </div>

      {/* Leader Notes */}
      {result.evaluationNotes && (
        <GlassCard className="p-4 border-blue-500/25 bg-blue-500/8 text-xs text-slate-200">
          <div className="font-semibold text-blue-300 mb-1">Team Leader Evaluation Notes</div>
          {result.evaluationNotes}
        </GlassCard>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-white">Topic Accuracy</h2>
          <TopicAccuracyChart topics={result.topicStats} />
        </GlassCard>
        <GlassCard className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-white">Difficulty Breakdown</h2>
          <DifficultyAccuracyChart stats={result.difficultyStats} />
        </GlassCard>
      </div>

      {/* Feedback */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <GlassCard className="p-5 border-emerald-500/20 space-y-2">
          <div className="font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" /> Strengths
          </div>
          <ul className="list-disc pl-4 space-y-1 text-slate-300">
            {result.strengths.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </GlassCard>
        <GlassCard className="p-5 border-rose-500/20 space-y-2">
          <div className="font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" /> Weaknesses
          </div>
          <ul className="list-disc pl-4 space-y-1 text-slate-300">
            {result.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </GlassCard>
        <GlassCard className="p-5 border-blue-500/20 space-y-2">
          <div className="font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4" /> Recommended Improvement
          </div>
          <ul className="list-disc pl-4 space-y-1 text-slate-300">
            {result.recommendations.map((rec, i) => <li key={i}>{rec}</li>)}
          </ul>
        </GlassCard>
      </div>

      {/* Question-wise Breakdown */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-white">
          Question-by-Question Review &amp; Time Analysis
        </h2>
        {result.questionBreakdown.map((q) => (
          <GlassCard key={q.questionId} className="p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                {q.isUnanswered ? (
                  <MinusCircle className="h-4 w-4 text-slate-400" />
                ) : q.isCorrect ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-400" />
                )}
                <span className="font-mono text-slate-300">Q{q.order}</span>
                <Badge tone="neutral">{q.topic}</Badge>
                <Badge tone="cyan">{q.difficulty}</Badge>
                {q.markedForReview && <Badge tone="amber">Marked for Review</Badge>}
              </div>
              <span className="inline-flex items-center gap-1 text-slate-400 tabular-nums">
                <Clock className="h-3.5 w-3.5" />
                Time spent: {formatDuration(q.activeTimeSeconds)}
              </span>
            </div>

            <p className="text-sm font-medium text-white leading-relaxed">{q.prompt}</p>
            {q.codeSnippet && (
              <pre className="rounded-xl bg-[#f1e9dc] border border-[#d8ccbb] p-3 font-mono text-[11px] text-blue-200 overflow-x-auto flex items-start gap-2">
                <Code2 className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
                <code>{q.codeSnippet}</code>
              </pre>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {q.options.map((o) => {
                const isRight = o.id === q.correctOptionId;
                const isMine = o.id === q.selectedOptionId;
                return (
                  <div
                    key={o.id}
                    className={`rounded-xl border px-3 py-2 flex items-start gap-2 ${
                      isRight
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-100'
                        : isMine
                          ? 'border-rose-500/45 bg-rose-500/12 text-rose-100'
                          : 'border-white/[0.06] bg-white/[0.02] text-slate-400'
                    }`}
                  >
                    <span className="font-mono font-bold uppercase shrink-0">{o.id}.</span>
                    <span className="flex-1">{o.text}</span>
                    {isRight && <span className="text-[10px] text-emerald-300 font-semibold">Correct</span>}
                    {isMine && !isRight && <span className="text-[10px] text-rose-300 font-semibold">Yours</span>}
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border border-blue-500/20 bg-blue-500/8 px-3.5 py-2.5 text-slate-300 leading-relaxed">
              <strong className="text-blue-300 mr-1">Explanation:</strong>
              {q.explanation}
              {q.referenceUrl && (
                <a
                  href={q.referenceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-2 inline-flex items-center gap-1 text-blue-400 hover:underline"
                >
                  Learn more <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
