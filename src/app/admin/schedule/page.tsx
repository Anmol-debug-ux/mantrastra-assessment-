'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Send,
  FileEdit,
  Ban,
  CheckCircle2,
  History,
  Users,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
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
import { formatDateTime, safeErrorMessage, toDatetimeLocalValue } from '@/lib/utils';
import type {
  QuizDocument,
  RescheduleHistoryRecord,
  ScheduleRecord,
  UserProfile,
} from '@/types/portal';

export default function AdminSchedulePage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [quizzes, setQuizzes] = useState<QuizDocument[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [history, setHistory] = useState<RescheduleHistoryRecord[]>([]);
  const [serverNow, setServerNow] = useState<number>(0);

  const [quizId, setQuizId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState(
    '30-minute closed-book timed assessment. Answers auto-save and auto-submit on expiry.'
  );
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [startLocal, setStartLocal] = useState('');
  const [endLocal, setEndLocal] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        schedules: ScheduleRecord[];
        quizzes: QuizDocument[];
        members: UserProfile[];
        rescheduleHistory: RescheduleHistoryRecord[];
        serverNow: number;
      }>('/api/admin/schedules');
      setSchedules(data.schedules);
      setQuizzes(data.quizzes);
      setMembers(data.members);
      setHistory(data.rescheduleHistory);
      setServerNow(data.serverNow);

      const activeQuizzes = data.quizzes.filter((q) => q.active);
      if (!quizId && activeQuizzes[0]) {
        setQuizId(activeQuizzes[0].id);
        setTitle(`${activeQuizzes[0].shortTitle} – Team Evaluation`);
      }
      if (selectedUids.length === 0) {
        setSelectedUids(data.members.filter((m) => m.active).map((m) => m.uid));
      }
      if (!startLocal) {
        setStartLocal(toDatetimeLocalValue(data.serverNow + 5 * 60 * 1000));
        setEndLocal(toDatetimeLocalValue(data.serverNow + 65 * 60 * 1000));
      }
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, quizId, selectedUids.length, startLocal]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleUid(uid: string) {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  async function handleCreate(publish: boolean) {
    if (!quizId || !title.trim() || selectedUids.length === 0) {
      toast('Select a quiz, title, and at least one participant.', 'error');
      return;
    }
    const startAt = new Date(startLocal).getTime();
    const endAt = new Date(endLocal).getTime();
    if (Number.isNaN(startAt) || Number.isNaN(endAt) || endAt <= startAt) {
      toast('End time must be after start time.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/admin/schedules', {
        method: 'POST',
        body: JSON.stringify({
          quizId,
          title,
          instructions,
          participantUids: selectedUids,
          startAt,
          endAt,
          publish,
        }),
      });
      toast(publish ? 'Quiz schedule published to selected members!' : 'Schedule saved as draft.', 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function updateScheduleStatus(id: string, status: 'scheduled' | 'cancelled') {
    try {
      await apiFetch(`/api/admin/schedules/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast(status === 'scheduled' ? 'Schedule published.' : 'Schedule cancelled.', 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  return (
    <AdminShell
      title="Schedule Quizzes"
      subtitle="Control participant eligibility and server-enforced exam windows. Quizzes stay hidden until published."
    >
      {loading ? (
        <PageLoader label="Loading schedules..." />
      ) : (
        <div className="space-y-6">
          {/* Scheduler Form */}
          <GlassCard className="p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
                <CalendarClock className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">Create &amp; Publish Quiz Schedule</h2>
                <p className="text-[11px] text-slate-400">
                  Trusted server clock reference: {formatDateTime(serverNow)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Select Quiz
                </label>
                <select
                  value={quizId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setQuizId(id);
                    const found = quizzes.find((q) => q.id === id);
                    if (found) setTitle(`${found.shortTitle} – Team Evaluation`);
                  }}
                  className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
                >
                  {quizzes
                    .filter((q) => q.active)
                    .map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.code} · {q.title} ({q.durationMinutes} min, {q.totalMarks} marks)
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Schedule Title
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
                  placeholder="e.g. Git Round 1 – Cohort A"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Exam Window Start
                </label>
                <input
                  type="datetime-local"
                  value={startLocal}
                  onChange={(e) => setStartLocal(e.target.value)}
                  className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Exam Window End (Deadline)
                </label>
                <input
                  type="datetime-local"
                  value={endLocal}
                  onChange={(e) => setEndLocal(e.target.value)}
                  className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Select Eligible Team Members ({selectedUids.length} selected)
              </label>
              {members.length === 0 ? (
                <p className="text-xs text-amber-300">
                  No member accounts exist yet. Provision members in Team Members first.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {members.map((m) => {
                    const checked = selectedUids.includes(m.uid);
                    return (
                      <button
                        key={m.uid}
                        type="button"
                        disabled={!m.active}
                        onClick={() => toggleUid(m.uid)}
                        className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-all cursor-pointer disabled:opacity-40 ${
                          checked
                            ? 'border-blue-400/45 bg-blue-500/18 text-white'
                            : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <CheckCircle2
                          className={`h-3.5 w-3.5 ${checked ? 'text-blue-400' : 'text-slate-600'}`}
                        />
                        {m.name}
                        {!m.active && <span className="text-[10px] text-rose-400">(inactive)</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Instructions Shown Before Start
              </label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2 border-t border-white/[0.06]">
              <Button
                type="button"
                variant="secondary"
                loading={submitting}
                onClick={() => handleCreate(false)}
              >
                <FileEdit className="h-3.5 w-3.5" />
                Save as Draft
              </Button>
              <Button
                type="button"
                variant="violet"
                loading={submitting}
                onClick={() => handleCreate(true)}
              >
                <Send className="h-3.5 w-3.5" />
                Confirm &amp; Publish Schedule
              </Button>
            </div>
          </GlassCard>

          {/* Existing Schedules */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-white">All Schedules ({schedules.length})</h2>
            {schedules.length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title="No quizzes scheduled yet"
                description="Schedule one of the six prebuilt quizzes above to make it appear on selected members' dashboards."
              />
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {schedules.map((s) => (
                  <GlassCard
                    key={s.id}
                    className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge tone={statusBadgeTone(s.status)}>
                          {humanizeStatus(s.status)}
                        </Badge>
                        <Badge tone={s.quizSubject === 'git' ? 'blue' : 'violet'}>
                          {s.quizSubject === 'git' ? 'Git & GitHub' : 'Prompt Eng.'}
                        </Badge>
                        {s.isIndividualReschedule && (
                          <Badge tone="cyan">Individual Reschedule</Badge>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-white truncate">{s.title}</h3>
                      <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Start: <strong className="text-slate-200">{formatDateTime(s.startAt)}</strong></span>
                        <span>End: <strong className="text-slate-200">{formatDateTime(s.endAt)}</strong></span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {Object.values(s.participantNames || {}).join(', ') ||
                            `${s.participantUids.length} member(s)`}
                        </span>
                      </div>
                      {s.reason && (
                        <p className="text-[11px] text-amber-300/90">Reason: {s.reason}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {s.status === 'draft' && (
                        <Button size="sm" onClick={() => updateScheduleStatus(s.id, 'scheduled')}>
                          <Send className="h-3.5 w-3.5" />
                          Publish
                        </Button>
                      )}
                      {(s.status === 'draft' || s.status === 'scheduled' || s.status === 'rescheduled') &&
                        serverNow < s.startAt && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => updateScheduleStatus(s.id, 'cancelled')}
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Cancel
                          </Button>
                        )}
                    </div>
                  </GlassCard>
                ))}
              </div>
            )}
          </div>

          {/* Reschedule History */}
          {history.length > 0 && (
            <GlassCard className="p-5 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <History className="h-4 w-4 text-violet-400" />
                Individual Rescheduling History
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-white/[0.07]">
                    <tr>
                      <th className="py-2 pr-4">Member</th>
                      <th className="py-2 pr-4">Quiz</th>
                      <th className="py-2 pr-4">New Window</th>
                      <th className="py-2 pr-4">Reason / Attendance Note</th>
                      <th className="py-2">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] text-slate-300">
                    {history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 pr-4 font-medium text-white">{h.memberName}</td>
                        <td className="py-2.5 pr-4">{h.quizTitle}</td>
                        <td className="py-2.5 pr-4 whitespace-nowrap">
                          {formatDateTime(h.newStartAt)}
                        </td>
                        <td className="py-2.5 pr-4">
                          {h.reason}
                          {h.attendanceNote && (
                            <span className="block text-[11px] text-slate-500">
                              Note: {h.attendanceNote}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-slate-400">{h.createdBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </AdminShell>
  );
}
