'use client';

import React, { useState } from 'react';
import { signInWithCustomToken } from 'firebase/auth';
import { KeyRound, Eye, EyeOff } from 'lucide-react';
import { apiFetch } from '@/lib/apiClient';
import { getFirebaseAuth } from '@/lib/firebase/client';
import { safeErrorMessage } from '@/lib/utils';
import { useAuth } from './AuthProvider';
import { Button, Modal, useToast } from './ui';

export function ChangePasswordModal({
  open,
  onClose,
  forceNotice = false,
}: {
  open: boolean;
  onClose: () => void;
  forceNotice?: boolean;
}) {
  const { toast } = useToast();
  const { refreshUser } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; mode: string; customToken?: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        }
      );
      if (res.mode === 'firebase' && res.customToken) {
        const fbAuth = getFirebaseAuth();
        if (fbAuth) {
          await signInWithCustomToken(fbAuth, res.customToken);
        }
      }
      await refreshUser();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast('Password updated successfully.', 'success');
      onClose();
    } catch (err) {
      setError(safeErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Change Account Password"
      subtitle={
        forceNotice
          ? 'Your administrator requested a password update on first sign-in.'
          : 'Choose a strong password with at least 8 characters including letters and numbers.'
      }
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            Current Password
          </label>
          <div className="relative">
            <input
              type={show ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              autoComplete="current-password"
              className="input-surface w-full rounded-xl px-3.5 py-2.5 pr-10 text-sm"
              placeholder="Enter current password"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Toggle password visibility"
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            New Password
          </label>
          <input
            type={show ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            placeholder="Minimum 8 chars (letter + number)"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            Confirm New Password
          </label>
          <input
            type={show ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className="input-surface w-full rounded-xl px-3.5 py-2.5 text-sm"
            placeholder="Re-enter new password"
          />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            <KeyRound className="h-4 w-4" />
            Update Password
          </Button>
        </div>
      </form>
    </Modal>
  );
}
