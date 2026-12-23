'use client';

import React from 'react';
import { Play, type LucideIcon } from 'lucide-react';

export function ProgressHero({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.min(done / total, 1) : 0;
  const c = 2 * Math.PI * 42;
  return (
    <section className="flex items-center gap-5 rounded-3xl bg-[#1f1914] p-5 text-[#fff7ea] shadow-xl shadow-[#4a3418]/25">
      <div className="relative h-28 w-28 shrink-0">
        <svg viewBox="0 0 100 100" className="-rotate-90" aria-hidden="true">
          <circle cx="50" cy="50" r="42" fill="none" stroke="#3a3027" strokeWidth="7" />
          <circle cx="50" cy="50" r="42" fill="none" stroke="#e9a24c" strokeWidth="7"
            strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          <span className="font-mono text-lg">{done}/{total}</span>
          <span className="text-[10px] text-[#b9aa98]">submitted</span>
        </div>
      </div>
      <div>
        <p className="text-xs text-[#b9aa98]">Your progress</p>
        <p className="font-serif text-3xl leading-tight">
          {total === 0 ? 'No tests yet' : done >= total ? 'All done' : `${total - done} to go`}
        </p>
      </div>
    </section>
  );
}

export function UpNextRow({ time, title, sub, tag, active, onClick }: {
  time: string; title: string; sub: string; tag: string; active?: boolean; onClick?: () => void;
}) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className="glass-card flex w-full items-center gap-3 px-4 py-3 text-left enabled:cursor-pointer">
      <span className="w-14 shrink-0 font-mono text-xs">{time}</span>
      <span className={`h-8 w-0.5 rounded ${active ? 'bg-[#e9a24c]' : 'bg-[#cfc3b2]'}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block truncate text-[11px] text-slate-400">{sub}</span>
      </span>
      <span className={`rounded-full px-3 py-1 font-mono text-[11px] ${active ? 'bg-[#1f1914] text-[#fff7ea]' : 'bg-[#f1e9dc]'}`}>
        {tag}
      </span>
    </button>
  );
}

export function StartPill({ label, detail, onClick }: { label: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-3 rounded-full bg-[#1f1914] py-2 pl-5 pr-2 text-[#fff7ea]">
      <span className="text-sm font-semibold">{label}</span>
      <span className="ml-auto truncate font-mono text-[11px] text-[#b9aa98]">{detail}</span>
      <span className="grid h-10 w-10 shrink-0 place-content-center rounded-full bg-[#e9a24c] text-[#1f1914]">
        <Play className="h-4 w-4" />
      </span>
    </button>
  );
}

export function BottomNav({ items }: {
  items: { label: string; icon: LucideIcon; active?: boolean; onClick: () => void }[];
}) {
  return (
    <nav className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md justify-around rounded-full border border-[#ebe1d1] bg-[#fffaf2] p-1.5 shadow-lg lg:hidden">
      {items.map(({ label, icon: Icon, active, onClick }) => (
        <button key={label} type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
          className={`flex min-w-16 cursor-pointer flex-col items-center rounded-full px-3 py-1.5 text-[10px] ${active ? 'bg-[#1f1914] text-[#fff7ea]' : 'text-slate-400'}`}>
          <Icon className="h-4 w-4" />
          {label}
        </button>
      ))}
    </nav>
  );
}
