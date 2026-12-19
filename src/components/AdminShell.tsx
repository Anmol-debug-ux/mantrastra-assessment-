'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  BookOpen,
  CalendarClock,
  Activity,
  Users,
  ClipboardCheck,
  Trophy,
  BarChart3,
  Database,
  Settings,
  LogOut,
  KeyRound,
  Menu,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { BrandLogo } from './BrandLogo';
import { ChangePasswordModal } from './ChangePasswordModal';
import { Badge, PageLoader } from './ui';
import { cn } from '@/lib/utils';

const ADMIN_NAV = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/quizzes', label: 'Quiz Library', icon: BookOpen },
  { href: '/admin/schedule', label: 'Schedule Quizzes', icon: CalendarClock },
  { href: '/admin/monitoring', label: 'Live Monitoring', icon: Activity },
  { href: '/admin/members', label: 'Team Members', icon: Users },
  { href: '/admin/results', label: 'Results & Evaluation', icon: ClipboardCheck },
  { href: '/admin/rankings', label: 'Rankings', icon: Trophy },
  { href: '/admin/analytics', label: 'Performance Analytics', icon: BarChart3 },
  { href: '/admin/questions', label: 'Question Bank', icon: Database },
  { href: '/admin/settings', label: 'Settings', icon: Settings },
];

export function AdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, mode, loading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.replace('/');
      } else if (user.role !== 'admin') {
        router.replace('/dashboard');
      }
    }
  }, [loading, user, router]);

  if (loading || !user || user.role !== 'admin') {
    return <PageLoader label="Verifying administrator privileges..." />;
  }

  async function handleLogout() {
    await logout();
    router.replace('/');
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="px-5 py-5 border-b border-white/[0.06]">
        <BrandLogo />
        <div className="mt-3 flex items-center gap-2">
          <Badge tone="violet">Team Leader · Admin</Badge>
          {mode === 'local-test' && (
            <Badge tone="amber">
              <AlertTriangle className="h-3 w-3" /> QA Mode
            </Badge>
          )}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {ADMIN_NAV.map((item) => {
          const active =
            item.href === '/admin'
              ? pathname === '/admin'
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                'group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-medium transition-all',
                active
                  ? 'bg-gradient-to-r from-blue-600/25 to-violet-600/20 text-white border border-blue-400/25 shadow-sm'
                  : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100 border border-transparent'
              )}
            >
              <item.icon
                className={cn(
                  'h-4 w-4 shrink-0 transition-colors',
                  active ? 'text-blue-400' : 'text-slate-500 group-hover:text-slate-300'
                )}
              />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/[0.06] p-3.5 space-y-2">
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5">
          <div className="text-xs font-semibold text-white truncate">{user.name}</div>
          <div className="text-[11px] text-slate-400 truncate">@{user.username}</div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => setPwOpen(true)}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] py-2 text-[11px] font-medium text-slate-300 hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Password
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 py-2 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-transparent">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/[0.07] bg-[#060c1b]/90 backdrop-blur-xl z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#060c1b] border-r border-white/[0.1] h-full">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-[#060c1b]/80 backdrop-blur-xl">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-7 py-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden rounded-xl border border-white/[0.08] bg-white/[0.04] p-2 text-slate-300 hover:text-white cursor-pointer shrink-0"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-white leading-tight">{title}</h1>
                {subtitle && (
                  <p className="text-xs text-slate-400 mt-0.5 leading-snug">{subtitle}</p>
                )}
              </div>
            </div>
            {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-7 py-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
    </div>
  );
}
