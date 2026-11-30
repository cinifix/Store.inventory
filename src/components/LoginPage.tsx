import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError } from '../lib/api';

const SHOWCASE_IMAGE = '/src/assets/images/login_store_showcase_1795869947723.jpg';

export function LoginPage() {
  const { setupRequired, login, setupSuperadmin } = useAuth();
  const { showToast } = useToast();

  const [imgError, setImgError] = useState(false);

  // Sign-in form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // First-run Superadmin setup state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockRemainingMs, setLockRemainingMs] = useState(0);

  useEffect(() => {
    if (lockedUntil === null) {
      setLockRemainingMs(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, lockedUntil - Date.now());
      setLockRemainingMs(remaining);
      if (remaining === 0) {
        setLockedUntil(null);
        setError(null);
      }
    };

    updateRemaining();
    const intervalId = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(intervalId);
  }, [lockedUntil]);

  const lockHours = Math.floor(lockRemainingMs / 3600000);
  const lockMinutes = Math.floor((lockRemainingMs % 3600000) / 60000);
  const lockSeconds = Math.floor((lockRemainingMs % 60000) / 1000);
  const lockCountdown = `${String(lockHours).padStart(2, '0')}:${String(lockMinutes).padStart(2, '0')}:${String(lockSeconds).padStart(2, '0')}`;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (lockedUntil !== null && lockedUntil > Date.now()) return;

    if (!identifier.trim() || !password) {
      setError('Please enter both your username or email and your password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(identifier.trim(), password, rememberMe);
      showToast('Signed in', 'success', 'Welcome back to Store Stock & Ledger.');
    } catch (err) {
      if (err instanceof ApiError && err.lockedUntil) {
        setLockedUntil(err.lockedUntil);
      }
      setError(
        err instanceof Error ? err.message : 'Unable to sign in. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (username.trim().length < 3) {
      setError('Username must be at least 3 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (setupPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (setupPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await setupSuperadmin({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password: setupPassword,
        rememberMe,
      });
      showToast(
        'Superadmin account created',
        'success',
        'Your store inventory workspace is ready.'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to complete initial setup.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative isolate min-h-screen overflow-hidden bg-[radial-gradient(ellipse_at_top,_#fff_0%,_#f7f3f5_42%,_#eee7eb_100%)] flex items-center justify-center px-4 py-10 sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute -left-28 top-[-8rem] h-80 w-80 rounded-full bg-[#6D4055]/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 bottom-[-9rem] h-96 w-96 rounded-full bg-[#B89976]/15 blur-3xl" />
      {/* Left Column: Deep Aubergine Editorial Brand Showcase */}
      <div className="hidden">
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#DFEDFF] text-[#3A1F2B] flex items-center justify-center shrink-0">
            <Boxes className="w-5 h-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight whitespace-nowrap">
            Store Stock &amp; Ledger
          </span>
        </div>

        <div className="relative z-10 my-10 lg:my-0 space-y-6 max-w-lg">
          <div className="space-y-3">
            <p className="text-xs font-medium tracking-wider uppercase text-[#DFEDFF]/80">
              Store Inventory &amp; Financial Operations
            </p>
            <h1
              className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight leading-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Precision inventory control, expiration tracking, and daily ledger oversight.
            </h1>
            <p className="text-sm sm:text-base text-white/75 leading-relaxed">
              Manage retail stock valuation, monitor Philippine-time expiration thresholds, and audit every operational transaction in one unified workspace.
            </p>
          </div>

          <div className="rounded-xl overflow-hidden border border-white/15 bg-[#2B1620] shadow-lg">
            {!imgError ? (
              <img
                src={SHOWCASE_IMAGE}
                alt="Curated store inventory packaging and shelving"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-52 sm:h-60 object-cover"
              />
            ) : (
              <div className="w-full h-52 sm:h-60 bg-gradient-to-br from-[#3A1F2B] via-[#4D2A3A] to-[#2B1620] flex flex-col items-center justify-center gap-2 p-6 text-center">
                <Boxes className="w-10 h-10 text-[#DFEDFF]" />
                <span className="text-sm font-medium text-[#DFEDFF]">
                  Store Stock &amp; Ledger Operations
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs text-white/80">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#DFEDFF] shrink-0" />
              <span>Asia/Manila expiration monitoring</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#DFEDFF] shrink-0" />
              <span>Role-based Superadmin &amp; Admin access</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#DFEDFF] shrink-0" />
              <span>Append-only operational audit logs</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#DFEDFF] shrink-0" />
              <span>Soft-delete archive &amp; recovery</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-white/60 pt-4 border-t border-white/10">
          <span>Philippine Standard Time (Asia/Manila)</span>
          <span className="font-mono">PHP (₱) Ledger</span>
        </div>
      </div>

      {/* Right Column: Minimalist Authentication Card */}
      <div className="relative z-10 flex min-h-[calc(100vh-5rem)] w-full items-center justify-center">
        <div className="w-full max-w-[460px] rounded-[24px] border border-white/80 bg-white/95 p-7 shadow-[0_28px_90px_rgba(58,31,43,0.16),0_3px_12px_rgba(58,31,43,0.06)] backdrop-blur-xl sm:p-10">
          <div className="mb-8 flex flex-col items-center text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#593345] to-[#321B27] text-white shadow-lg shadow-[#3A1F2B]/20 ring-4 ring-[#3A1F2B]/5">
              <Boxes className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold tracking-tight text-[#321B27]">Store Stock &amp; Ledger</p>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#A18B95]">Private workspace access</p>
          </div>
          {setupRequired ? (
            <>
              <div className="mb-6">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#DFEDFF] text-[#3A1F2B] text-xs font-medium mb-3">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>First-Time Store Setup</span>
                </div>
                <h2 className="text-2xl font-semibold text-[#171717] tracking-tight">
                  Create Superadmin Account
                </h2>
                <p className="text-sm text-[#8E8E8E] mt-1.5 leading-relaxed">
                  Configure the primary store owner credentials to initialize your inventory system.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSetupSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="setup-fullname"
                    className="block text-xs font-medium text-[#171717] mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="setup-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Elena Santos"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="setup-username"
                      className="block text-xs font-medium text-[#171717] mb-1.5"
                    >
                      Username
                    </label>
                    <input
                      id="setup-username"
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="superadmin"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setup-email"
                      className="block text-xs font-medium text-[#171717] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="setup-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@store.ph"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-password"
                    className="block text-xs font-medium text-[#171717] mb-1.5"
                  >
                    Password (minimum 8 characters)
                  </label>
                  <div className="relative">
                    <input
                      id="setup-password"
                      type={showSetupPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupPassword((v) => !v)}
                      aria-label={
                        showSetupPassword ? 'Hide password' : 'Show password'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8E8E8E] hover:text-[#171717]"
                    >
                      {showSetupPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-confirm"
                    className="block text-xs font-medium text-[#171717] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm"
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-[#171717] cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-[#E8E8E8] accent-[#3A1F2B]"
                  />
                  <span>Keep session active for 7 days</span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Initializing Workspace...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Initialize Superadmin &amp; Enter</span>
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <>
              
              {error && (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span>{error}</span>
                    {lockedUntil !== null && lockRemainingMs > 0 && (
                      <p className="mt-1 font-semibold" aria-live="polite">
                        Time remaining: {lockCountdown}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-xs font-medium text-[#171717] mb-1.5"
                  >
                    Username or Email
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete="username"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Enter username or email"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-[#171717] mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8E8E8E] hover:text-[#171717] transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 text-xs text-[#171717] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-[#E8E8E8] accent-[#3A1F2B]"
                    />
                    <span>Remember session</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting || lockedUntil !== null}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Signing in...</span>
                    </>
                  ) : (
                    <span>{lockedUntil !== null ? `Try again in ${lockCountdown}` : 'Sign In'}</span>
                  )}
                </button>
              </form>

              <p className="mt-6 pt-5 border-t border-[#E8E8E8] text-xs text-[#8E8E8E] leading-relaxed">
                Need help? Contact your store administrator for account access. 
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
