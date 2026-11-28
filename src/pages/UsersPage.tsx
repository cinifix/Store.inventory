import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { formatManilaTimestamp } from '../../shared/manilaTime';
import type { AuthUser } from '../../shared/types';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeleton';
import { StatusIndicator } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

export function UsersPage() {
  const { user: currentUser, subscribeSync } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);

  // Add / Edit Admin modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // View user info modal
  const [viewingUser, setViewingUser] = useState<AuthUser | null>(null);

  // Reset Password modal
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  // Activate / Deactivate / Archive confirmation
  const [statusTarget, setStatusTarget] = useState<AuthUser | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AuthUser | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      const res = await apiRequest<{ users: AuthUser[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      showToast(
        'Failed to load users',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadUsers();
    return subscribeSync((topics) => {
      if (topics.includes('users')) void loadUsers();
    });
  }, [loadUsers, subscribeSync]);

  const openAddAdmin = () => {
    setEditingUser(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditUser = (u: AuthUser) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setUsername(u.username);
    setEmail(u.email);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (fullName.trim().length < 2) {
      setFormError('Full name must be at least 2 characters.');
      return;
    }
    if (username.trim().length < 3) {
      setFormError('Username must be at least 3 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please provide a valid email address.');
      return;
    }

    if (!editingUser) {
      if (password.length < 8) {
        setFormError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setFormError('Passwords do not match.');
        return;
      }
    }

    setSaving(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: fullName.trim(),
            username: username.trim(),
            email: email.trim(),
          }),
        });
        showToast('Account updated', 'success', `${fullName.trim()} saved.`);
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            username: username.trim(),
            email: email.trim(),
            password,
            role: 'ADMIN',
          }),
        });
        showToast(
          'Admin account created',
          'success',
          `${username.trim()} can now sign in.`
        );
      }
      setFormOpen(false);
      await loadUsers();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save account.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!statusTarget) return;
    const nextActive = !statusTarget.isActive;
    try {
      await apiRequest(`/api/users/${statusTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      showToast(
        nextActive ? 'Admin activated' : 'Admin deactivated',
        'info',
        `${statusTarget.username} is now ${nextActive ? 'Active' : 'Inactive'}.`
      );
      await loadUsers();
    } catch (err) {
      showToast(
        'Action failed',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);

    if (newPassword.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setResetError('Passwords do not match.');
      return;
    }

    setResetting(true);
    try {
      await apiRequest(`/api/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      showToast(
        'Password reset complete',
        'success',
        `Active sessions for ${resetTarget.username} were revoked.`
      );
      setResetTarget(null);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    } finally {
      setResetting(false);
    }
  };

  const handleArchiveUser = async (reason?: string) => {
    if (!archiveTarget) return;
    try {
      await apiRequest(`/api/users/${archiveTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
      });
      showToast(
        'Admin account archived',
        'info',
        `${archiveTarget.username} was deactivated and moved to Archive.`
      );
      await loadUsers();
    } catch (err) {
      showToast(
        'Unable to archive user',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#8E8E8E]">
          <ShieldCheck className="w-4 h-4 text-[#3A1F2B] shrink-0" />
          <span>
            Superadmin Restricted · Only Admin accounts can be provisioned here
          </span>
        </div>

        <button
          type="button"
          onClick={openAddAdmin}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add Admin</span>
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E8E8E8] bg-[#F8F9FC] text-[11px] font-semibold text-[#8E8E8E] uppercase tracking-wider">
                  <th className="py-3 px-5">Username</th>
                  <th className="py-3 px-4">Full Name</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Assigned Role</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4">Date Created</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-sm">
                {users.map((u) => {
                  const isSelfOrSuperadmin =
                    u.id === currentUser?.id || u.role === 'SUPERADMIN';
                  const createdTs = formatManilaTimestamp(u.createdAt);
                  const loginTs = u.lastLoginAt
                    ? formatManilaTimestamp(u.lastLoginAt)
                    : null;

                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-[#F8F9FC]/70 transition-colors"
                    >
                      <td className="py-3.5 px-5 font-mono text-xs font-medium text-[#171717]">
                        @{u.username}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#171717]">
                        {u.fullName}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#8E8E8E]">
                        {u.email}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator
                          tone={u.role === 'SUPERADMIN' ? 'info' : 'neutral'}
                          label={u.role === 'SUPERADMIN' ? 'Superadmin' : 'Admin'}
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator
                          tone={u.isActive ? 'success' : 'danger'}
                          label={u.isActive ? 'Active' : 'Inactive'}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#8E8E8E]">
                        {createdTs.date}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#8E8E8E]">
                        {loginTs ? `${loginTs.date} · ${loginTs.time}` : 'Never'}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingUser(u)}
                            aria-label={`View ${u.username}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#171717] hover:bg-[#F8F9FC] cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            aria-label={`Edit ${u.username}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#3A1F2B] hover:bg-[#DFEDFF]/60 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setNewPassword('');
                              setConfirmNewPassword('');
                              setResetError(null);
                            }}
                            aria-label={`Reset password for ${u.username}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#3A1F2B] hover:bg-[#DFEDFF]/60 cursor-pointer"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          {!isSelfOrSuperadmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => setStatusTarget(u)}
                                aria-label={
                                  u.isActive
                                    ? `Deactivate ${u.username}`
                                    : `Activate ${u.username}`
                                }
                                className={`p-1.5 rounded-md cursor-pointer ${
                                  u.isActive
                                    ? 'text-[#8E8E8E] hover:text-[#B45309] hover:bg-[#FFFBEB]'
                                    : 'text-[#8E8E8E] hover:text-[#15803D] hover:bg-[#F0FDF4]'
                                }`}
                              >
                                {u.isActive ? (
                                  <UserX className="w-4 h-4" />
                                ) : (
                                  <UserCheck className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setArchiveTarget(u)}
                                aria-label={`Archive ${u.username}`}
                                className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                              >
                                <Archive className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Admin Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingUser ? 'Edit Account Information' : 'Add Admin Account'}
        subtitle={
          editingUser
            ? `Updating profile for @${editingUser.username}`
            : 'Role is strictly assigned as Admin.'
        }
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="usr-fullname"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              Full Name
            </label>
            <input
              id="usr-fullname"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Marco Reyes"
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="usr-username"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Username
              </label>
              <input
                id="usr-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. marco.store"
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              />
            </div>

            <div>
              <label
                htmlFor="usr-email"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="usr-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="marco@store.ph"
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#171717] mb-1.5">
              Assigned Role
            </label>
            <input
              type="text"
              readOnly
              value={
                editingUser?.role === 'SUPERADMIN' ? 'Superadmin' : 'Admin'
              }
              className="w-full px-3.5 py-2 text-sm bg-[#F8F9FC] text-[#8E8E8E] border border-[#E8E8E8] rounded-lg cursor-not-allowed"
            />
          </div>

          {!editingUser && (
            <>
              <div>
                <label
                  htmlFor="usr-password"
                  className="block text-xs font-medium text-[#171717] mb-1.5"
                >
                  Password (minimum 8 characters)
                </label>
                <div className="relative">
                  <input
                    id="usr-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-3.5 pr-10 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8E8E8E]"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="usr-confirm"
                  className="block text-xs font-medium text-[#171717] mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="usr-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E8E8E8]">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-[#171717] bg-white border border-[#E8E8E8] rounded-lg hover:bg-[#F8F9FC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingUser ? 'Save Changes' : 'Create Admin'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* View User Info Modal */}
      <Modal
        open={Boolean(viewingUser)}
        onClose={() => setViewingUser(null)}
        title={viewingUser?.fullName ?? 'Account Information'}
        subtitle={viewingUser ? `@${viewingUser.username}` : undefined}
      >
        {viewingUser && (
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-[#E8E8E8]">
              <span className="text-[#8E8E8E]">Email</span>
              <span className="text-[#171717] font-medium">{viewingUser.email}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#E8E8E8]">
              <span className="text-[#8E8E8E]">Assigned Role</span>
              <span className="text-[#171717] font-medium">{viewingUser.role}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#E8E8E8]">
              <span className="text-[#8E8E8E]">Status</span>
              <StatusIndicator
                tone={viewingUser.isActive ? 'success' : 'danger'}
                label={viewingUser.isActive ? 'Active' : 'Inactive'}
              />
            </div>
            <div className="flex justify-between py-2 border-b border-[#E8E8E8]">
              <span className="text-[#8E8E8E]">Date Created</span>
              <span className="text-[#171717] font-mono">
                {formatManilaTimestamp(viewingUser.createdAt).date}{' '}
                {formatManilaTimestamp(viewingUser.createdAt).time}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-[#8E8E8E]">Last Login</span>
              <span className="text-[#171717] font-mono">
                {viewingUser.lastLoginAt
                  ? `${formatManilaTimestamp(viewingUser.lastLoginAt).date} ${
                      formatManilaTimestamp(viewingUser.lastLoginAt).time
                    }`
                  : 'Never signed in'}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset Account Password"
        subtitle={
          resetTarget
            ? `Set a new password for @${resetTarget.username}. All active sessions will be invalidated.`
            : undefined
        }
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          {resetError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {resetError}
            </div>
          )}

          <div>
            <label
              htmlFor="reset-pw"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              New Password (minimum 8 characters)
            </label>
            <input
              id="reset-pw"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
            />
          </div>

          <div>
            <label
              htmlFor="reset-pw-confirm"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              Confirm New Password
            </label>
            <input
              id="reset-pw-confirm"
              type="password"
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E8E8E8]">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="px-4 py-2 text-sm font-medium text-[#171717] bg-white border border-[#E8E8E8] rounded-lg hover:bg-[#F8F9FC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={resetting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {resetting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Update Password</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleToggleStatus}
        title={
          statusTarget?.isActive
            ? 'Deactivate Admin Account'
            : 'Activate Admin Account'
        }
        description={
          statusTarget?.isActive
            ? `Deactivating @${statusTarget.username} will immediately terminate all active sessions and block sign-in until reactivated.`
            : `Reactivating @${statusTarget?.username} will allow them to sign in again.`
        }
        confirmLabel={statusTarget?.isActive ? 'Deactivate' : 'Activate'}
        variant={statusTarget?.isActive ? 'danger' : 'primary'}
      />

      {/* Archive User Confirmation */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleArchiveUser}
        title="Archive Admin Account"
        description={`Archiving @${archiveTarget?.username} will deactivate the account and move it to the Archive module.`}
        confirmLabel="Archive Account"
        variant="danger"
        requireReason
        reasonPlaceholder="e.g. Staff offboarding, role reassignment..."
      />
    </div>
  );
}
