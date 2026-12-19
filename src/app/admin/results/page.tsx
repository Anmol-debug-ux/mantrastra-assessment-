'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardCheck,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Save,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Modal,
  PageLoader,
  humanizeStatus,
  statusBadgeTone,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTime, formatDuration, safeErrorMessage } from '@/lib/utils';
import type { EvaluationStatus, ResultRecord } from '@/types/portal';

export default function AdminResultsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [results, setResults] = useState<ResultRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<'all' | 'hidden' | 'released'>('all');

  const [detail, setDetail] = useState<ResultRecord | null>(null);
  const [evalNotes, setEvalNotes] = useState('');
  const [evalStatus, setEvalStatus] = useState<EvaluationStatus>('evaluated');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ results: ResultRecord[] }>('/api/admin/results');
      setResults(data.results);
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

  function toggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function releaseBatch(ids: string[], release: boolean) {
    if (ids.length === 0) return;
    try {
      await apiFetch('/api/admin/results/release', {
        method: 'POST',
        body: JSON.stringify({ resultIds: ids, release }),
      });
      toast(
        `${release ? 'Released' : 'Hidden'} ${ids.length} result${ids.length === 1 ? '' : 's'}.`,
        'success'
      );
      setSelectedIds([]);
      await load();
      if (detail && ids.includes(detail.id)) {
        setDetail({ ...detail, released: release });
      }
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  async function saveEvaluation() {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ result: ResultRecord }>(`/api/admin/results/${detail.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ evaluationNotes: evalNotes, evaluationStatus: evalStatus }),
      });
      setDetail(res.result);
      toast('Evaluation notes & status saved.', 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  const visible = results.filter((r) =>
    filter === 'all' ? true : filter === 'released' ? r.released : !r.released
  );

  return (
    <AdminShell
      title="Results & Evaluation"
      subtitle="Review submitted attempts, add leader evaluation notes, and control when members see their scores."
      actions={
        selectedIds.length > 0 ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="success" onClick={() => releaseBatch(selectedIds, true)}>
              <Eye className="h-3.5 w-3.5" />
              Release Selected ({selectedIds.length})
            </Button>
            <Button size="sm" variant="secondary" onClick={() => releaseBatch(selectedIds, false)}>
              <EyeOff className="h-3.5 w-3.5" />
              Hide Selected
            </Button>
          </div>
        ) : undefined
      }
    >
      {loading ? (
        <PageLoader label="Loading evaluated submissions..." />
      ) : results.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No submitted quiz attempts yet"
          description="Once members submit scheduled quizzes (or timers expire), automatically evaluated records appear here for review before release."
        />
      ) : (
        <div className="space-y-5">
          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {[
                { id: 'all', label: `All (${results.length})` },
                { id: 'hidden', label: `Awaiting Release (${results.filter((r) => !r.released).length})` },
                { id: 'released', label: `Released (${results.filter((r) => r.released).length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setFilter(t.id as 'all' | 'hidden' | 'released')}
                  className={`rounded-xl px-3.5 py-2 text-xs font-medium border cursor-pointer ${
                    filter === t.id
                      ? 'bg-blue-600/20 border-blue-400/35 text-white'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {visible.some((r) => !r.released) && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setSelectedIds(visible.filter((r) => !r.released).map((r) => r.id))
                }
              >
                Select All Hidden
              </Button>
            )}
          </div>

          {/* Table */}
          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/60 text-slate-400 border-b border-white/[0.07]">
                  <tr>
                    <th className="py-3 px-4 w-10"></th>
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Quiz</th>
                    <th className="py-3 px-4">Score</th>
                    <th className="py-3 px-4">Accuracy</th>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Evaluation</th>
                    <th className="py-3 px-4">Visibility</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {visible.map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-4">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(r.id)}
                          onChange={() => toggleSelect(r.id)}
                          className="accent-blue-500 h-3.5 w-3.5"
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-white">{r.memberName}</div>
                        <div className="text-[10px] text-slate-500">
                          {formatDateTime(r.submittedAt)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-200 font-medium">{r.quizTitle}</div>
                        <Badge tone={r.quizSubject === 'git' ? 'blue' : 'violet'} className="mt-1">
                          {r.quizSubject === 'git' ? 'Git & GitHub' : 'Prompt Eng.'}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        <div className="font-bold text-white">
                          {r.score}/{r.totalMarks}
                        </div>
                        <div className="text-[11px] text-blue-300">{r.percentage}%</div>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-slate-200">
                        {r.accuracy}%
                        <div className="text-[10px] text-slate-500">
                          {r.correctCount}✓ {r.incorrectCount}✗ {r.unansweredCount}–
                        </div>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-slate-300 whitespace-nowrap">
                        {formatDuration(r.completionTimeSeconds)}
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge tone={statusBadgeTone(r.evaluationStatus)}>
                          {humanizeStatus(r.evaluationStatus)}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge tone={r.released ? 'emerald' : 'amber'}>
                          {r.released ? 'Released' : 'Hidden'}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setDetail(r);
                              setEvalNotes(r.evaluationNotes || '');
                              setEvalStatus(r.evaluationStatus);
                            }}
                          >
                            Review
                          </Button>
                          <Button
                            size="sm"
                            variant={r.released ? 'ghost' : 'success'}
                            onClick={() => releaseBatch([r.id], !r.released)}
                          >
                            {r.released ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            {r.released ? 'Hide' : 'Release'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {/* Detailed Evaluation Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.memberName} — ${detail.quizTitle}` : ''}
        subtitle={
          detail
            ? `Submitted ${formatDateTime(detail.submittedAt)} · Completion time ${formatDuration(detail.completionTimeSeconds)}`
            : ''
        }
        maxWidth="max-w-4xl"
      >
        {detail && (
          <div className="space-y-5">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Score', val: `${detail.score}/${detail.totalMarks} (${detail.percentage}%)` },
                { label: 'Accuracy', val: `${detail.accuracy}%` },
                { label: 'Correct / Wrong / Skip', val: `${detail.correctCount} / ${detail.incorrectCount} / ${detail.unansweredCount}` },
                { label: 'Avg Time / Q', val: formatDuration(detail.averageTimePerQuestion) },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-xl border border-white/[0.07] bg-slate-950/60 p-3"
                >
                  <div className="text-[10px] text-slate-400">{s.label}</div>
                  <div className="mt-1 text-sm font-bold text-white tabular-nums">{s.val}</div>
                </div>
              ))}
            </div>

            {/* Evaluation Controls */}
            <div className="rounded-2xl border border-blue-500/20 bg-blue-500/8 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-blue-300">
                  Team Leader Evaluation Notes
                </h4>
                <div className="flex items-center gap-2">
                  <select
                    value={evalStatus}
                    onChange={(e) => setEvalStatus(e.target.value as EvaluationStatus)}
                    className="input-surface rounded-lg px-3 py-1.5 text-xs"
                  >
                    <option value="pending">Pending</option>
                    <option value="evaluated">Evaluated</option>
                    <option value="approved">Approved</option>
                  </select>
                  <Button size="sm" onClick={saveEvaluation} loading={saving}>
                    <Save className="h-3.5 w-3.5" />
                    Save Review
                  </Button>
                  <Button
                    size="sm"
                    variant={detail.released ? 'danger' : 'success'}
                    onClick={() => releaseBatch([detail.id], !detail.released)}
                  >
                    {detail.released ? 'Hide Result' : 'Release Result'}
                  </Button>
                </div>
              </div>
              <textarea
                rows={2}
                value={evalNotes}
                onChange={(e) => setEvalNotes(e.target.value)}
                placeholder="Add leader feedback or verification remarks..."
                className="input-surface w-full rounded-xl px-3.5 py-2 text-xs resize-none"
              />
            </div>

            {/* Strengths / Weaknesses */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-3.5 space-y-1.5">
                <div className="font-semibold text-emerald-300">Observed Strengths</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-300">
                  {detail.strengths.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/8 p-3.5 space-y-1.5">
                <div className="font-semibold text-rose-300">Observed Weaknesses</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-300">
                  {detail.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            </div>

            {/* Question-wise Breakdown */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Question-by-Question Review ({detail.questionBreakdown.length})
              </h4>
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {detail.questionBreakdown.map((q) => (
                  <div
                    key={q.questionId}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {q.isUnanswered ? (
                          <MinusCircle className="h-4 w-4 text-slate-400" />
                        ) : q.isCorrect ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <XCircle className="h-4 w-4 text-rose-400" />
                        )}
                        <span className="font-mono text-slate-400">Q{q.order}</span>
                        <Badge tone="neutral">{q.topic}</Badge>
                        {q.markedForReview && <Badge tone="amber">Reviewed</Badge>}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                        <Clock className="h-3 w-3" />
                        {formatDuration(q.activeTimeSeconds)}
                      </span>
                    </div>
                    <p className="text-slate-100 leading-relaxed">{q.prompt}</p>
                    <div className="flex flex-wrap gap-4 text-[11px]">
                      <span>
                        Selected:{' '}
                        <strong className={q.isCorrect ? 'text-emerald-300 uppercase' : 'text-rose-300 uppercase'}>
                          {q.selectedOptionId ?? 'Skipped'}
                        </strong>
                      </span>
                      <span>
                        Correct:{' '}
                        <strong className="text-emerald-300 uppercase">{q.correctOptionId}</strong>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {q.explanation}
                      {q.referenceUrl && (
                        <a
                          href={q.referenceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-2 inline-flex items-center gap-0.5 text-blue-400 hover:underline"
                        >
                          Ref <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </AdminShell>
  );
}
