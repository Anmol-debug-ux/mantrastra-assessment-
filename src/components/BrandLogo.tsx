'use client';

import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

export function BrandLogo({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-3 select-none', className)}>
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-blue-600 to-violet-600 shadow-lg shadow-blue-950/60 ring-1 ring-white/20">
        <ShieldCheck className="h-5 w-5 text-white" strokeWidth={2.1} />
        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#050914]" />
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className="text-sm font-extrabold tracking-[0.18em] text-white">
            MANTRASTRA
          </div>
          <div className="text-[10px] font-medium uppercase tracking-[0.16em] text-blue-300/80">
            Team Assessment Portal
          </div>
        </div>
      )}
    </div>
  );
}
