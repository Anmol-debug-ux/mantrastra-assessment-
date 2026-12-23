'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  CalendarClock,
  Clock,
  Play,
  RotateCcw,
  CheckCircle2,
  Bell,
  BarChart3,
  LogOut,
  AlertTriangle,
  EyeOff,
  ArrowRight,
  History,
  Lock,
  User,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { BottomNav, ProgressHero, StartPill, UpNextRow } from '@/components/HomeKit';
import { ChangePasswordModal } from '@/components/ChangePasswordModal';
import {
  DifficultyAccuracyChart,
  TopicAccuracyChart,
  TrendAreaChart,
} from '@/components/AnalyticsCharts';
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  PageLoader,
  humanizeStatus,
  statusBadgeTone,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { getFirebaseDb } from '@/lib/firebase/client';
import { formatDateTime, formatDuration, safeErrorMessage } from '@/lib/utils';
import type {
  MemberAnalyticsSummary,
  NotificationRecord,
  RescheduleHistoryRecord,
  ScheduleRecord,
  UnreleasedAttemptSummary,
} from '@/types/portal';

interface MemberSchedule extends ScheduleRecord {
  memberAction:
    | 'upcoming'
    | 'can_start'
    | 'resume'
    | 'submitted_hidden'
    | 'released'
    | 'missed'
    | 'cancelled';
  activeAttemptId: string | null;
  activeAttemptExpiresAt: number | null;
  submittedAt: number | null;
  releasedResultId: string | null;
  answeredCount: number;
  totalQuestions: number;
}

