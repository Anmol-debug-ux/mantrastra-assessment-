'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Clock,
  Zap,
  Flag,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import {
  DifficultyAccuracyChart,
  QuizComparisonChart,
  TopicAccuracyChart,
  TrendAreaChart,
} from '@/components/AnalyticsCharts';
import { Badge, EmptyState, GlassCard, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDuration, safeErrorMessage } from '@/lib/utils';
import type { MemberAnalyticsSummary } from '@/types/portal';

interface QuizStatItem {
  quizId: string;
  shortTitle: string;
  subject: string;
  attempts: number;
  avgPercentage: number;
  avgTimeMinutes: number;
}

export default function AdminAnalyticsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [memberAnalytics, setMemberAnalytics] = useState<MemberAnalyticsSummary[]>([]);
  const [quizStats, setQuizStats] = useState<QuizStatItem[]>([]);
  const [selectedUid, setSelectedUid] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        memberAnalytics: MemberAnalyticsSummary[];
        quizStats: QuizStatItem[];
      }>('/api/admin/analytics');
      setMemberAnalytics(data.memberAnalytics);
      setQuizStats(data.quizStats);
      if (!selectedUid && data.memberAnalytics[0]) {
        setSelectedUid(data.memberAnalytics[0].uid);
      }
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, selectedUid]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = memberAnalytics.find((m) => m.uid === selectedUid) || memberAnalytics[0];

  return (
    <AdminShell
      title="Performance Analytics"
      subtitle="Topic-wise accuracy, pacing diagnostics, difficulty breakdown, and data-grounded coaching feedback."
    >
      {loading ? (
        <PageLoader label="Crunching performance analytics..." />
      ) : (
        <div className="space-y-6">
          {/* Team Quiz Comparison */}
          <GlassCard className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">Team Average Score by Quiz</h2>
                <p className="text-xs text-slate-400">
                  Amber = Git &amp; GitHub · Espresso = Prompt Engineering
                </p>
              </div>
              <Badge tone="neutral">All Submitted Attempts</Badge>
            </div>
            <QuizComparisonChart data={quizStats} />
          </GlassCard>

          {/* Member Selector */}
          {memberAnalytics.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No members registered yet"
              description="Provision team members and collect quiz submissions to view individual analytics."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-400 mr-1">Inspect Member:</span>
                {memberAnalytics.map((m) => (
                  <button
                    key={m.uid}
                    onClick={() => setSelectedUid(m.uid)}
                    className={`rounded-xl px-4 py-2 text-xs font-medium border cursor-pointer transition-all ${
                      current?.uid === m.uid
                        ? 'bg-blue-600/20 border-blue-400/35 text-white'
                        : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.memberName}{' '}
                    <span className="text-[10px] opacity-70">({m.completedAttempts})</span>
                  </button>
                ))}
              </div>

              {current && (
                <div className="space-y-5">
                  {/* KPI Row */}
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    {[
                      { label: 'Completed Quizzes', val: `${current.completedAttempts}` },
                      { label: 'Total Marks', val: `${current.totalScore}/${current.totalPossibleMarks || 0}` },
                      { label: 'Avg Percentage', val: `${current.averagePercentage}%` },
                      { label: 'Avg Accuracy', val: `${current.averageAccuracy}%` },
                      { label: 'Avg Time / Quiz', val: formatDuration(current.averageCompletionTimeSeconds) },
                    ].map((s) => (
                      <GlassCard key={s.label} className="p-4">
                        <div className="text-[11px] text-slate-400">{s.label}</div>
                        <div className="mt-1 text-xl font-bold text-white tabular-nums">{s.val}</div>
                      </GlassCard>
                    ))}
                  </div>

                  {/* Charts */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <GlassCard className="lg:col-span-6 p-5 space-y-3">
                      <h3 className="text-sm font-bold text-white">Score &amp; Accuracy Trend</h3>
                      <TrendAreaChart data={current.trend} />
                    </GlassCard>
                    <GlassCard className="lg:col-span-6 p-5 space-y-3">
                      <h3 className="text-sm font-bold text-white">Difficulty-Wise Accuracy</h3>
                      <DifficultyAccuracyChart stats={current.difficultyStats} />
                    </GlassCard>
                  </div>

                  <GlassCard className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-white">Topic-Wise Accuracy Breakdown</h3>
                      <div className="flex gap-2 text-[10px]">
                        <Badge tone="emerald">Strong ≥75%</Badge>
                        <Badge tone="blue">Developing 55–74%</Badge>
                        <Badge tone="rose">Weak &lt;55%</Badge>
                      </div>
                    </div>
                    <TopicAccuracyChart topics={current.topicStats} />
                  </GlassCard>

                  {/* Strengths / Weaknesses / Recommendations */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <GlassCard className="p-5 border-emerald-500/20 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4" />
                        Strengths
                      </h3>
                      <ul className="space-y-2 text-xs text-slate-300 list-disc pl-4">
                        {current.strengths.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </GlassCard>

                    <GlassCard className="p-5 border-rose-500/20 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4" />
                        Weaknesses
                      </h3>
                      <ul className="space-y-2 text-xs text-slate-300 list-disc pl-4">
                        {current.weaknesses.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </GlassCard>

                    <GlassCard className="p-5 border-blue-500/20 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-2">
                        <Lightbulb className="h-4 w-4" />
                        Recommended Topics
                      </h3>
                      <ul className="space-y-2 text-xs text-slate-300 list-disc pl-4">
                        {current.recommendations.map((rec, i) => (
                          <li key={i}>{rec}</li>
                        ))}
                      </ul>
                    </GlassCard>
                  </div>

                  {/* Question Pacing Analysis */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <GlassCard className="p-5 space-y-3">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <Clock className="h-4 w-4 text-amber-400" />
                        Most Time-Consuming Questions
                      </h3>
                      {current.timeConsumingQuestions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-3">No timing records yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {current.timeConsumingQuestions.map((q, i) => (
                            <div
                              key={i}
                              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs flex justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-slate-200 line-clamp-2">{q.prompt}</p>
                                <div className="mt-1 text-[10px] text-slate-500">
                                  {q.topic} · {q.isCorrect ? 'Correct' : 'Incorrect'}
                                </div>
                              </div>
                              <span className="font-mono text-amber-300 whitespace-nowrap shrink-0">
                                {formatDuration(q.activeTimeSeconds)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </GlassCard>

                    <GlassCard className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-white flex items-center gap-2">
                          <Zap className="h-4 w-4 text-cyan-300" />
                          Answered Quickly (≤8s)
                        </h3>
                        <Badge tone="amber">
                          <Flag className="h-3 w-3" />
                          {current.reviewedQuestionsCount} marked for review
                        </Badge>
                      </div>
                      {current.tooQuickQuestions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-3">
                          No rushed questions recorded (≤8s).
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {current.tooQuickQuestions.map((q, i) => (
                            <div
                              key={i}
                              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs flex justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-slate-200 line-clamp-2">{q.prompt}</p>
                                <div className="mt-1 text-[10px] text-slate-500">
                                  {q.topic} ·{' '}
                                  <span className={q.isCorrect ? 'text-emerald-300' : 'text-rose-300'}>
                                    {q.isCorrect ? 'Correct' : 'Incorrect'}
                                  </span>
                                </div>
                              </div>
                              <span className="font-mono text-cyan-300 whitespace-nowrap shrink-0">
                                {formatDuration(q.activeTimeSeconds)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </GlassCard>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </AdminShell>
  );
}
