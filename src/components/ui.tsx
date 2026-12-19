'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/* ========== Buttons ========== */
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'violet';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  children,
  disabled,
  ...props
}: ButtonProps) {
  const variants = {
    primary:
      'bg-gradient-to-r from-blue-600 to-blue-500 text-white hover:from-blue-500 hover:to-blue-400 shadow-lg shadow-blue-950/50 ring-1 ring-blue-400/25',
    violet:
      'bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white hover:brightness-110 shadow-lg shadow-indigo-950/50 ring-1 ring-violet-400/25',
    secondary:
      'bg-slate-800/75 text-slate-100 hover:bg-slate-700/80 border border-slate-700/70',
    ghost: 'bg-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white',
    danger:
      'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/30',
    success:
      'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30',
  };
  const sizes = {
    sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
    md: 'h-10 px-4 text-sm rounded-xl gap-2',
    lg: 'h-12 px-5 text-sm rounded-xl gap-2',
    icon: 'h-9 w-9 rounded-lg justify-center',
  };

  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center font-medium whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

/* ========== Badges ========== */
export type BadgeTone = 'neutral' | 'blue' | 'violet' | 'emerald' | 'amber' | 'rose' | 'cyan';

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  const tones: Record<BadgeTone, string> = {
    neutral: 'bg-slate-800/80 text-slate-300 border-slate-700/70',
    blue: 'bg-blue-500/15 text-blue-300 border-blue-500/25',
    violet: 'bg-violet-500/15 text-violet-300 border-violet-500/25',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    cyan: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap',
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/* ========== Status Helpers ========== */
export function statusBadgeTone(status: string): BadgeTone {
  switch (status) {
    case 'live':
    case 'in_progress':
    case 'approved':
    case 'active':
    case 'released':
    case 'resolved':
      return 'emerald';
    case 'scheduled':
    case 'submitted':
    case 'evaluated':
    case 'git':
      return 'blue';
    case 'rescheduled':
    case 'prompt':
      return 'violet';
    case 'pending':
    case 'expired_submitted':
    case 'upcoming':
    case 'not_started':
      return 'amber';
    case 'absent':
    case 'cancelled':
    case 'inactive':
    case 'missed':
      return 'rose';
    default:
      return 'neutral';
  }
}

export function humanizeStatus(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ========== Card / Panel ========== */
export function GlassCard({
  className,
  hover = false,
  children,
}: {
  className?: string;
  hover?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('glass-card rounded-2xl', hover && 'glass-card-hover', className)}>
      {children}
    </div>
  );
}

/* ========== Modal ========== */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'glass-panel relative w-full rounded-2xl max-h-[90vh] flex flex-col overflow-hidden',
          maxWidth
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
          <div>
            <h3 className="text-lg font-semibold text-white">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

/* ========== Empty State & Loading ========== */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="glass-card rounded-2xl px-6 py-12 text-center flex flex-col items-center justify-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-400 ring-1 ring-blue-500/20">
        <Icon className="h-6 w-6" />
      </div>
      <h4 className="text-sm font-semibold text-white">{title}</h4>
      <p className="mt-1 max-w-md text-xs text-slate-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageLoader({ label = 'Loading workspace...' }: { label?: string }) {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-400">
      <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
      <p className="text-xs font-medium tracking-wide">{label}</p>
    </div>
  );
}

/* ========== Progress Bar ========== */
export function ProgressBar({
  value,
  max = 100,
  tone = 'blue',
  className,
}: {
  value: number;
  max?: number;
  tone?: 'blue' | 'violet' | 'emerald' | 'amber' | 'rose';
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const fills = {
    blue: 'from-blue-500 to-cyan-400',
    violet: 'from-blue-500 to-violet-500',
    emerald: 'from-emerald-500 to-teal-400',
    amber: 'from-amber-500 to-yellow-400',
    rose: 'from-rose-500 to-orange-400',
  };
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-slate-800/90', className)}>
      <div
        className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-300', fills[tone])}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/* ========== Toasts ========== */
interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

const ToastContext = createContext<{
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
}>({ toast: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'pointer-events-auto glass-panel flex items-start gap-2.5 rounded-xl px-4 py-3 text-xs font-medium shadow-2xl',
              item.type === 'success' && 'border-emerald-500/35 text-emerald-200',
              item.type === 'error' && 'border-rose-500/35 text-rose-200',
              item.type === 'info' && 'border-blue-500/35 text-blue-100'
            )}
          >
            {item.type === 'success' && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />}
            {item.type === 'error' && <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />}
            {item.type === 'info' && <Info className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />}
            <span className="flex-1 leading-relaxed">{item.message}</span>
            <button
              onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
