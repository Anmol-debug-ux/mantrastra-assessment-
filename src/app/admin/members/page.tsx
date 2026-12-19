'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  UserPlus,
  Shield,
  Users,
  KeyRound,
  Power,
  Copy,
  CheckCircle2,
  HelpCircle,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  GlassCard,
  Modal,
  PageLoader,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTime, safeErrorMessage } from '@/lib/utils';
import type { PasswordRecoveryRequest, UserProfile } from '@/types/portal';

export default function AdminMembersPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [maxActive, setMaxActive] = useState(4);
  const [availableSlots, setAvailableSlots] = useState(0);
  const [recoveryRequests, setRecoveryRequests] = useState<PasswordRecoveryRequest[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', username: '', password: '', contactEmail: '' });
  const [submitting, setSubmitting] = useState(false);

  // One-time credential display modal
  const [issuedCreds, setIssuedCreds] = useState<{
    title: string;
    username: string;
    password: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        users: UserProfile[];
        activeCount: number;
        maxActiveAccounts: number;
        availableSlots: number;
        recoveryRequests: PasswordRecoveryRequest[];
      }>('/api/admin/members');
      setUsers(data.users);
      setActiveCount(data.activeCount);
      setMaxActive(data.maxActiveAccounts);
      setAvailableSlots(data.availableSlots);
      setRecoveryRequests(data.recoveryRequests);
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

  async function handleCreateMember(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: UserProfile; initialPassword: string }>(
        '/api/admin/members',
        {
          method: 'POST',
          body: JSON.stringify({
            name: form.name,
            username: form.username,
            password: form.password.trim() || undefined,
            contactEmail: form.contactEmail.trim() || undefined,
          }),
        }
      );
      setCreateOpen(false);
      setForm({ name: '', username: '', password: '', contactEmail: '' });
      setIssuedCreds({
        title: `Account Created: ${res.user.name}`,
        username: res.user.username,
        password: res.initialPassword,
      });
      toast(`Created member account for ${res.user.name}.`, 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleStatus(u: UserProfile) {
    try {
      await apiFetch(`/api/admin/members/${u.uid}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active }),
      });
      toast(`${u.name} ${u.active ? 'deactivated' : 'activated'}.`, 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  async function resetPassword(u: UserProfile) {
    if (!confirm(`Generate a new temporary password for ${u.name}?`)) return;
    try {
      const res = await apiFetch<{ temporaryPassword: string }>(
        `/api/admin/members/${u.uid}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({ mustChangePassword: true }),
        }
      );
      setIssuedCreds({
        title: `Temporary Password Reset: ${u.name}`,
        username: u.username,
        password: res.temporaryPassword,
      });
      toast(`Password reset for ${u.name}.`, 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  async function resolveRecovery(id: string, status: 'resolved' | 'dismissed') {
    try {
      await apiFetch(`/api/admin/recovery/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast(`Request marked ${status}.`, 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast('Copied to clipboard.', 'success'),
      () => toast('Copy failed — select manually.', 'error')
    );
  }

  return (
    <AdminShell
      title="Team Members & Account Slots"
      subtitle="Manage private team accounts, slot capacity, activation state, and password resets."
      actions={
        <Button size="sm" onClick={() => setCreateOpen(true)} disabled={availableSlots <= 0}>
          <UserPlus className="h-3.5 w-3.5" />
          Add Team Member ({availableSlots} slot{availableSlots === 1 ? '' : 's'} left)
        </Button>
      }
    >
      {loading ? (
        <PageLoader label="Loading team roster..." />
      ) : (
        <div className="space-y-6">
          {/* Slot Usage Card */}
          <GlassCard className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-400">Active Account Slot Usage</div>
              <div className="text-2xl font-bold text-white tabular-nums">
                {activeCount} / {maxActive} <span className="text-sm font-normal text-slate-400">active accounts</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Includes the Team Leader (Anmol Che) plus up to {Math.max(0, maxActive - 1)} team
                member slots. Registration is strictly private and admin-controlled.
              </p>
            </div>
            <div className="flex gap-2">
              {Array.from({ length: maxActive }).map((_, i) => {
                const filled = i < activeCount;
                return (
                  <div
                    key={i}
                    className={`h-11 w-11 rounded-xl border flex items-center justify-center text-xs font-bold ${
                      filled
                        ? 'border-blue-400/40 bg-blue-500/20 text-blue-200'
                        : 'border-dashed border-slate-700 bg-slate-900/50 text-slate-500'
                    }`}
                  >
                    #{i + 1}
                  </div>
                );
              })}
            </div>
          </GlassCard>

          {/* Roster Table */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {users.map((u) => (
              <GlassCard key={u.uid} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${
                        u.role === 'admin'
                          ? 'bg-violet-500/18 text-violet-300 ring-violet-400/30'
                          : 'bg-blue-500/15 text-blue-300 ring-blue-400/25'
                      }`}
                    >
                      {u.role === 'admin' ? (
                        <Shield className="h-5 w-5" />
                      ) : (
                        <Users className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-white truncate">{u.name}</h3>
                        <span className="text-[10px] font-mono text-slate-500">
                          Slot {u.slotNumber}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 truncate">@{u.username}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge tone={u.role === 'admin' ? 'violet' : 'blue'}>{u.role}</Badge>
                    <Badge tone={u.active ? 'emerald' : 'rose'}>
                      {u.active ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400 rounded-xl bg-slate-950/50 border border-white/[0.05] p-3">
                  <div>
                    <span className="block text-slate-500">Last Login</span>
                    <span className="text-slate-200">{formatDateTime(u.lastLoginAt)}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Password Status</span>
                    <span className={u.mustChangePassword ? 'text-amber-300' : 'text-emerald-300'}>
                      {u.mustChangePassword ? 'Reset required on login' : 'Up to date'}
                    </span>
                  </div>
                </div>

                {u.role !== 'admin' && (
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => resetPassword(u)}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset Password
                    </Button>
                    <Button
                      size="sm"
                      variant={u.active ? 'danger' : 'success'}
                      onClick={() => toggleStatus(u)}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {u.active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                )}
              </GlassCard>
            ))}

            {availableSlots > 0 && (
              <button
                onClick={() => setCreateOpen(true)}
                className="rounded-2xl border border-dashed border-blue-400/35 bg-blue-500/[0.04] hover:bg-blue-500/[0.09] p-6 flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer min-h-[180px]"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
                  <UserPlus className="h-5 w-5" />
                </div>
                <div className="text-sm font-semibold text-white">Fill Available Team Slot</div>
                <div className="text-xs text-slate-400 max-w-xs">
                  Provision the fourth team member with secure Firebase credentials and a one-time
                  temporary password.
                </div>
              </button>
            )}
          </div>

          {/* Recovery Requests */}
          <GlassCard className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-amber-400" />
              Password Recovery Requests ({recoveryRequests.length})
            </h3>
            {recoveryRequests.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No recovery requests received.</p>
            ) : (
              <div className="space-y-2">
                {recoveryRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-semibold text-white">@{req.usernameInput}</span>
                      {req.matchedName && (
                        <span className="ml-2 text-blue-300">({req.matchedName})</span>
                      )}
                      <span className="ml-2 text-[10px] text-slate-500">
                        {formatDateTime(req.createdAt)}
                      </span>
                      {req.note && <p className="text-[11px] text-slate-400 mt-0.5">{req.note}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        tone={
                          req.status === 'resolved'
                            ? 'emerald'
                            : req.status === 'dismissed'
                              ? 'neutral'
                              : 'amber'
                        }
                      >
                        {req.status}
                      </Badge>
                      {req.status === 'pending' && (
                        <>
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => resolveRecovery(req.id, 'resolved')}
                          >
                            Resolve
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => resolveRecovery(req.id, 'dismissed')}
                          >
                            Dismiss
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* Create Member Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provision Team Member Account"
        subtitle="Creates a private Firebase Authentication account with member-only permissions."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateMember} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs text-slate-300">Full Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Rohan Che"
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">Login Username</label>
            <input
              required
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="e.g. rohan che"
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Initial Password (optional — leave blank to auto-generate securely)
            </label>
            <input
              type="text"
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Auto-generated strong password"
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Contact Email (optional)
            </label>
            <input
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              placeholder="member@example.com"
              className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create Member Account
            </Button>
          </div>
        </form>
      </Modal>

      {/* One-time Issued Credentials Modal */}
      <Modal
        open={Boolean(issuedCreds)}
        onClose={() => setIssuedCreds(null)}
        title={issuedCreds?.title || 'Credentials Ready'}
        subtitle="Share these credentials securely. The password is NOT stored in readable form and will not be shown again."
        maxWidth="max-w-md"
      >
        {issuedCreds && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                One-Time Secure Handover
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2">
                <div>
                  <div className="text-[10px] text-slate-500">Username</div>
                  <div className="font-mono text-sm text-white">{issuedCreds.username}</div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => copyText(issuedCreds.username)}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2">
                <div>
                  <div className="text-[10px] text-slate-500">Temporary Password</div>
                  <div className="font-mono text-sm text-amber-200">{issuedCreds.password}</div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => copyText(issuedCreds.password)}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              The member will be prompted to update their password after signing in.
            </p>
            <Button className="w-full" onClick={() => setIssuedCreds(null)}>
              I have saved these credentials
            </Button>
          </div>
        )}
      </Modal>
    </AdminShell>
  );
}
