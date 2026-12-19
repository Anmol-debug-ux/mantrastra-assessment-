'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  Activity,
  RefreshCw,
  CalendarPlus,
  UserX,
  Clock,
  History,
  Radio,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/components/AuthProvider';
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Modal,
  PageLoader,
  ProgressBar,
  humanizeStatus,
  statusBadgeTone,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { getFirebaseDb } from '@/lib/firebase/client';
import {
  formatClock,
  formatDateTime,
  safeErrorMessage,
  toDatetimeLocalValue,
} from '@/lib/utils';
import type { LiveMonitorRow, RescheduleHistoryRecord } from '@/types/portal';

export default function AdminMonitoringPage() {
  const { toast } = useToast();
  const { mode } = useAuth();
  const [rows, setRows] = useState<LiveMonitorRow[]>([]);
  const [history, setHistory] = useState<RescheduleHistoryRecord[]>([]);
  const [serverOffset, setServerOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Reschedule modal
  const [resTarget, setResTarget] = useState<LiveMonitorRow | null>(null);
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [authorizeRetake, setAuthorizeRetake] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Absent modal
  const [absentTarget, setAbsentTarget] = useState<LiveMonitorRow | null>(null);
  const [absentNote, setAbsentNote] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{
        serverNow: number;
        rows: LiveMonitorRow[];
        rescheduleHistory: RescheduleHistoryRecord[];
      }>('/api/admin/monitoring');
      setRows(data.rows);
      setHistory(data.rescheduleHistory);
      setServerOffset(data.serverNow - Date.now());
      setTick(Date.now());
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      void load();
    }, 0);

    // Real-time Firestore listener in production Firebase mode
    let unsub: (() => void) | undefined;
    if (mode === 'firebase') {
      const db = getFirebaseDb();
      if (db) {
        unsub = onSnapshot(
          collection(db, 'attempts'),
          () => {
            void load();
          },
          () => {
            // fallback poll handles transient listener errors
          }
        );
      }
    }

    const pollTimer = setInterval(load, 10000);
    const clockTimer = setInterval(() => setTick(Date.now()), 1000);
    return () => {
      clearTimeout(initTimer);
      if (unsub) unsub();
      clearInterval(pollTimer);
      clearInterval(clockTimer);
    };
  }, [load, mode]);

  const now = tick + serverOffset;

  function openReschedule(row: LiveMonitorRow) {
    setResTarget(row);
    setNewStart(toDatetimeLocalValue(now + 10 * 60 * 1000));
    setNewEnd(toDatetimeLocalValue(now + 70 * 60 * 1000));
    setReason(row.status === 'absent' ? 'Missed original scheduled window' : '');
    setNote(row.attendanceNote || '');
    setAuthorizeRetake(false);
  }

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!resTarget) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/monitoring/reschedule', {
        method: 'POST',
        body: JSON.stringify({
          originalScheduleId: resTarget.scheduleId,
          uid: resTarget.uid,
          newStartAt: new Date(newStart).getTime(),
          newEndAt: new Date(newEnd).getTime(),
          reason,
          attendanceNote: note,
          originalAttemptId: resTarget.attemptId,
          authorizeRetake,
        }),
      });
      toast(`Rescheduled ${resTarget.quizTitle} for ${resTarget.memberName}.`, 'success');
      setResTarget(null);
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAbsent(e: React.FormEvent) {
    e.preventDefault();
    if (!absentTarget) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/monitoring/absent', {
        method: 'POST',
        body: JSON.stringify({
          scheduleId: absentTarget.scheduleId,
          uid: absentTarget.uid,
          attendanceNote: absentNote,
        }),
      });
      toast(`Marked ${absentTarget.memberName} absent.`, 'success');
      setAbsentTarget(null);
      setAbsentNote('');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const counts = {
    in_progress: rows.filter((r) => r.status === 'in_progress').length,
    not_started: rows.filter((r) => r.status === 'not_started').length,
    submitted: rows.filter((r) => r.status === 'submitted').length,
    expired_submitted: rows.filter((r) => r.status === 'expired_submitted').length,
    absent: rows.filter((r) => r.status === 'absent').length,
  };

  const visible = rows.filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter));

  return (
    <AdminShell
      title="Live Monitoring & Rescheduling"
      subtitle="Track participant status, progress, remaining time, and reschedule absent members individually."
      actions={
        <div className="flex items-center gap-2">
          <Badge tone="emerald">
            <Radio className="h-3 w-3 animate-pulse" />
            {mode === 'firebase' ? 'Firestore Live' : 'Auto-Sync 10s'}
          </Badge>
          <Button variant="secondary" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      }
    >
      {loading ? (
        <PageLoader label="Connecting to live exam telemetry..." />
      ) : (
        <div className="space-y-6">
          {/* Status Summary Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { id: 'in_progress', label: 'Attempting Now', count: counts.in_progress, tone: 'text-emerald-300 border-emerald-500/25 bg-emerald-500/10' },
              { id: 'not_started', label: 'Not Started', count: counts.not_started, tone: 'text-amber-300 border-amber-500/25 bg-amber-500/10' },
              { id: 'submitted', label: 'Submitted', count: counts.submitted, tone: 'text-blue-300 border-blue-500/25 bg-blue-500/10' },
              { id: 'expired_submitted', label: 'Time Expired', count: counts.expired_submitted, tone: 'text-violet-300 border-violet-500/25 bg-violet-500/10' },
              { id: 'absent', label: 'Absent', count: counts.absent, tone: 'text-rose-300 border-rose-500/25 bg-rose-500/10' },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setStatusFilter((prev) => (prev === s.id ? 'all' : s.id))}
                className={`rounded-2xl border p-4 text-left transition-all cursor-pointer ${s.tone} ${
                  statusFilter === s.id ? 'ring-2 ring-white/40' : 'opacity-90 hover:opacity-100'
                }`}
              >
                <div className="text-2xl font-bold tabular-nums">{s.count}</div>
                <div className="text-[11px] opacity-85 mt-0.5">{s.label}</div>
              </button>
            ))}
          </div>

          {/* Monitor Table */}
          {visible.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No matching exam sessions"
              description={
                rows.length === 0
                  ? 'Publish a quiz schedule to begin monitoring participants live.'
                  : 'No participants match the selected status filter.'
              }
            />
          ) : (
            <GlassCard className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-950/60 text-slate-400 border-b border-white/[0.07]">
                    <tr>
                      <th className="py-3 px-4">Participant</th>
                      <th className="py-3 px-4">Quiz / Schedule</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Progress</th>
                      <th className="py-3 px-4">Start / Submitted</th>
                      <th className="py-3 px-4">Remaining</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {visible.map((row) => {
                      const liveRem =
                        row.status === 'in_progress' && row.expiresAt
                          ? Math.max(0, Math.floor((row.expiresAt - now) / 1000))
                          : null;
                      return (
                        <tr key={`${row.scheduleId}-${row.uid}`} className="hover:bg-white/[0.02]">
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-white">{row.memberName}</div>
                            <div className="text-[10px] text-slate-500">@{row.username}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-200">{row.quizTitle}</div>
                            <div className="text-[10px] text-slate-500">{row.scheduleTitle}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <Badge tone={statusBadgeTone(row.status)}>
                              {humanizeStatus(row.status)}
                            </Badge>
                            {row.tabHiddenCount > 0 && (
                              <div className="mt-1 text-[10px] text-amber-400">
                                Tab away: {row.tabHiddenCount}×
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 w-44">
                            <div className="flex justify-between text-[10px] text-slate-400 mb-1 tabular-nums">
                              <span>
                                {row.answeredCount}/{row.totalQuestions} answered
                              </span>
                              <span>
                                {row.markedForReviewCount > 0 ? `${row.markedForReviewCount} rev` : ''}
                              </span>
                            </div>
                            <ProgressBar
                              value={row.answeredCount}
                              max={row.totalQuestions || 30}
                              tone={row.status === 'in_progress' ? 'emerald' : 'blue'}
                            />
                          </td>
                          <td className="py-3.5 px-4 text-[11px] text-slate-400 whitespace-nowrap">
                            <div>Start: {row.startedAt ? formatDateTime(row.startedAt) : '—'}</div>
                            {row.submittedAt && (
                              <div className="text-emerald-300">
                                Done: {formatDateTime(row.submittedAt)}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums">
                            {liveRem !== null ? (
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  liveRem < 300 ? 'text-rose-400' : 'text-emerald-300'
                                }`}
                              >
                                <Clock className="h-3.5 w-3.5" />
                                {formatClock(liveRem)}
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {row.status === 'not_started' && (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => {
                                    setAbsentTarget(row);
                                    setAbsentNote('');
                                  }}
                                >
                                  <UserX className="h-3.5 w-3.5" />
                                  Absent
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openReschedule(row)}
                              >
                                <CalendarPlus className="h-3.5 w-3.5" />
                                {row.status === 'submitted' || row.status === 'expired_submitted'
                                  ? 'Retake'
                                  : 'Reschedule'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          )}

          {/* Reschedule History */}
          {history.length > 0 && (
            <GlassCard className="p-5 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <History className="h-4 w-4 text-violet-400" />
                Preserved Reschedule History ({history.length})
              </h3>
              <div className="space-y-2">
                {history.slice(0, 8).map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-2.5 text-xs flex flex-wrap justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-white">{h.memberName}</span> ·{' '}
                      <span className="text-slate-300">{h.quizTitle}</span>
                      <span className="block text-[11px] text-slate-400 mt-0.5">
                        Reason: {h.reason}
                        {h.attendanceNote ? ` (${h.attendanceNote})` : ''}
                      </span>
                    </div>
                    <div className="text-right text-[11px] text-blue-300">
                      New window: {formatDateTime(h.newStartAt)}
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* Individual Reschedule Modal */}
      <Modal
        open={Boolean(resTarget)}
        onClose={() => setResTarget(null)}
        title="Reschedule Individual Attempt"
        subtitle={
          resTarget
            ? `Creates a private rescheduled window for ${resTarget.memberName} without altering other members or overwriting prior records.`
            : ''
        }
        maxWidth="max-w-lg"
      >
        <form onSubmit={submitReschedule} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">New Start Time</label>
              <input
                type="datetime-local"
                required
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="input-surface w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">New End Time</label>
              <input
                type="datetime-local"
                required
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="input-surface w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">Reason</label>
            <input
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Approved medical/college absence"
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">Attendance Note (Optional)</label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-surface w-full rounded-xl px-3.5 py-2 text-sm resize-none"
            />
          </div>
          {(resTarget?.status === 'submitted' || resTarget?.status === 'expired_submitted') && (
            <label className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={authorizeRetake}
                onChange={(e) => setAuthorizeRetake(e.target.checked)}
                required
                className="mt-0.5 accent-amber-500"
              />
              <span>
                I explicitly authorize a <strong>retake attempt</strong> for {resTarget.memberName}.
                Their original submitted attempt and result record will remain preserved.
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setResTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Confirm Reschedule
            </Button>
          </div>
        </form>
      </Modal>

      {/* Mark Absent Modal */}
      <Modal
        open={Boolean(absentTarget)}
        onClose={() => setAbsentTarget(null)}
        title="Mark Member Absent"
        subtitle={absentTarget ? `${absentTarget.memberName} – ${absentTarget.quizTitle}` : ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={submitAbsent} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs text-slate-300">Attendance Note</label>
            <textarea
              required
              rows={3}
              value={absentNote}
              onChange={(e) => setAbsentNote(e.target.value)}
              placeholder="Record reason for absence before optional rescheduling..."
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setAbsentTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={submitting}>
              Confirm Absent
            </Button>
          </div>
        </form>
      </Modal>
    </AdminShell>
  );
}
