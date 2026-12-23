'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Clock,
  Flag,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Send,
  AlertTriangle,
  Cloud,
  CloudOff,
  Loader2,
  Code2,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { Badge, Button, Modal, PageLoader, ProgressBar, useToast } from '@/components/ui';
import { apiFetch, ApiRequestError } from '@/lib/apiClient';
import { cn, formatClock, safeErrorMessage } from '@/lib/utils';
import type {
  AttemptRecord,
  AttemptResponsesDoc,
  OptionId,
  PublicQuestion,
} from '@/types/portal';

interface PendingDelta {
  selectedOptionId?: OptionId | null;
  markedForReview?: boolean;
  activeTimeDeltaSeconds: number;
  visited?: boolean;
}

export default function LiveExamPage() {
  const { scheduleId } = useParams<{ scheduleId: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState('');
  const [attempt, setAttempt] = useState<AttemptRecord | null>(null);
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Local mirrored answers for instant zero-lag exam UX
  const [selections, setSelections] = useState<Record<string, OptionId | null>>({});
  const [reviewFlags, setReviewFlags] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');

  // Server-anchored timer state
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(1800);

  // Modals & submission state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    headline: string;
    message: string;
    note: string;
  } | null>(null);

  // Refs for accurate active time tracking without counting inactive tabs
  const pendingRef = useRef<Record<string, PendingDelta>>({});
  const tabHiddenIncRef = useRef(0);
  const attemptRef = useRef<AttemptRecord | null>(null);
  const currentQIdRef = useRef<string | null>(null);
  const indexRef = useRef(0);
  const isTabVisibleRef = useRef(true);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);
  useEffect(() => {
    indexRef.current = currentIndex;
    currentQIdRef.current = questions[currentIndex]?.id ?? null;
  }, [currentIndex, questions]);

  // Flush pending autosave deltas to server
  const flushSave = useCallback(async () => {
    const att = attemptRef.current;
    if (!att || att.status !== 'in_progress' || autoSubmittedRef.current) return;
    const entries = Object.entries(pendingRef.current);
    const tabInc = tabHiddenIncRef.current;
    if (entries.length === 0 && tabInc === 0) return;

    const snapshot = entries.map(([questionId, delta]) => ({ questionId, ...delta }));
    pendingRef.current = {};
    tabHiddenIncRef.current = 0;

    setSaveState('saving');
    try {
      const res = await apiFetch<{
        attempt: AttemptRecord;
        serverNow: number;
        expired: boolean;
      }>(`/api/member/attempts/${att.id}/save`, {
        method: 'PATCH',
        body: JSON.stringify({
          currentQuestionIndex: indexRef.current,
          tabHiddenIncrement: tabInc,
          updates: snapshot,
        }),
      });
      setServerOffsetMs(res.serverNow - Date.now());
      setAttempt(res.attempt);
      setSaveState('saved');

      if (res.expired && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        setSubmittedConfirmation({
          headline: 'QUIZ SUBMITTED SUCCESSFULLY',
          message: 'Your responses have been recorded. Results will be announced soon.',
          note: 'Your examination timer expired and your responses were automatically submitted. Your performance is currently under evaluation by the team leader.',
        });
      }
    } catch (err) {
      // Restore deltas so no response or time sample is lost on transient network blip
      for (const item of snapshot) {
        const prev = pendingRef.current[item.questionId] ?? { activeTimeDeltaSeconds: 0 };
        pendingRef.current[item.questionId] = {
          selectedOptionId:
            item.selectedOptionId !== undefined ? item.selectedOptionId : prev.selectedOptionId,
          markedForReview:
            item.markedForReview !== undefined ? item.markedForReview : prev.markedForReview,
          activeTimeDeltaSeconds: prev.activeTimeDeltaSeconds + item.activeTimeDeltaSeconds,
          visited: prev.visited || item.visited,
        };
      }
      tabHiddenIncRef.current += tabInc;
      setSaveState('error');
      if (err instanceof ApiRequestError && err.code === 'ALREADY_FINALIZED') {
        autoSubmittedRef.current = true;
        setSubmittedConfirmation({
          headline: 'QUIZ SUBMITTED SUCCESSFULLY',
          message: 'Your responses have been recorded. Results will be announced soon.',
          note: 'Your performance is currently under evaluation by the team leader.',
        });
      }
    }
  }, []);

  const performSubmit = useCallback(
    async (isAuto = false) => {
      const att = attemptRef.current;
      if (!att || autoSubmittedRef.current) return;
      setSubmitting(true);
      try {
        // Flush any remaining time & answers before finalization
        await flushSave();
        const res = await apiFetch<{
          headline: string;
          message: string;
          note: string;
        }>(`/api/member/attempts/${att.id}/submit`, {
          method: 'POST',
        });
        autoSubmittedRef.current = true;
        setConfirmOpen(false);
        setSubmittedConfirmation({
          headline: res.headline,
          message: res.message,
          note: isAuto
            ? 'Time expired — your responses were automatically submitted. Your performance is currently under evaluation by the team leader.'
            : res.note,
        });
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === 'ALREADY_SUBMITTED') {
          autoSubmittedRef.current = true;
          setSubmittedConfirmation({
            headline: 'QUIZ SUBMITTED SUCCESSFULLY',
            message: 'Your responses have been recorded. Results will be announced soon.',
            note: 'Your performance is currently under evaluation by the team leader.',
          });
        } else {
          toast(safeErrorMessage(err), 'error');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [flushSave, toast]
  );

  // Start or resume attempt from authoritative server API
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/');
      return;
    }
    if (user.role !== 'member') {
      router.replace('/admin');
      return;
    }

    let active = true;
    async function init() {
      try {
        const res = await apiFetch<{
          attempt: AttemptRecord;
          questions: PublicQuestion[];
          responses: AttemptResponsesDoc;
          serverNow: number;
        }>('/api/member/attempts/start', {
          method: 'POST',
          body: JSON.stringify({ scheduleId }),
        });
        if (!active) return;

        const offset = res.serverNow - Date.now();
        setServerOffsetMs(offset);
        setAttempt(res.attempt);
        setQuestions(res.questions);
        setCurrentIndex(res.attempt.currentQuestionIndex || 0);
        setRemainingSeconds(Math.max(0, Math.floor((res.attempt.expiresAt - res.serverNow) / 1000)));

        const initSel: Record<string, OptionId | null> = {};
        const initRev: Record<string, boolean> = {};
        for (const q of res.questions) {
          const r = res.responses.answers[q.id];
          initSel[q.id] = r?.selectedOptionId ?? null;
          initRev[q.id] = Boolean(r?.markedForReview);
        }
        setSelections(initSel);
        setReviewFlags(initRev);

        const firstQId = res.questions[res.attempt.currentQuestionIndex || 0]?.id;
        if (firstQId) {
          pendingRef.current[firstQId] = { activeTimeDeltaSeconds: 0, visited: true };
        }
      } catch (err) {
        if (!active) return;
        if (
          err instanceof ApiRequestError &&
          (err.code === 'ALREADY_SUBMITTED' || err.code === 'ATTEMPT_EXPIRED')
        ) {
          setSubmittedConfirmation({
            headline: 'QUIZ SUBMITTED SUCCESSFULLY',
            message: 'Your responses have been recorded. Results will be announced soon.',
            note: 'Your performance is currently under evaluation by the team leader.',
          });
        } else {
          setFatalError(safeErrorMessage(err));
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [authLoading, user, router, scheduleId]);

  // Visibility tracking + 1s active-time accumulator + authoritative server countdown + 8s autosave
  useEffect(() => {
    if (!attempt || submittedConfirmation || attempt.status !== 'in_progress') return;

    function onVisibilityChange() {
      const visible = document.visibilityState === 'visible';
      isTabVisibleRef.current = visible;
      if (!visible) {
        tabHiddenIncRef.current += 1;
        flushSave();
      }
    }
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!autoSubmittedRef.current) {
        flushSave();
        e.preventDefault();
        e.returnValue = '';
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);

    const tickTimer = setInterval(() => {
      if (autoSubmittedRef.current) return;
      const serverNow = Date.now() + serverOffsetMs;
      const rem = Math.max(0, Math.floor((attempt.expiresAt - serverNow) / 1000));
      setRemainingSeconds(rem);

      // Accumulate active time strictly when browser tab is visible & focused
      if (isTabVisibleRef.current && document.visibilityState === 'visible' && currentQIdRef.current) {
        const qId = currentQIdRef.current;
        const prev = pendingRef.current[qId] ?? { activeTimeDeltaSeconds: 0 };
        pendingRef.current[qId] = {
          ...prev,
          activeTimeDeltaSeconds: prev.activeTimeDeltaSeconds + 1,
        };
      }

      if (rem <= 0) {
        performSubmit(true);
      }
    }, 1000);

    const autosaveTimer = setInterval(() => {
      flushSave();
    }, 8000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
      clearInterval(tickTimer);
      clearInterval(autosaveTimer);
    };
  }, [attempt, submittedConfirmation, serverOffsetMs, flushSave, performSubmit]);

  function navigateTo(nextIdx: number) {
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    setCurrentIndex(nextIdx);
    const nextQ = questions[nextIdx];
    if (nextQ) {
      const prev = pendingRef.current[nextQ.id] ?? { activeTimeDeltaSeconds: 0 };
      pendingRef.current[nextQ.id] = { ...prev, visited: true };
    }
    flushSave();
  }

  function handleSelect(qId: string, optionId: OptionId | null) {
    setSelections((prev) => ({ ...prev, [qId]: optionId }));
    const prevPending = pendingRef.current[qId] ?? { activeTimeDeltaSeconds: 0 };
    pendingRef.current[qId] = { ...prevPending, selectedOptionId: optionId };
    // Immediate save on choice change for maximum persistence safety
    setTimeout(() => flushSave(), 150);
  }

  function handleToggleReview(qId: string) {
    const nextVal = !reviewFlags[qId];
    setReviewFlags((prev) => ({ ...prev, [qId]: nextVal }));
    const prevPending = pendingRef.current[qId] ?? { activeTimeDeltaSeconds: 0 };
    pendingRef.current[qId] = { ...prevPending, markedForReview: nextVal };
    setTimeout(() => flushSave(), 150);
  }

  if (authLoading || loading) {
    return <PageLoader label="Preparing secure examination session..." />;
  }

  // Exact required post-submission confirmation screen (ZERO score / answers / rankings!)
  if (submittedConfirmation) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4 py-12">
        <div className="glass-panel max-w-lg w-full rounded-3xl p-8 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/30">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-normal tracking-wide text-white">
            {submittedConfirmation.headline}
          </h1>
          <div className="space-y-2.5 text-sm text-slate-300 leading-relaxed">
            <p>Your responses have been recorded.</p>
            <p className="font-semibold text-blue-300">Results will be announced soon.</p>
            <p className="text-xs text-slate-400">{submittedConfirmation.note}</p>
          </div>
          <div className="pt-3">
            <Link href="/dashboard">
              <Button size="lg" className="w-full">
                Return to Member Dashboard
              </Button>
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (fatalError || !attempt || questions.length === 0) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4 py-12">
        <div className="glass-panel max-w-md w-full rounded-3xl p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-2xl font-normal text-white">Cannot Access Examination</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {fatalError || 'Examination session could not be loaded.'}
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

  const currentQ = questions[currentIndex];
  const answeredCount = questions.filter((q) => selections[q.id] !== null && selections[q.id] !== undefined).length;
  const reviewCount = questions.filter((q) => reviewFlags[q.id]).length;
  const unansweredCount = questions.length - answeredCount;
  const isUrgent = remainingSeconds <= 60;
  const isWarning = remainingSeconds <= 300 && !isUrgent;

  return (
    <div className="min-h-screen flex flex-col bg-[#f5efe4]">
      {/* Sticky Minimal Exam Header — Zero distracting animations */}
      <header className="sticky top-0 z-30 border-b border-[#ebe1d1] bg-[#fffaf2]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-serif text-xl sm:text-2xl font-normal text-white truncate">
              {attempt.quizTitle}
            </h1>
            <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5 tabular-nums">
              <span>
                Question <strong className="text-slate-100">{currentIndex + 1}</strong> of{' '}
                {questions.length}
              </span>
              <span>·</span>
              <span>
                {answeredCount}/{questions.length} answered
              </span>
              <span className="hidden sm:inline-flex items-center gap-1">
                {saveState === 'saving' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-blue-400" />
                    Saving...
                  </>
                ) : saveState === 'error' ? (
                  <>
                    <CloudOff className="h-3 w-3 text-rose-400" />
                    Retrying sync
                  </>
                ) : (
                  <>
                    <Cloud className="h-3 w-3 text-emerald-400" />
                    Auto-saved
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={cn(
                'flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-sm font-bold tabular-nums',
                isUrgent
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                  : isWarning
                    ? 'border-amber-500/50 bg-amber-500/12 text-amber-300'
                    : 'border-blue-500/30 bg-blue-500/10 text-blue-200'
              )}
              aria-live="polite"
            >
              <Clock className="h-4 w-4" />
              {formatClock(remainingSeconds)}
            </div>
            <Button size="sm" variant="primary" onClick={() => setConfirmOpen(true)}>
              <Send className="h-3.5 w-3.5" />
              Submit
            </Button>
          </div>
        </div>
        <ProgressBar
          value={answeredCount}
          max={questions.length}
          tone="blue"
          className="h-1 rounded-none bg-slate-900"
        />
      </header>

      {/* Main Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Question Area */}
        <section className="lg:col-span-8 xl:col-span-9 space-y-5">
          <div className="glass-card rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-xs font-semibold text-blue-300">
                  Question {currentIndex + 1}
                </span>
                <Badge tone="neutral">{currentQ.topic}</Badge>
                <Badge tone="cyan">{currentQ.marks} mark</Badge>
              </div>
              <button
                type="button"
                onClick={() => handleToggleReview(currentQ.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                  reviewFlags[currentQ.id]
                    ? 'border-amber-400/50 bg-amber-500/18 text-amber-300'
                    : 'border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-600'
                )}
              >
                <Flag className="h-3.5 w-3.5" />
                {reviewFlags[currentQ.id] ? 'Marked for Review' : 'Mark for Review'}
              </button>
            </div>

            <p className="text-base sm:text-lg font-medium text-white leading-relaxed whitespace-pre-line">
              {currentQ.prompt}
            </p>

            {currentQ.codeSnippet && (
              <div className="rounded-xl bg-[#f1e9dc] border border-[#d8ccbb] p-4 overflow-x-auto">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500 mb-2">
                  <Code2 className="h-3.5 w-3.5" /> Reference Snippet
                </div>
                <pre className="font-mono text-xs sm:text-sm text-blue-200 leading-relaxed">
                  {currentQ.codeSnippet}
                </pre>
              </div>
            )}

            {/* Options */}
            <div className="space-y-3" role="radiogroup" aria-label={`Question ${currentIndex + 1} options`}>
              {currentQ.options.map((opt, idx) => {
                const selected = selections[currentQ.id] === opt.id;
                const displayLetter = String.fromCharCode(65 + idx);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelect(currentQ.id, opt.id)}
                    className={cn(
                      'w-full text-left rounded-xl border px-4 py-3.5 flex items-start gap-3.5 transition-colors cursor-pointer',
                      selected
                        ? 'border-blue-400/70 bg-blue-500/16 text-white'
                        : 'border-slate-800 bg-slate-900/50 text-slate-200 hover:border-slate-600 hover:bg-slate-800/50'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold border',
                        selected
                          ? 'border-blue-300 bg-blue-500 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      )}
                    >
                      {displayLetter}
                    </span>
                    <span className="text-sm leading-relaxed pt-0.5 flex-1">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {/* Bottom Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/80">
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  disabled={currentIndex === 0}
                  onClick={() => navigateTo(currentIndex - 1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </Button>
                {selections[currentQ.id] && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleSelect(currentQ.id, null)}
                  >
                    Clear Selection
                  </Button>
                )}
              </div>

              {currentIndex < questions.length - 1 ? (
                <Button onClick={() => navigateTo(currentIndex + 1)}>
                  Next Question
                  <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button variant="success" onClick={() => setConfirmOpen(true)}>
                  <Send className="h-4 w-4" />
                  Review &amp; Submit Exam
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* Question Palette */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4 lg:sticky lg:top-24">
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Question Palette
            </h2>

            <div className="grid grid-cols-6 sm:grid-cols-10 lg:grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isAnswered = selections[q.id] !== null && selections[q.id] !== undefined;
                const isMarked = Boolean(reviewFlags[q.id]);
                const isCurrent = idx === currentIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => navigateTo(idx)}
                    className={cn(
                      'h-9 rounded-lg font-mono text-xs font-semibold border cursor-pointer transition-colors relative',
                      isCurrent && 'ring-2 ring-white/80',
                      isMarked && isAnswered
                        ? 'border-amber-400/70 bg-amber-500/25 text-amber-100'
                        : isMarked
                          ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                          : isAnswered
                            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-600'
                    )}
                    aria-label={`Go to question ${idx + 1}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-emerald-500/30 border border-emerald-500/60" />
                Answered ({answeredCount})
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-amber-500/25 border border-amber-400/60" />
                Review ({reviewCount})
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-slate-900 border border-slate-700" />
                Unanswered ({unansweredCount})
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-white/80" />
                Current
              </div>
            </div>

            <Button
              variant="violet"
              className="w-full"
              onClick={() => setConfirmOpen(true)}
            >
              <Send className="h-4 w-4" />
              Submit Quiz
            </Button>
          </div>
        </aside>
      </main>

      {/* Confirm Submit Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm Final Submission"
        subtitle="Once submitted, your answers are permanently locked and cannot be edited."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <div className="text-xl font-bold text-emerald-300 tabular-nums">{answeredCount}</div>
              <div className="text-[10px] text-slate-400">Answered</div>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
              <div className="text-xl font-bold text-amber-300 tabular-nums">{reviewCount}</div>
              <div className="text-[10px] text-slate-400">Marked</div>
            </div>
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3">
              <div className="text-xl font-bold text-rose-300 tabular-nums">{unansweredCount}</div>
              <div className="text-[10px] text-slate-400">Unanswered</div>
            </div>
          </div>
          {unansweredCount > 0 && (
            <p className="text-xs text-amber-300">
              You still have {unansweredCount} unanswered question
              {unansweredCount === 1 ? '' : 's'}. You can go back to answer them before submitting.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              Continue Exam
            </Button>
            <Button variant="primary" loading={submitting} onClick={() => performSubmit(false)}>
              Submit Now
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
