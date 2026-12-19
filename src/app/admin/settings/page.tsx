'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Save, ShieldCheck, History } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { Badge, Button, GlassCard, PageLoader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTime, safeErrorMessage } from '@/lib/utils';
import type { AuditLogRecord, PortalSettings } from '@/types/portal';

export default function AdminSettingsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [portalName, setPortalName] = useState('');
  const [maxActiveAccounts, setMaxActiveAccounts] = useState(4);
  const [gitWeight, setGitWeight] = useState(50);
  const [promptWeight, setPromptWeight] = useState(50);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ settings: PortalSettings; auditLogs: AuditLogRecord[] }>(
        '/api/admin/settings'
      );
      setPortalName(data.settings.portalName);
      setMaxActiveAccounts(data.settings.maxActiveAccounts);
      setGitWeight(data.settings.gitWeight);
      setPromptWeight(data.settings.promptWeight);
      setAuditLogs(data.auditLogs);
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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (Math.abs(gitWeight + promptWeight - 100) > 0.01) {
      toast('Git and Prompt Engineering weights must total exactly 100%.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ portalName, maxActiveAccounts, gitWeight, promptWeight }),
      });
      toast('Portal settings saved.', 'success');
      await load();
    } catch (err) {
      toast(safeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminShell
      title="Portal Settings & Audit Log"
      subtitle="Configure evaluation weighting, team account slot limits, and inspect security events."
    >
      {loading ? (
        <PageLoader label="Loading configuration..." />
      ) : (
        <div className="space-y-6">
          <GlassCard className="p-6 max-w-3xl">
            <form onSubmit={handleSave} className="space-y-5">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-blue-400" />
                Evaluation &amp; Access Rules
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-slate-300">Portal Title</label>
                <input
                  value={portalName}
                  onChange={(e) => setPortalName(e.target.value)}
                  required
                  className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">
                    Git &amp; GitHub Weight (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={gitWeight}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setGitWeight(val);
                      setPromptWeight(Math.max(0, 100 - val));
                    }}
                    className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">
                    Prompt Eng. Weight (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={promptWeight}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPromptWeight(val);
                      setGitWeight(Math.max(0, 100 - val));
                    }}
                    className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">
                    Max Active Accounts
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={maxActiveAccounts}
                    onChange={(e) => setMaxActiveAccounts(Number(e.target.value))}
                    className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="text-[11px] text-slate-400">
                Combined subject weight:{' '}
                <strong
                  className={
                    Math.abs(gitWeight + promptWeight - 100) < 0.01
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                  }
                >
                  {gitWeight + promptWeight}%
                </strong>{' '}
                (default 50% / 50%). Default active team limit is 4 accounts (Anmol Admin + 3 members).
              </div>

              <div className="flex justify-end">
                <Button type="submit" loading={saving}>
                  <Save className="h-3.5 w-3.5" />
                  Save Settings
                </Button>
              </div>
            </form>
          </GlassCard>

          <GlassCard className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <History className="h-4 w-4 text-violet-400" />
              Immutable Security Audit Log ({auditLogs.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-white/[0.07]">
                  <tr>
                    <th className="py-2.5 pr-4">Timestamp</th>
                    <th className="py-2.5 pr-4">Actor</th>
                    <th className="py-2.5 pr-4">Action</th>
                    <th className="py-2.5">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-slate-300">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-slate-400">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span className="font-medium text-white">{log.actorName}</span>{' '}
                        <Badge tone={log.actorRole === 'admin' ? 'violet' : 'blue'}>
                          {log.actorRole}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[11px] text-blue-300 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}
    </AdminShell>
  );
}
