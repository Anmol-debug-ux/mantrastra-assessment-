'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  EyeOff,
  TrendingUp,
  Trophy,
  ArrowUpRight,
  Bell,
  Activity,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { Badge, Button, GlassCard, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTime, safeErrorMessage } from '@/lib/utils';
import type {
  AdminOverviewStats,
  AuditLogRecord,
  NotificationRecord,
  RankingRow,
} from '@/types/portal';

export default function AdminOverviewPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [topTwo, setTopTwo] = useState<RankingRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const data = await apiFetch<{
          stats: AdminOverviewStats;
          topTwo: RankingRow[];
          notifications: NotificationRecord[];
          auditLogs: AuditLogRecord[];
        }>('/api/admin/overview');
        setStats(data.stats);
        setTopTwo(data.topTwo);
        setNotifications(data.notifications);
        setAuditLogs(data.auditLogs);
      } catch (err) {
        toast(safeErrorMessage(err), 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function markRead(id: string) {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch {
      // ignore
    }
  }

  return (
    <AdminShell
      title="Command Center Overview"
      subtitle="Monitor team readiness, scheduled assessments, evaluations, and selection rankings."
      actions={
        <Button variant="secondary" size="sm" onClick={() => load(true)} loading={refreshing}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      }
    >
      {loading || !stats ? (
        <PageLoader label="Loading dashboard metrics..." />
      ) : (
        <div className="space-y-6">
          {/* 8 Required KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              {
                label: 'Registered Members',
                value: `${stats.totalRegisteredMembers}`,
                sub: `${stats.availableAccountSlots} slot${stats.availableAccountSlots === 1 ? '' : 's'} free (${stats.activeAccountsCount}/${stats.maxActiveAccounts} active)`,
                icon: Users,
                tone: 'text-blue-400 bg-blue-500/12 ring-blue-500/20',
                href: '/admin/members',
              },
              {
                label: 'Quizzes Available',
                value: `${stats.totalQuizzesAvailable}`,
                sub: '3 Git & GitHub · 3 Prompt Eng.',
                icon: BookOpen,
                tone: 'text-violet-400 bg-violet-500/12 ring-violet-500/20',
                href: '/admin/quizzes',
              },
              {
                label: 'Scheduled Quizzes',
                value: `${stats.scheduledQuizzes}`,
                sub: `${stats.liveQuizzes} live right now`,
                icon: CalendarClock,
                tone: 'text-cyan-400 bg-cyan-500/12 ring-cyan-500/20',
                href: '/admin/schedule',
              },
              {
                label: 'Completed Attempts',
                value: `${stats.completedAttempts}`,
                sub: `${stats.absentCount} marked absent`,
                icon: CheckCircle2,
                tone: 'text-emerald-400 bg-emerald-500/12 ring-emerald-500/20',
                href: '/admin/monitoring',
              },
              {
                label: 'Pending Evaluations',
                value: `${stats.pendingEvaluations}`,
                sub: 'Awaiting leader review',
                icon: Clock,
                tone: 'text-amber-400 bg-amber-500/12 ring-amber-500/20',
                href: '/admin/results',
              },
              {
                label: 'Results Awaiting Release',
                value: `${stats.resultsAwaitingRelease}`,
                sub: 'Hidden from members until release',
                icon: EyeOff,
                tone: 'text-rose-400 bg-rose-500/12 ring-rose-500/20',
                href: '/admin/results',
              },
              {
                label: 'Average Team Performance',
                value:
                  stats.averageTeamPerformance !== null
                    ? `${stats.averageTeamPerformance}%`
                    : '—',
                sub: stats.averageTeamPerformance !== null ? 'Across submitted quizzes' : 'No attempts yet',
                icon: TrendingUp,
                tone: 'text-blue-400 bg-blue-500/12 ring-blue-500/20',
                href: '/admin/analytics',
              },
              {
                label: 'Highest Scoring Member',
                value: stats.highestScoringMember ? stats.highestScoringMember.name : '—',
                sub: stats.highestScoringMember
                  ? `${stats.highestScoringMember.percentage}% (${stats.highestScoringMember.completedQuizzes} ${stats.highestScoringMember.completedQuizzes === 1 ? 'quiz' : 'quizzes'})`
                  : 'Complete quizzes to rank',
                icon: Trophy,
                tone: 'text-amber-300 bg-amber-500/12 ring-amber-500/20',
                href: '/admin/rankings',
              },
            ].map((card) => (
              <Link key={card.label} href={card.href} className="group block">
                <GlassCard hover className="p-5 h-full flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-medium text-slate-400">{card.label}</span>
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${card.tone}`}
                    >
                      <card.icon className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-4">
                    <div className="text-2xl font-bold text-white tabular-nums tracking-tight truncate">
                      {card.value}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span className="truncate">{card.sub}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-500 group-hover:text-blue-400 transition-colors shrink-0" />
                    </div>
                  </div>
                </GlassCard>
              </Link>
            ))}
          </div>

          {/* Pending recovery alert */}
          {stats.pendingRecoveryRequests > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-amber-200">
                <Bell className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  <strong>{stats.pendingRecoveryRequests}</strong> password recovery request
                  {stats.pendingRecoveryRequests === 1 ? '' : 's'} waiting for admin assistance.
                </span>
              </div>
              <Link href="/admin/members">
                <Button size="sm" variant="secondary">
                  Review Requests
                </Button>
              </Link>
            </div>
          )}

          {/* Top Two Recommendation + Quick Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <GlassCard className="lg:col-span-7 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-violet-400" />
                    <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                      Top Two Recommended Members
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Data-based recommendation from fully completed Git &amp; Prompt Engineering quizzes.
                    Final team selection remains an admin decision.
                  </p>
                </div>
                <Link href="/admin/rankings">
                  <Button size="sm" variant="secondary">
                    View Rankings
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>

              {topTwo.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
                  No members have completed all active Git &amp; GitHub and Prompt Engineering
                  assessments yet. Incomplete attempts are never prematurely ranked.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {topTwo.map((member) => (
                    <div
                      key={member.uid}
                      className="rounded-2xl border border-blue-400/25 bg-gradient-to-br from-blue-600/12 via-indigo-600/8 to-violet-600/12 p-4"
                    >
                      <div className="flex items-center justify-between">
                        <Badge tone={member.rank === 1 ? 'amber' : 'blue'}>
                          Rank #{member.rank}
                        </Badge>
                        <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                          {member.overallWeightedScore}% weighted
                        </span>
                      </div>
                      <div className="mt-3 text-base font-bold text-white">{member.memberName}</div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-slate-300">
                        <div>
                          <span className="text-slate-500 block">Git &amp; GitHub</span>
                          <span className="font-semibold tabular-nums">
                            {member.gitAveragePercentage ?? '—'}%
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Prompt Eng.</span>
                          <span className="font-semibold tabular-nums">
                            {member.promptAveragePercentage ?? '—'}%
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            <GlassCard className="lg:col-span-5 p-6 space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                Quick Actions
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  { label: 'Schedule a Quiz', href: '/admin/schedule', icon: CalendarClock },
                  { label: 'Live Monitoring', href: '/admin/monitoring', icon: Activity },
                  { label: 'Manage Team Slots', href: '/admin/members', icon: Users },
                  { label: 'Release Results', href: '/admin/results', icon: CheckCircle2 },
                ].map((a) => (
                  <Link
                    key={a.href}
                    href={a.href}
                    className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs font-medium text-slate-200 hover:border-blue-400/30 hover:bg-blue-500/10 transition-all"
                  >
                    <a.icon className="h-4 w-4 text-blue-400 shrink-0" />
                    {a.label}
                  </Link>
                ))}
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-slate-950/50 p-3.5 text-[11px] text-slate-400 leading-relaxed">
                Answer keys stay strictly isolated on the server. Members only receive their own
                scores, explanations, and topic analytics after you explicitly release results.
              </div>
            </GlassCard>
          </div>

          {/* Notifications + Audit Log */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GlassCard className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Bell className="h-4 w-4 text-blue-400" />
                  Admin Notifications
                </h2>
                <Badge tone="neutral">
                  {notifications.filter((n) => !n.read).length} unread
                </Badge>
              </div>
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No notifications yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {notifications.slice(0, 10).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => !n.read && markRead(n.id)}
                      className={`rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                        n.read
                          ? 'border-white/[0.05] bg-white/[0.02] text-slate-400'
                          : 'border-blue-500/30 bg-blue-500/10 text-slate-100 cursor-pointer hover:bg-blue-500/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{n.title}</span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {formatDateTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] opacity-85">{n.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            <GlassCard className="p-6 space-y-4">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Activity className="h-4 w-4 text-violet-400" />
                Recent Security &amp; Audit Activity
              </h2>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No audit entries yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-white/[0.05] bg-white/[0.02] px-3.5 py-2.5 text-xs flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-slate-200">{log.summary}</span>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {log.actorName} · {log.action}
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-500 whitespace-nowrap shrink-0">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
