'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Shield,
  Users,
  Eye,
  EyeOff,
  Lock,
  User,
  ArrowRight,
  AlertTriangle,
  HelpCircle,
  CheckCircle2,
  GitBranch,
  Sparkles,
  Timer,
  BarChart3,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { BrandLogo } from '@/components/BrandLogo';
import { Button, Modal, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { cn, safeErrorMessage } from '@/lib/utils';

const REMEMBER_KEY = 'mantrastra_remembered_username';
const REMEMBER_MODE_KEY = 'mantrastra_remembered_mode';

export default function LoginPage() {
  const router = useRouter();
  const { user, mode, missingEnvKeys, loading, login } = useAuth();
  const { toast } = useToast();

  const [loginMode, setLoginMode] = useState<'admin' | 'member'>('member');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberUsername, setRememberUsername] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [recoveryNote, setRecoveryNote] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryDone, setRecoveryDone] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const savedUser = localStorage.getItem(REMEMBER_KEY);
        const savedMode = localStorage.getItem(REMEMBER_MODE_KEY);
        if (savedUser) setUsername(savedUser);
        if (savedMode === 'admin' || savedMode === 'member') setLoginMode(savedMode);
      } catch {
        // ignore storage errors
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!loading && user) {
      router.replace(user.role === 'admin' ? '/admin' : '/dashboard');
    }
  }, [loading, user, router]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await login({ username, password, loginMode });
      try {
        if (rememberUsername) {
          localStorage.setItem(REMEMBER_KEY, username.trim());
          localStorage.setItem(REMEMBER_MODE_KEY, loginMode);
        } else {
          localStorage.removeItem(REMEMBER_KEY);
        }
      } catch {
        // ignore storage errors
      }
      toast(`Welcome back, ${res.user.name}.`, 'success');
      router.replace(res.redirectTo);
    } catch (err) {
      setError(safeErrorMessage(err, 'Unable to sign in. Check your credentials.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecovery(e: React.FormEvent) {
    e.preventDefault();
    setRecoveryLoading(true);
    setRecoveryDone('');
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/recovery-request', {
        method: 'POST',
        body: JSON.stringify({ username: recoveryUsername, note: recoveryNote }),
      });
      setRecoveryDone(res.message);
      setRecoveryNote('');
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setRecoveryLoading(false);
    }
  }

  if (loading || user) {
    return <PageLoader label="Checking secure session..." />;
  }

  return (
    <main className="relative min-h-screen w-full overflow-hidden flex items-center justify-center px-4 py-10">
      {/* Ambient background grid & soft accent orbs */}
      <div className="pointer-events-none fixed inset-0 bg-grid-subtle opacity-60" />
      <div className="pointer-events-none fixed -top-40 -left-32 h-[420px] w-[420px] rounded-full bg-blue-600/18 blur-[120px]" />
      <div className="pointer-events-none fixed -bottom-44 -right-32 h-[460px] w-[460px] rounded-full bg-violet-600/16 blur-[130px]" />

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left Hero Column */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="lg:col-span-6 space-y-7"
        >
          <BrandLogo />

          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/20 bg-blue-500/10 px-3 py-1 text-[11px] font-medium tracking-wider uppercase text-blue-300">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-400 animate-pulse" />
              AI Code Arena · Private Selection Portal
            </div>

            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.06]">
              MANTRASTRA
              <span className="block mt-1.5 text-xl sm:text-2xl font-semibold tracking-[0.14em] bg-gradient-to-r from-blue-400 via-indigo-300 to-violet-400 bg-clip-text text-transparent">
                TEAM ASSESSMENT PORTAL
              </span>
            </h1>

            <p className="text-base sm:text-lg font-medium text-slate-300 tracking-wide">
              Evaluate. Improve. Compete.
            </p>
            <p className="text-sm text-slate-400 max-w-md leading-relaxed">
              Structured, server-timed assessments in Git &amp; GitHub and Prompt Engineering to
              measure mastery and guide data-backed team selection.
            </p>
          </div>

          {/* Feature Highlights */}
          <div className="grid grid-cols-2 gap-3 max-w-md">
            {[
              { icon: GitBranch, label: '3 Git & GitHub Exams', sub: '90 curated questions' },
              { icon: Sparkles, label: '3 Prompt Eng. Exams', sub: '90 curated questions' },
              { icon: Timer, label: 'Server-Timed 30m', sub: 'Per-question tracking' },
              { icon: BarChart3, label: 'Weighted Selection', sub: '50 / 50 fair ranking' },
            ].map((item) => (
              <div
                key={item.label}
                className="glass-card rounded-xl p-3.5 flex items-start gap-3"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/12 text-blue-400 ring-1 ring-blue-400/20">
                  <item.icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 leading-snug">{item.label}</div>
                  <div className="text-[11px] text-slate-400">{item.sub}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <Lock className="h-3.5 w-3.5 text-slate-500" />
            Private workspace · Admin-provisioned accounts only · Role-enforced access
          </div>
        </motion.section>

        {/* Right Login Card */}
        <motion.section
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.08, ease: 'easeOut' }}
          className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto lg:mr-0"
        >
          <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
            {mode === 'local-test' && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-200 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  <strong>LOCAL TEST MODE</strong> (non-production QA backend). Production builds
                  strictly enforce Firebase Auth &amp; Firestore.
                </span>
              </div>
            )}

            {mode === 'unconfigured' && (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2 text-xs text-amber-100">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Firebase Configuration Required
                </div>
                <p className="text-amber-200/85 leading-relaxed">
                  Add the following environment variables in <code className="font-mono text-amber-100">.env.local</code> or
                  Vercel Project Settings, then run <code className="font-mono text-amber-100">npm run provision</code>:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 font-mono text-[10px] text-amber-200/90 max-h-28 overflow-y-auto">
                  {missingEnvKeys.map((k) => (
                    <li key={k}>{k}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Header */}
            <div>
              <h2 className="text-xl font-bold text-white">Sign in to Portal</h2>
              <p className="mt-1 text-xs text-slate-400">
                Select your role mode and authenticate with your assigned username.
              </p>
            </div>

            {/* Dual Role Switcher */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-950/70 p-1.5 border border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setLoginMode('member');
                  setError('');
                }}
                className={cn(
                  'relative flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all cursor-pointer',
                  loginMode === 'member'
                    ? 'bg-gradient-to-r from-blue-600/90 to-indigo-600/90 text-white shadow-md shadow-blue-950/60 ring-1 ring-blue-400/30'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                <Users className="h-3.5 w-3.5" />
                Member Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMode('admin');
                  setError('');
                }}
                className={cn(
                  'relative flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all cursor-pointer',
                  loginMode === 'admin'
                    ? 'bg-gradient-to-r from-violet-600/90 to-blue-600/90 text-white shadow-md shadow-violet-950/60 ring-1 ring-violet-400/30'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                <Shield className="h-3.5 w-3.5" />
                Admin Login
              </button>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-[11px] text-slate-400">
              {loginMode === 'admin' ? (
                <span>
                  Restricted to the authenticated team leader account (<span className="text-slate-200 font-medium">Anmol Che</span>).
                </span>
              ) : (
                <span>
                  Access your scheduled 30-minute quizzes, notifications, and released performance reports.
                </span>
              )}
            </div>

            {/* Form */}
            <form onSubmit={handleLogin} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="login-username"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <input
                    id="login-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    autoComplete="username"
                    placeholder={loginMode === 'admin' ? 'anmol che' : 'e.g. amit che'}
                    className="input-surface w-full rounded-xl py-3 pl-10 pr-4 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="input-surface w-full rounded-xl py-3 pl-10 pr-11 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="flex items-center gap-2 text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberUsername}
                    onChange={(e) => setRememberUsername(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-blue-500"
                  />
                  Remember username
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setRecoveryUsername(username);
                    setRecoveryDone('');
                    setRecoveryOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Forgot password?
                </button>
              </div>

              <Button
                type="submit"
                variant={loginMode === 'admin' ? 'violet' : 'primary'}
                size="lg"
                loading={submitting}
                disabled={mode === 'unconfigured'}
                className="w-full mt-2"
              >
                {loginMode === 'admin' ? 'Access Admin Command Center' : 'Enter Assessment Workspace'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </motion.section>
      </div>

      {/* Admin-Assisted Password Recovery Modal */}
      <Modal
        open={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        title="Admin-Assisted Password Recovery"
        subtitle="Because this is a private team portal, password resets are authorized by the team leader."
        maxWidth="max-w-md"
      >
        {recoveryDone ? (
          <div className="space-y-4 text-center py-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <p className="text-sm text-slate-200 leading-relaxed">{recoveryDone}</p>
            <Button onClick={() => setRecoveryOpen(false)} className="w-full">
              Return to Login
            </Button>
          </div>
        ) : (
          <form onSubmit={handleRecovery} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Your Username
              </label>
              <input
                type="text"
                required
                value={recoveryUsername}
                onChange={(e) => setRecoveryUsername(e.target.value)}
                placeholder="e.g. amit che"
                className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Optional Note for Team Leader
              </label>
              <textarea
                rows={3}
                value={recoveryNote}
                onChange={(e) => setRecoveryNote(e.target.value)}
                placeholder="Briefly describe the access issue..."
                className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setRecoveryOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={recoveryLoading}>
                Submit Recovery Request
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </main>
  );
}
