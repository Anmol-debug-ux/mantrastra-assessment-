'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Trophy,
  Sparkles,
  GitBranch,
  AlertCircle,
  Settings,
  Clock,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { Badge, Button, GlassCard, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDuration, safeErrorMessage } from '@/lib/utils';
import type { RankingRow } from '@/types/portal';

export default function AdminRankingsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<'overall' | 'git' | 'prompt'>('overall');
  const [weights, setWeights] = useState({ gitWeight: 50, promptWeight: 50 });
  const [data, setData] = useState<{
    overall: RankingRow[];
    git: RankingRow[];
    prompt: RankingRow[];
    recommendedTopTwo: RankingRow[];
  }>({ overall: [], git: [], prompt: [], recommendedTopTwo: [] });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        settings: { gitWeight: number; promptWeight: number };
        overall: RankingRow[];
        git: RankingRow[];
        prompt: RankingRow[];
        recommendedTopTwo: RankingRow[];
      }>('/api/admin/rankings');
      setWeights(res.settings);
      setData({
        overall: res.overall,
        git: res.git,
        prompt: res.prompt,
        recommendedTopTwo: res.recommendedTopTwo,
      });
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

  const rows = data[scope];
  const eligible = rows.filter((r) => r.eligibleForFullRanking);
  const incomplete = rows.filter((r) => !r.eligibleForFullRanking);

  return (
    <AdminShell
      title="Rankings & Team Selection"
      subtitle="Admin-only competition leaderboard. Ranked strictly by weighted score, accuracy, and completion time as tie-breaker."
      actions={
        <Link href="/admin/settings">
          <Button size="sm" variant="secondary">
            <Settings className="h-3.5 w-3.5" />
            Weighting ({weights.gitWeight}/{weights.promptWeight})
          </Button>
        </Link>
      }
    >
      {loading ? (
        <PageLoader label="Computing team rankings..." />
      ) : (
        <div className="space-y-6">
          {/* Top Two Recommendation Banner */}
          <GlassCard className="p-6 border-blue-400/25 bg-gradient-to-br from-blue-600/12 via-indigo-600/8 to-violet-600/12 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-violet-300">
                  <Sparkles className="h-4 w-4" />
                  TOP TWO RECOMMENDED MEMBERS
                </div>
                <p className="mt-1 text-xs text-slate-300 max-w-2xl">
                  Data-based recommendation using Git &amp; GitHub ({weights.gitWeight}%) + Prompt
                  Engineering ({weights.promptWeight}%). This is advisory only — final team
                  selection belongs to the team leader.
                </p>
              </div>
              <Badge tone="neutral">Admin-Only Confidential</Badge>
            </div>

            {data.recommendedTopTwo.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-400">
                Complete all required Git &amp; GitHub and Prompt Engineering quizzes to unlock
                eligible full-ranking recommendations.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {data.recommendedTopTwo.map((m) => (
                  <div
                    key={m.uid}
                    className="rounded-2xl border border-white/[0.12] bg-slate-950/60 p-5 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <Badge tone={m.rank === 1 ? 'amber' : 'blue'}>
                        <Trophy className="h-3 w-3" />
                        Rank #{m.rank} Recommended
                      </Badge>
                      <h3 className="text-xl font-bold text-white">{m.memberName}</h3>
                      <div className="flex flex-wrap gap-3 text-xs text-slate-300 tabular-nums">
                        <span>Git: <strong>{m.gitAveragePercentage}%</strong></span>
                        <span>Prompt: <strong>{m.promptAveragePercentage}%</strong></span>
                        <span>Accuracy: <strong>{m.averageAccuracy}%</strong></span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Strongest: <span className="text-emerald-300">{m.strongestTopic || '—'}</span>
                        {' · '}
                        Weakest: <span className="text-rose-300">{m.weakestTopic || '—'}</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-3xl font-extrabold text-white tabular-nums">
                        {m.overallWeightedScore}%
                      </div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Weighted Score
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          {/* Ranking Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'overall', label: 'Overall Weighted Ranking', icon: Trophy },
              { id: 'git', label: 'Git & GitHub Ranking', icon: GitBranch },
              { id: 'prompt', label: 'Prompt Engineering Ranking', icon: Sparkles },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setScope(t.id as 'overall' | 'git' | 'prompt')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium border cursor-pointer transition-all ${
                  scope === t.id
                    ? 'bg-blue-600/20 border-blue-400/35 text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
                }`}
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            ))}
          </div>

          {/* Eligible Full Ranking Table */}
          <GlassCard className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">
                Fully Eligible Ranked Members ({eligible.length})
              </h2>
              <span className="text-[11px] text-slate-400">
                Tie-breaker order: Weighted Score → Accuracy → Avg Completion Time
              </span>
            </div>
            {eligible.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No active member has completed every required quiz in this category yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-950/50 text-slate-400 border-b border-white/[0.06]">
                    <tr>
                      <th className="py-3 px-4">Rank</th>
                      <th className="py-3 px-4">Member</th>
                      <th className="py-3 px-4">Score</th>
                      <th className="py-3 px-4">Avg %</th>
                      <th className="py-3 px-4">Accuracy</th>
                      <th className="py-3 px-4">Avg Time</th>
                      <th className="py-3 px-4">Git / Prompt</th>
                      <th className="py-3 px-4">Strongest / Weakest</th>
                      <th className="py-3 px-4">Quizzes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {eligible.map((r) => (
                      <tr key={r.uid} className="hover:bg-white/[0.02]">
                        <td className="py-3.5 px-4 font-bold text-amber-300 tabular-nums">
                          #{r.rank}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-white">
                          {r.memberName}
                          {r.isRecommendedTopTwo && (
                            <Badge tone="emerald" className="ml-2">
                              Top 2
                            </Badge>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-blue-300 tabular-nums">
                          {r.overallWeightedScore}%
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">{r.averagePercentage}%</td>
                        <td className="py-3.5 px-4 tabular-nums">{r.averageAccuracy}%</td>
                        <td className="py-3.5 px-4 tabular-nums text-slate-300 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-slate-500" />
                            {formatDuration(r.averageCompletionTimeSeconds)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-slate-300">
                          {r.gitAveragePercentage ?? '—'}% / {r.promptAveragePercentage ?? '—'}%
                        </td>
                        <td className="py-3.5 px-4 text-[11px]">
                          <div className="text-emerald-300">+ {r.strongestTopic || '—'}</div>
                          <div className="text-rose-300">- {r.weakestTopic || '—'}</div>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          {r.completedQuizzes}/{r.totalRequiredQuizzes}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>

          {/* Incomplete Assessments Table */}
          {incomplete.length > 0 && (
            <GlassCard className="p-5 space-y-3 border-amber-500/25">
              <div className="flex items-center gap-2 text-amber-300 text-sm font-bold">
                <AlertCircle className="h-4 w-4" />
                Unranked — Incomplete Assessments ({incomplete.length})
              </div>
              <p className="text-xs text-slate-400">
                Members below have not completed all required assessments in this category and are
                intentionally excluded from official ranking to prevent unfair comparison.
              </p>
              <div className="space-y-2">
                {incomplete.map((r) => (
                  <div
                    key={r.uid}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{r.memberName}</span>
                        {!r.active && <Badge tone="rose">Deactivated</Badge>}
                        <Badge tone="amber">
                          {r.completedQuizzes}/{r.totalRequiredQuizzes} completed
                        </Badge>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Missing:{' '}
                        <span className="text-amber-200">
                          {r.missingQuizzes.map((m) => m.quizTitle).join(', ') || 'Inactive account'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right tabular-nums text-[11px] text-slate-300">
                      <div>
                        Current Avg:{' '}
                        <strong>
                          {r.averagePercentage !== null ? `${r.averagePercentage}%` : '—'}
                        </strong>
                      </div>
                      <div className="text-slate-500">
                        Accuracy: {r.averageAccuracy !== null ? `${r.averageAccuracy}%` : '—'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </AdminShell>
  );
}