interface ReleasedSummary {
  id: string;
  quizId: string;
  quizTitle: string;
  quizSubject: 'git' | 'prompt';
  score: number;
  totalMarks: number;
  percentage: number;
  accuracy: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  completionTimeSeconds: number;
  submittedAt: number;
  releasedAt?: number;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m ${s}s`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRowTime(timestamp: number, now: number): string {
  const dt = new Date(timestamp);
  const today = new Date(now);
  const sameDay =
    dt.getFullYear() === today.getFullYear() &&
    dt.getMonth() === today.getMonth() &&
    dt.getDate() === today.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getGreeting(now: number): string {
  const hour = new Date(now).getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function MemberDashboardPage() {
  const router = useRouter();
  const { user, mode, loading: authLoading, logout } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState<'assessments' | 'results' | 'analytics'>('assessments');
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<MemberSchedule[]>([]);
  const [released, setReleased] = useState<ReleasedSummary[]>([]);
  const [unreleased, setUnreleased] = useState<UnreleasedAttemptSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [reschedules, setReschedules] = useState<RescheduleHistoryRecord[]>([]);
  const [analytics, setAnalytics] = useState<MemberAnalyticsSummary | null>(null);

  const [serverOffset, setServerOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const [pwOpen, setPwOpen] = useState(false);
  const [expandedScheduleId, setExpandedScheduleId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [dash, anal] = await Promise.all([
        apiFetch<{
          serverNow: number;
          schedules: MemberSchedule[];
          releasedResults: ReleasedSummary[];
          unreleasedAttempts: UnreleasedAttemptSummary[];
          notifications: NotificationRecord[];
          rescheduleHistory: RescheduleHistoryRecord[];
        }>('/api/member/dashboard'),
        apiFetch<{ analytics: MemberAnalyticsSummary }>('/api/member/analytics'),
      ]);
      setSchedules(dash.schedules);
      setReleased(dash.releasedResults);
      setUnreleased(dash.unreleasedAttempts);
      setNotifications(dash.notifications);
      setReschedules(dash.rescheduleHistory);
      setAnalytics(anal.analytics);
      setServerOffset(dash.serverNow - Date.now());
      setTick(Date.now());
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!authLoading) {
      if (!user) {
        router.replace('/');
      } else if (user.role === 'admin') {
        router.replace('/admin');
      } else {
        const timer = setTimeout(() => {
          void load();
        }, 0);
        return () => clearTimeout(timer);
      }
    }
  }, [authLoading, user, router, load]);

  useEffect(() => {
    const clock = setInterval(() => setTick(Date.now()), 1000);
    const poll = setInterval(() => {
      if (user && user.role === 'member') load();
    }, 20000);

    let unsubSchedules: (() => void) | undefined;
    let unsubNotifs: (() => void) | undefined;
    if (mode === 'firebase' && user) {
      const db = getFirebaseDb();
      if (db) {
        unsubSchedules = onSnapshot(
          query(collection(db, 'schedules'), where('participantUids', 'array-contains', user.uid)),
          () => load(),
          () => {}
        );
        unsubNotifs = onSnapshot(
          query(collection(db, 'notifications'), where('recipientUid', '==', user.uid)),
          () => load(),
          () => {}
        );
      }
    }

    return () => {
      clearInterval(clock);
      clearInterval(poll);
      if (unsubSchedules) unsubSchedules();
      if (unsubNotifs) unsubNotifs();
    };
  }, [mode, user, load]);

  async function markRead(id: string) {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch {
      // ignore
    }
  }

  async function handleLogout() {
    await logout();
    router.replace('/');
  }

  if (authLoading || !user || user.role !== 'member' || loading) {
    return <PageLoader label="Loading your assessment dashboard..." />;
  }

  const serverNow = tick + serverOffset;
  const unreadCount = notifications.filter((n) => !n.read).length;
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  const userInitial = firstName.charAt(0).toUpperCase() || 'M';
  const todayLabel = new Date(serverNow).toLocaleDateString([], {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const nonCancelledSchedules = schedules.filter((s) => s.memberAction !== 'cancelled');
  const heroTotal = nonCancelledSchedules.length;
  const heroDone = nonCancelledSchedules.filter(
    (s) => s.memberAction === 'submitted_hidden' || s.memberAction === 'released'
  ).length;

  const isScheduleCanResume = (s: MemberSchedule) =>
    s.memberAction === 'resume' && (s.activeAttemptExpiresAt ?? 0) > serverNow;
  const isScheduleCanStart = (s: MemberSchedule) => {
    const windowOpen = serverNow >= s.startAt && serverNow < s.endAt;
    return s.memberAction === 'can_start' || (s.memberAction === 'upcoming' && windowOpen);
  };

  const upNextSchedules = schedules
    .filter(
      (s) =>
        isScheduleCanResume(s) ||
        isScheduleCanStart(s) ||
        (s.memberAction === 'upcoming' && serverNow < s.startAt)
    )
    .sort((a, b) => a.startAt - b.startAt);

  const upNextIds = new Set(upNextSchedules.map((s) => s.id));
  const otherSchedules = schedules.filter((s) => !upNextIds.has(s.id));

  const primaryActionSchedule =
    upNextSchedules.find((s) => isScheduleCanResume(s)) ??
    upNextSchedules.find((s) => isScheduleCanStart(s)) ??
    null;

  function renderScheduleCard(s: MemberSchedule) {
    const notYetStarted = serverNow < s.startAt;
    const canStart = isScheduleCanStart(s);
    const canResume = isScheduleCanResume(s);

    return (
      <GlassCard key={s.id} className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge tone={s.quizSubject === 'git' ? 'blue' : 'violet'}>
              {s.quizSubject === 'git' ? 'Git & GitHub' : 'Prompt Engineering'}
            </Badge>
            <Badge tone={statusBadgeTone(s.status)}>
              {humanizeStatus(s.status)}
            </Badge>
            {s.isIndividualReschedule && (
              <Badge tone="cyan">Rescheduled For You</Badge>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
            <Clock className="h-3.5 w-3.5 text-blue-400" />
            {s.durationMinutes} min limit
          </span>
        </div>

        <div>
          <h3 className="text-base font-bold text-white">{s.title}</h3>
          <p className="text-xs text-slate-400 mt-0.5">{s.quizTitle}</p>
          {s.instructions && (
            <p className="text-xs text-slate-300/90 mt-2 leading-relaxed">
              {s.instructions}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-slate-950/60 border border-white/[0.06] px-3.5 py-2.5 text-[11px] text-slate-400">
          <div>
            Opens: <strong className="text-slate-200">{formatDateTime(s.startAt)}</strong>
          </div>
          <div>
            Closes: <strong className="text-slate-200">{formatDateTime(s.endAt)}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {canResume ? (
            <>
              <span className="text-xs text-emerald-300 font-medium tabular-nums">
                In progress · {s.answeredCount}/{s.totalQuestions} answered ·{' '}
                {formatCountdown((s.activeAttemptExpiresAt ?? serverNow) - serverNow)} left
              </span>
              <Button
                variant="success"
                onClick={() => router.push(`/exam/${s.id}`)}
              >
                <RotateCcw className="h-4 w-4" />
                Resume Quiz
              </Button>
            </>
          ) : s.memberAction === 'submitted_hidden' ? (
            <>
              <div className="flex items-center gap-2 text-xs text-amber-300">
                <EyeOff className="h-4 w-4 text-amber-400" />
                Submitted · Results will be announced soon.
              </div>
              <Badge tone="amber">Under Evaluation</Badge>
            </>
          ) : s.memberAction === 'released' && s.releasedResultId ? (
            <>
              <span className="text-xs text-emerald-300 font-medium">
                Your result has been released!
              </span>
              <Link href={`/results/${s.releasedResultId}`}>
                <Button size="sm" variant="primary">
                  View Report
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </>
          ) : s.memberAction === 'cancelled' ? (
            <span className="text-xs text-rose-300">
              This schedule was cancelled by the team leader.
            </span>
          ) : s.memberAction === 'missed' ? (
            <span className="text-xs text-rose-300">
              Window ended. Contact the team leader if you need rescheduling.
            </span>
          ) : notYetStarted ? (
            <>
              <div className="flex items-center gap-2 text-xs text-blue-300 tabular-nums">
                <Clock className="h-4 w-4" />
                Starts in <strong>{formatCountdown(s.startAt - serverNow)}</strong>
              </div>
              <Button disabled variant="secondary">
                <Lock className="h-3.5 w-3.5" />
                Locked Until Start
              </Button>
            </>
          ) : canStart ? (
            <>
              <span className="text-xs text-emerald-300 tabular-nums">
                Window live · Closes in {formatCountdown(s.endAt - serverNow)}
              </span>
              <Button
                variant="violet"
                onClick={() => router.push(`/exam/${s.id}`)}
              >
                <Play className="h-4 w-4" />
                Start Quiz
              </Button>
            </>
          ) : null}
        </div>
      </GlassCard>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f5efe4]">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-white/[0.07] bg-[#fffaf2]/90 backdrop-blur-xl">
        <div className="max-w-md lg:max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-start sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
              <span>{todayLabel}</span>
              <span>·</span>
              <span>@{user.username}</span>
              {mode === 'local-test' && <Badge tone="amber">QA Mode</Badge>}
            </div>
            <h1 className="font-serif text-3xl font-normal leading-tight text-white mt-0.5 truncate">
              {getGreeting(serverNow)},{' '}
              <i className="text-[#c98528]">{firstName}</i>
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={handleLogout}
              aria-label="Logout"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
            <button
              type="button"
              onClick={() => setPwOpen(true)}
              aria-label="Open profile and password settings"
              title="Change Password"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-[#1f1914] text-sm font-semibold text-[#fff7ea] ring-2 ring-[#ebe1d1] transition-transform hover:scale-105"
            >
              {userInitial}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-md lg:max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-28 lg:pb-7 space-y-6">
        {user.mustChangePassword && (
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              Please update your temporary initial password to secure your account.
            </div>
            <Button size="sm" variant="secondary" onClick={() => setPwOpen(true)}>
              Update Now
            </Button>
          </div>
        )}

        {/* Navigation Tabs (desktop only — mobile uses floating BottomNav) */}
        <div className="hidden lg:flex flex-wrap gap-2">
          {[
            { id: 'assessments', label: 'Scheduled Assessments', icon: CalendarClock },
            { id: 'results', label: `My Results (${released.length + unreleased.length})`, icon: CheckCircle2 },
            { id: 'analytics', label: 'Performance Analytics', icon: BarChart3 },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as 'assessments' | 'results' | 'analytics')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border cursor-pointer transition-all ${
                tab === t.id
                  ? 'bg-[#1f1914] border-[#1f1914] text-[#fff7ea]'
                  : 'bg-[#fffaf2] border-[#ebe1d1] text-slate-400 hover:text-slate-100'
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: Assessments */}
        {tab === 'assessments' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-5">
              {/* Hero Progress Card + Quick Start Pill */}
              <div className="space-y-3">
                <ProgressHero done={heroDone} total={heroTotal} />
                {primaryActionSchedule && (() => {
                  const resume = isScheduleCanResume(primaryActionSchedule);
                  const detail = resume
                    ? `${primaryActionSchedule.quizTitle} · ${formatCountdown(
                        (primaryActionSchedule.activeAttemptExpiresAt ?? serverNow) - serverNow
                      )} left`
                    : `${primaryActionSchedule.quizTitle} · Closes ${formatCountdown(
                        primaryActionSchedule.endAt - serverNow
                      )}`;
                  return (
                    <StartPill
                      label={resume ? 'Resume quiz' : 'Start quiz'}
                      detail={detail}
                      onClick={() => router.push(`/exam/${primaryActionSchedule.id}`)}
                    />
                  );
                })()}
              </div>

              {/* Up Next */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="font-serif text-xl font-normal text-white">Up next</h2>
                  <span className="text-[11px] font-medium text-slate-400">
                    {upNextSchedules.length} scheduled
                  </span>
                </div>

                {schedules.length === 0 ? (
                  <EmptyState
                    icon={CalendarClock}
                    title="No quizzes scheduled yet"
                    description="Assigned assessments appear here automatically once the team leader publishes a schedule."
                  />
                ) : upNextSchedules.length === 0 ? (
                  <div className="glass-card px-4 py-5 text-center text-xs text-slate-400">
                    No active or upcoming tests right now.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {upNextSchedules.map((s) => {
                      const canResume = isScheduleCanResume(s);
                      const canStart = isScheduleCanStart(s);
                      const expanded = expandedScheduleId === s.id;
                      const sub = canResume
                        ? `${s.quizTitle} · ${s.answeredCount}/${s.totalQuestions} answered · ${formatCountdown(
                            (s.activeAttemptExpiresAt ?? serverNow) - serverNow
                          )} left`
                        : canStart
                          ? `${s.quizTitle} · Live · Closes in ${formatCountdown(s.endAt - serverNow)}`
                          : `${s.quizTitle} · Starts in ${formatCountdown(s.startAt - serverNow)}`;

                      return (
                        <div key={s.id} className="space-y-2">
                          <UpNextRow
                            time={formatRowTime(s.startAt, serverNow)}
                            title={s.title}
                            sub={sub}
                            tag={`${s.durationMinutes} min`}
                            active={canResume || canStart}
                            onClick={() =>
                              setExpandedScheduleId((prev) => (prev === s.id ? null : s.id))
                            }
                          />
                          {expanded && renderScheduleCard(s)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Submitted / Released / Missed / Cancelled */}
              {otherSchedules.length > 0 && (
                <section className="space-y-3 pt-1">
                  <h2 className="font-serif text-xl font-normal text-white px-0.5">
                    Completed &amp; past
                  </h2>
                  <div className="space-y-3">
                    {otherSchedules.map((s) => renderScheduleCard(s))}
                  </div>
                </section>
              )}
            </div>

            {/* Sidebar: Notifications & Reschedule Alerts */}
            <div className="lg:col-span-4 space-y-4">
              <GlassCard className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Bell className="h-4 w-4 text-blue-400" />
                    Notifications
                  </h3>
                  <Badge tone="blue">{unreadCount} new</Badge>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No notifications yet.</p>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => !n.read && markRead(n.id)}
                        className={`rounded-xl border p-3 text-xs transition-colors ${
                          n.read
                            ? 'border-white/[0.05] bg-white/[0.02] text-slate-400'
                            : 'border-blue-500/30 bg-blue-500/10 text-slate-100 cursor-pointer'
                        }`}
                      >
                        <div className="font-semibold">{n.title}</div>
                        <p className="mt-0.5 text-[11px] opacity-85 leading-relaxed">{n.message}</p>
                        <div className="mt-1 text-[10px] text-slate-500">
                          {formatDateTime(n.createdAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>

              {reschedules.length > 0 && (
                <GlassCard className="p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <History className="h-4 w-4 text-violet-400" />
                    Reschedule Updates
                  </h3>
                  <div className="space-y-2">
                    {reschedules.map((h) => (
                      <div
                        key={h.id}
                        className="rounded-xl border border-violet-500/20 bg-violet-500/8 p-3 text-[11px] text-slate-200 space-y-1"
                      >
                        <div className="font-semibold">{h.quizTitle}</div>
                        <div className="text-violet-300">
                          New window: {formatDateTime(h.newStartAt)}
                        </div>
                        <div className="text-slate-400">{h.reason}</div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Results */}
        {tab === 'results' && (
          <div className="space-y-5">
            {unreleased.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                  <EyeOff className="h-4 w-4" />
                  Submitted — Under Evaluation
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {unreleased.map((u) => (
                    <GlassCard key={u.attemptId} className="p-5 space-y-2 border-amber-500/20">
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone={u.quizSubject === 'git' ? 'blue' : 'violet'}>
                          {u.quizSubject === 'git' ? 'Git & GitHub' : 'Prompt Eng.'}
                        </Badge>
                        <Badge tone="amber">Pending Release</Badge>
                      </div>
                      <h3 className="text-sm font-bold text-white">{u.quizTitle}</h3>
                      <p className="text-xs text-slate-300">{u.message}</p>
                      <p className="text-[11px] text-slate-500">
                        Submitted: {formatDateTime(u.submittedAt)}
                      </p>
                    </GlassCard>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <h2 className="text-sm font-bold text-white">Released Results</h2>
              {released.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No released results yet"
                  description="Your scores, answer explanations, and detailed topic feedback appear here once released by the team leader."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {released.map((r) => (
                    <GlassCard key={r.id} hover className="p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <Badge tone={r.quizSubject === 'git' ? 'blue' : 'violet'}>
                          {r.quizSubject === 'git' ? 'Git & GitHub' : 'Prompt Eng.'}
                        </Badge>
                        <span className="text-2xl font-extrabold text-white tabular-nums">
                          {r.percentage}%
                        </span>
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">{r.quizTitle}</h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Score: {r.score}/{r.totalMarks} · Accuracy: {r.accuracy}% · Time:{' '}
                          {formatDuration(r.completionTimeSeconds)}
                        </p>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-white/[0.06]">
                        <span>
                          {r.correctCount}✓ · {r.incorrectCount}✗ · {r.unansweredCount} skipped
                        </span>
                        <Link href={`/results/${r.id}`}>
                          <Button size="sm">
                            Detailed Report
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      </div>
                    </GlassCard>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Personal Analytics */}
        {tab === 'analytics' && analytics && (
          <div className="space-y-5">
            {released.length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="Analytics unlock after result release"
                description="Your personal performance analytics update automatically once the team leader releases your evaluated quiz results."
              />
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {[
                    { label: 'Released Quizzes', val: analytics.completedAttempts },
                    { label: 'Average Score', val: `${analytics.averagePercentage}%` },
                    { label: 'Average Accuracy', val: `${analytics.averageAccuracy}%` },
                    { label: 'Avg Time / Question', val: formatDuration(analytics.averageTimePerQuestion) },
                  ].map((s) => (
                    <GlassCard key={s.label} className="p-4">
                      <div className="text-[11px] text-slate-400">{s.label}</div>
                      <div className="mt-1 text-xl font-bold text-white tabular-nums">{s.val}</div>
                    </GlassCard>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <GlassCard className="p-5 space-y-3">
                    <h3 className="text-sm font-bold text-white">Your Progress Trend</h3>
                    <TrendAreaChart data={analytics.trend} />
                  </GlassCard>
                  <GlassCard className="p-5 space-y-3">
                    <h3 className="text-sm font-bold text-white">Accuracy by Difficulty</h3>
                    <DifficultyAccuracyChart stats={analytics.difficultyStats} />
                  </GlassCard>
                </div>

                <GlassCard className="p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white">Your Topic-Wise Accuracy</h3>
                  <TopicAccuracyChart topics={analytics.topicStats} />
                </GlassCard>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <GlassCard className="p-5 border-emerald-500/20 space-y-2">
                    <div className="font-bold uppercase tracking-wider text-emerald-300">
                      Strengths
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {analytics.strengths.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </GlassCard>
                  <GlassCard className="p-5 border-rose-500/20 space-y-2">
                    <div className="font-bold uppercase tracking-wider text-rose-300">
                      Areas to Strengthen
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {analytics.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </GlassCard>
                  <GlassCard className="p-5 border-blue-500/20 space-y-2">
                    <div className="font-bold uppercase tracking-wider text-blue-300">
                      Recommended Next Steps
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {analytics.recommendations.map((rec, i) => <li key={i}>{rec}</li>)}
                    </ul>
                  </GlassCard>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      <BottomNav
        items={[
          {
            label: 'Tests',
            icon: CalendarClock,
            active: tab === 'assessments',
            onClick: () => setTab('assessments'),
          },
          {
            label: 'Results',
            icon: CheckCircle2,
            active: tab === 'results',
            onClick: () => setTab('results'),
          },
          {
            label: 'Stats',
            icon: BarChart3,
            active: tab === 'analytics',
            onClick: () => setTab('analytics'),
          },
          {
            label: 'Profile',
            icon: User,
            active: pwOpen,
            onClick: () => setPwOpen(true),
          },
        ]}
      />

      <ChangePasswordModal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        forceNotice={user.mustChangePassword}
      />
    </div>
  );
}
