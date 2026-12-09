import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  CreditCard,
  FolderPlus,
  HardDrive,
  Keyboard,
  Laptop,
  Lock,
  LogOut,
  Mic,
  MicOff,
  Moon,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  UserCog,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { BotAvatar, botAvatarTypes, type BotAvatarType } from 'bot-avatars';
import { PasswordInput } from '@/components/ui/password-input';
import {
  filterSessionsByQuery,
  formatAuthErrorMessage,
  formatBytes,
  formatRelativeTime,
  HERMES_SELECTABLE_MODELS,
  isValidOtpCode,
} from '../lib/perplexity-utils';
import type {
  HermesClusterStatus,
  PerplexityUser,
  PlanTier,
  SessionMessage,
  SessionThread,
  StorageQuotaStatus,
  UserSettingsProfile,
} from '../types/perplexity';
import {
  AppleLogo,
  GoogleGLogo,
  PerfelynixLogoMark,
  PerfelynixLogoWord,
  VoiceWaveformIcon,
} from './PerplexityIcons';

const MODAL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/* -------------------------------------------------------------------------- */
/*                                 Auth Modal                                 */
/* -------------------------------------------------------------------------- */

interface AuthModalProps {
  open: boolean;
  initialEmail?: string;
  onClose: () => void;
  onGoogleSignIn: () => Promise<boolean | void>;
  onEmailAuth: (email: string, password: string, displayName?: string) => Promise<void>;
  onUserAuthenticated?: (user: PerplexityUser) => Promise<void> | void;
}

export function AuthModal({
  open,
  initialEmail = '',
  onClose,
  onGoogleSignIn,
  onEmailAuth,
  onUserAuthenticated,
}: AuthModalProps) {
  const [authTab, setAuthTab] = useState<'otp' | 'password'>('otp');
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<'initial' | 'password'>('initial');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [maskedTargetEmail, setMaskedTargetEmail] = useState('');
  const [accountExists, setAccountExists] = useState(false);
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [agreed, setAgreed] = useState(true);
  const [loading, setLoading] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpTransportError, setOtpTransportError] = useState(false);
  const [ssoNote, setSsoNote] = useState<string | null>(null);
  const passwordInputRef = React.useRef<HTMLInputElement>(null);
  const otpInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      if (initialEmail) {
        setEmail(initialEmail);
      }
      setAuthTab('otp');
      setStep('initial');
      setOtpStep('email');
      setOtpCode('');
      setMaskedTargetEmail('');
      setOtpTransportError(false);
      setError(null);
      setSsoNote(null);
      setPassword('');
      setAgreed(true);
    } else {
      setStep('initial');
      setOtpStep('email');
      setOtpCode('');
      setMaskedTargetEmail('');
      setOtpTransportError(false);
      setError(null);
      setSsoNote(null);
      setPassword('');
      setDisplayName('');
    }
  }, [open, initialEmail]);

  const checkEmailAccount = async (targetEmail: string): Promise<boolean> => {
    setCheckingEmail(true);
    try {
      const res = await fetch('/api/auth/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, mode: 'check' }),
      });
      const data = (await res.json()) as { exists?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not verify email.');
      const exists = Boolean(data.exists);
      setAccountExists(exists);
      setStep('password');
      window.requestAnimationFrame(() => passwordInputRef.current?.focus());
      return exists;
    } finally {
      setCheckingEmail(false);
    }
  };

  const handleSendOtpCode = async () => {
    setError(null);
    setOtpTransportError(false);
    if (!agreed) {
      setError('Setujui Ketentuan Layanan dan Kebijakan Privasi terlebih dahulu.');
      return;
    }
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Masukkan alamat email yang valid.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/email/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, displayName: displayName.trim() || undefined }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        maskedEmail?: string;
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        if (data.error === 'EMAIL_TRANSPORT_NOT_CONFIGURED') {
          setOtpTransportError(true);
        }
        throw new Error(data.message || data.error || 'Gagal mengirim kode verifikasi.');
      }
      setMaskedTargetEmail(data.maskedEmail || trimmed);
      setOtpStep('code');
      setOtpCode('');
      window.requestAnimationFrame(() => otpInputRef.current?.focus());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim kode verifikasi.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpStep === 'email') {
      await handleSendOtpCode();
      return;
    }
    setError(null);
    const trimmed = email.trim().toLowerCase();
    if (!isValidOtpCode(otpCode)) {
      setError('Masukkan 6 digit kode verifikasi.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/email/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmed,
          code: otpCode.trim(),
          displayName: displayName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { user?: PerplexityUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Kode verifikasi salah.');
      }
      await onUserAuthenticated?.(data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verifikasi kode gagal.');
    } finally {
      setLoading(false);
    }
  };

  const handleContinueEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!agreed) {
      setError('Please agree to the Terms of Service and Privacy Policy to continue.');
      return;
    }
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!password) {
      setLoading(true);
      try {
        await checkEmailAccount(trimmed);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Verification failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      await onEmailAuth(trimmed, password, displayName || undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    if (!agreed) {
      setError('Please agree to the Terms of Service and Privacy Policy to continue.');
      return;
    }
    setLoading(true);
    try {
      const signedIn = await onGoogleSignIn();
      if (signedIn !== false) {
        onClose();
      }
    } catch (err) {
      const parsed = formatAuthErrorMessage(err);
      if (!parsed.cancelled && parsed.message) {
        setError(parsed.message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="auth-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Sign in to perfelyniX's"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[3px] px-4 py-6 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            key="auth-modal-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.18, ease: MODAL_EASE }}
            className="relative w-full max-w-[688px] rounded-[24px] bg-white shadow-[0_24px_68px_rgba(31,30,28,0.2)] overflow-hidden my-auto"
          >
            {/* Kimi-inspired top-right halftone dot & triangle matrix */}
            <svg
              aria-hidden="true"
              className="pointer-events-none select-none absolute top-0 right-0 w-[360px] h-[132px] text-[#1F1E1C]"
              viewBox="0 0 360 132"
              fill="none"
            >
              <defs>
                <pattern id="kimi-halftone-dots" x="0" y="0" width="9" height="9" patternUnits="userSpaceOnUse">
                  <circle cx="2.4" cy="2.4" r="1.15" fill="currentColor" fillOpacity="0.18" />
                  <polygon points="7,6 8.7,8.7 5.3,8.7" fill="currentColor" fillOpacity="0.1" />
                </pattern>
                <radialGradient id="kimi-halftone-fade" cx="88%" cy="12%" r="76%">
                  <stop offset="0%" stopColor="white" stopOpacity="1" />
                  <stop offset="52%" stopColor="white" stopOpacity="0.48" />
                  <stop offset="100%" stopColor="white" stopOpacity="0" />
                </radialGradient>
                <mask id="kimi-halftone-mask">
                  <rect width="360" height="132" fill="url(#kimi-halftone-fade)" />
                </mask>
              </defs>
              <rect width="360" height="132" fill="url(#kimi-halftone-dots)" mask="url(#kimi-halftone-mask)" />
            </svg>

            {/* Top Header */}
            <div className="relative z-10 flex items-center justify-between px-7 sm:px-9 pt-6 pb-2">
              <div className="text-[#1F1E1C]">
                <PerfelynixLogoWord />
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-white/85 hover:bg-[#f4f4f9] flex items-center justify-center text-[#5F5C55] hover:text-[#1F1E1C] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Two-Column Split Body closely matching Kimi.ai */}
            <div className="relative z-10 px-7 sm:px-9 pt-5 pb-5 grid grid-cols-1 sm:grid-cols-2 gap-8 sm:gap-0 items-center">
              <div
                aria-hidden="true"
                className="hidden sm:block absolute left-1/2 top-4 bottom-4 w-px bg-[rgba(31,30,28,0.08)]"
              />

              {/* Left Column: Elevated Pure-White Instant Sign-In Card */}
              <div className="sm:pr-9 flex flex-col items-center justify-center text-center">
                <h2 className="text-[15.5px] font-medium text-[#16181c] mb-5">
                  Instant Sign-In
                </h2>

                <div className="w-full max-w-[238px] rounded-[20px] border border-black/[0.04] bg-white p-4 shadow-[0_8px_28px_rgba(31,30,28,0.08)] space-y-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogle}
                    className="w-full h-11 rounded-xl bg-[#16181c] hover:bg-[#272a30] text-white text-[13.5px] font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <GoogleGLogo className="w-4 h-4" />
                    <span>{loading ? 'Signing in…' : 'Continue with Google'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setSsoNote(
                        "Apple Sign-In requires a native perfelyniX's iOS bundle; use Continue with Google or Email."
                      )
                    }
                    className="w-full h-11 rounded-xl bg-[#F4F4F9] hover:bg-[#e9e9f1] text-[#16181c] text-[13.5px] font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <AppleLogo className="w-4 h-4" />
                    <span>Continue with Apple</span>
                  </button>
                </div>

                <p className="mt-4 text-[11.5px] text-[#848d91] max-w-[228px] leading-relaxed">
                  Sync projects, search sessions, and Computer deliverables across devices.
                </p>
              </div>

              {/* Right Column: Email OTP Verification OR Email & Password */}
              <div className="sm:pl-9 flex flex-col items-center justify-center">
                <div className="flex items-center gap-4 border-b border-[rgba(31,30,28,0.1)] mb-4 w-full max-w-[272px] justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('otp');
                      setError(null);
                      setOtpTransportError(false);
                    }}
                    className={`pb-2 text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                      authTab === 'otp'
                        ? 'border-[#16181c] text-[#16181c]'
                        : 'border-transparent text-[#848d91] hover:text-[#16181c]'
                    }`}
                  >
                    Kode Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('password');
                      setError(null);
                      setOtpTransportError(false);
                    }}
                    className={`pb-2 text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                      authTab === 'password'
                        ? 'border-[#16181c] text-[#16181c]'
                        : 'border-transparent text-[#848d91] hover:text-[#16181c]'
                    }`}
                  >
                    Kata Sandi
                  </button>
                </div>

                {authTab === 'otp' ? (
                  <form onSubmit={handleVerifyOtpSubmit} className="w-full max-w-[272px] space-y-3">
                    <div className="h-12 rounded-xl bg-[#F4F4F9] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_2px_8px_rgba(0,0,0,0.05)] border border-transparent focus-within:bg-white focus-within:border-[rgba(31,30,28,0.24)] flex items-center px-4 transition-colors">
                      <input
                        type="email"
                        required
                        disabled={otpStep === 'code'}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Masukkan email Anda"
                        aria-label="Email address for OTP"
                        className="w-full bg-transparent text-[14px] text-[#16181c] placeholder:text-black/40 focus:outline-none disabled:opacity-70"
                      />
                      {otpStep === 'code' && (
                        <>
                          <span className="w-px h-4 bg-[rgba(31,30,28,0.12)] mx-2.5 shrink-0" />
                          <button
                            type="button"
                            onClick={() => {
                              setOtpStep('email');
                              setOtpCode('');
                              setError(null);
                            }}
                            className="text-[12px] font-medium text-[#5c686d] hover:text-[#16181c] shrink-0 cursor-pointer"
                          >
                            Ganti
                          </button>
                        </>
                      )}
                    </div>

                    {otpStep === 'email' ? (
                      <p className="text-[11.5px] text-[#6b7280] leading-snug px-1">
                        Kami kirimkan kode verifikasi 6-digit melalui Cloudflare Email ke kotak masuk Anda.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11.5px] text-[#16181c] px-1">
                          Kode dikirim ke <strong className="font-mono">{maskedTargetEmail}</strong>
                        </p>
                        <div className="h-12 rounded-xl bg-[#F4F4F9] border border-[rgba(31,30,28,0.16)] focus-within:bg-white focus-within:border-[#16181c] flex items-center px-4 transition-colors">
                          <input
                            ref={otpInputRef}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="000000"
                            aria-label="6-digit verification code"
                            className="w-full bg-transparent font-mono text-[18px] tracking-[0.28em] text-center text-[#16181c] placeholder:text-black/25 focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center justify-between px-1 text-[11.5px]">
                          <span className="text-[#848d91]">Berlaku 10 menit</span>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={handleSendOtpCode}
                            className="font-medium text-[#C96442] hover:underline cursor-pointer disabled:opacity-50"
                          >
                            Kirim ulang
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading || !email.trim() || (otpStep === 'code' && otpCode.length < 6)}
                      className={`w-full h-11 rounded-xl text-[14px] font-medium transition-colors cursor-pointer ${
                        email.trim() && agreed && (otpStep === 'email' || otpCode.length === 6)
                          ? 'bg-[#16181c] text-white hover:bg-[#272a30]'
                          : 'bg-[#e5e7eb] text-[#9ca3af]'
                      }`}
                    >
                      {loading
                        ? 'Memproses…'
                        : otpStep === 'email'
                        ? 'Kirim Kode Verifikasi'
                        : 'Verifikasi & Masuk'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleContinueEmail} className="w-full max-w-[272px] space-y-3">
                    {/* Email Split Pill matching PasswordInput surface */}
                    <div className="h-12 rounded-xl bg-[#F4F4F9] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_2px_8px_rgba(0,0,0,0.05)] border border-transparent focus-within:bg-white focus-within:border-[rgba(31,30,28,0.24)] flex items-center px-4 transition-colors">
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (step === 'password') setStep('initial');
                        }}
                        placeholder="Enter your email"
                        aria-label="Email address"
                        className="w-full bg-transparent text-[14px] text-[#16181c] placeholder:text-black/40 focus:outline-none"
                      />
                      {step === 'password' && (
                        <>
                          <span className="w-px h-4 bg-[rgba(31,30,28,0.12)] mx-2.5 shrink-0" />
                          <button
                            type="button"
                            onClick={() => {
                              setStep('initial');
                              setPassword('');
                            }}
                            className="text-[12px] font-medium text-[#5c686d] hover:text-[#16181c] shrink-0 cursor-pointer"
                          >
                            Change
                          </button>
                        </>
                      )}
                    </div>

                    {/* Display Name (revealed smoothly for new accounts) */}
                    <AnimatePresence initial={false}>
                      {step === 'password' && !accountExists && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.16, ease: MODAL_EASE }}
                          className="overflow-hidden"
                        >
                          <div className="h-12 rounded-xl bg-[#F4F4F9] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_2px_8px_rgba(0,0,0,0.05)] border border-transparent focus-within:bg-white focus-within:border-[rgba(31,30,28,0.24)] flex items-center px-4 transition-colors">
                            <input
                              type="text"
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              placeholder="Your name (new account)"
                              aria-label="Display name"
                              className="w-full bg-transparent text-[14px] text-[#16181c] placeholder:text-black/40 focus:outline-none"
                            />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Account status & quick email verification row */}
                    <div className="flex items-center justify-between px-1 text-[11.5px]">
                      <span className="text-[#848d91]">
                        {step === 'password'
                          ? accountExists
                            ? 'Existing perfelyniX’s account'
                            : 'New account setup'
                          : 'Use email verification or enter password'}
                      </span>
                      <button
                        type="button"
                        disabled={checkingEmail || !email.trim()}
                        onClick={async () => {
                          setError(null);
                          const trimmed = email.trim().toLowerCase();
                          if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
                            setError('Please enter a valid email address.');
                            return;
                          }
                          try {
                            await checkEmailAccount(trimmed);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Check failed.');
                          }
                        }}
                        className="font-medium text-[#C96442] hover:underline disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        {checkingEmail
                          ? 'Checking…'
                          : step === 'password'
                          ? accountExists
                            ? 'Existing'
                            : 'New user'
                          : 'Verify email'}
                      </button>
                    </div>

                    {/* Rare-UI animated masked glyph PasswordInput with safe spacing for the floating strength meter */}
                    <div
                      className={
                        step === 'password' && !accountExists && password.length > 0
                          ? 'pb-11 transition-[padding] duration-200'
                          : 'transition-[padding] duration-200'
                      }
                    >
                      <PasswordInput
                        value={password}
                        onChange={setPassword}
                        minLength={6}
                        strength={step === 'password' && !accountExists}
                        autoComplete={accountExists ? 'current-password' : 'new-password'}
                        placeholder={
                          step === 'password'
                            ? accountExists
                              ? 'Enter password'
                              : 'Create password'
                            : 'Password (6+ chars)'
                        }
                        aria-label="Password"
                        className="max-w-full [&_[data-slot=password-input-field]]:h-11 [&_[data-slot=password-input-field]]:shadow-none [&_[data-slot=password-input-field]]:bg-[#F4F4F9] [&_[data-slot=password-input-field]]:border [&_[data-slot=password-input-field]]:border-transparent [&_[data-slot=password-input-field]]:focus-within:bg-white [&_[data-slot=password-input-field]]:focus-within:border-[rgba(31,30,28,0.22)]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading || !email.trim()}
                      className={`w-full h-11 rounded-xl text-[14px] font-medium transition-colors cursor-pointer ${
                        email.trim() && agreed
                          ? 'bg-[#16181c] text-white hover:bg-[#272a30]'
                          : 'bg-[#e5e7eb] text-[#9ca3af]'
                      }`}
                    >
                      {loading
                        ? 'Please wait…'
                        : step === 'password'
                        ? accountExists
                          ? 'Log in'
                          : 'Create account'
                        : 'Log in'}
                    </button>
                  </form>
                )}

                {error && (
                  <div className="mt-2.5 text-center max-w-[272px] space-y-1.5">
                    <p className="text-[12px] text-red-600 leading-snug">{error}</p>
                    {otpTransportError && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthTab('password');
                          setOtpTransportError(false);
                          setError(null);
                        }}
                        className="text-[11.5px] font-medium text-[#16181c] underline underline-offset-2 cursor-pointer"
                      >
                        Atau masuk dengan Kata Sandi
                      </button>
                    )}
                  </div>
                )}
                {ssoNote && (
                  <p className="mt-2.5 text-[11.5px] text-[#5c686d] text-center max-w-[260px]">{ssoNote}</p>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setSsoNote("Enter your work email above or sign in with Google Workspace SSO.")
                  }
                  className="mt-4 text-[12.5px] font-medium text-[#16181c] hover:opacity-70 underline underline-offset-4 decoration-[rgba(31,30,28,0.22)] cursor-pointer"
                >
                  Sign in with SSO
                </button>
              </div>
            </div>

            {/* Bottom Centered Agreement & Help Footer */}
            <div className="relative z-10 px-7 sm:px-9 pb-6 pt-3 text-center space-y-1.5">
              <div className="inline-flex items-center justify-center gap-2 text-[11.5px] text-[#6b7280]">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={agreed}
                  aria-label="Agree to Terms of Service and Privacy Policy"
                  onClick={() => setAgreed((v) => !v)}
                  className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                    agreed
                      ? 'bg-[#16181c] border-[#16181c] text-white'
                      : 'bg-white border-[#c4c8ce] text-transparent'
                  }`}
                >
                  <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                </button>
                <span>
                  I agree to{' '}
                  <a href="#terms" onClick={(e) => e.preventDefault()} className="text-[#16181c] underline underline-offset-2">
                    Terms of Service
                  </a>{' '}
                  and{' '}
                  <a href="#privacy" onClick={(e) => e.preventDefault()} className="text-[#16181c] underline underline-offset-2">
                    Privacy Policy
                  </a>
                </span>
              </div>

              <p className="text-[11px] text-[#9ca3af]">
                Need help? <span className="text-[#6b7280]">perfelyniX&#39;s Workspace Support</span> · Encrypted session &amp; cloud sync
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Bottom-Right Floating Card                         */
/* -------------------------------------------------------------------------- */

interface FloatingAuthCardProps {
  onDismiss: () => void;
  onGoogleSignIn: () => Promise<boolean | void>;
  onOpenEmailAuth: (prefillEmail?: string) => void;
}

export function FloatingAuthCard({
  onDismiss,
  onGoogleSignIn,
  onOpenEmailAuth,
}: FloatingAuthCardProps) {
  const [emailInput, setEmailInput] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);

  const triggerGoogle = async () => {
    setNote(null);
    setGoogleBusy(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      const parsed = formatAuthErrorMessage(err);
      if (!parsed.cancelled && parsed.message) {
        setNote(parsed.message);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <motion.aside
      aria-label="Sign in prompt"
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.97 }}
      transition={{ duration: 0.2, ease: MODAL_EASE }}
      className="hidden 2xl:block fixed right-5 bottom-5 z-30 w-[264px] rounded-[20px] border border-[rgba(31,30,28,0.08)] bg-white p-5 shadow-[0_12px_36px_rgba(31,30,28,0.12)] text-center"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss login prompt"
        className="absolute right-3 top-3 p-1 rounded-full text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] hover:bg-[#f4f4f6] cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div className="flex justify-center mb-2 text-[var(--pplx-ink)]">
        <PerfelynixLogoMark className="w-7 h-7" />
      </div>

      <h3 className="text-[15.5px] font-semibold text-[#16181c]">
        Sign in to perfelyniX&#39;s
      </h3>
      <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5 mb-4">
        Save and sync your searches
      </p>

      <div className="space-y-2">
        <button
          type="button"
          disabled={googleBusy}
          onClick={triggerGoogle}
          className="w-full h-10 rounded-xl bg-[#16181c] hover:bg-[#272a30] text-white text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
        >
          <GoogleGLogo className="w-3.5 h-3.5" />
          <span>{googleBusy ? 'Signing in…' : 'Continue with Google'}</span>
        </button>

        <button
          type="button"
          onClick={() => setNote('Use Continue with Google or Email below.')}
          className="w-full h-10 rounded-xl bg-[#f4f4f6] hover:bg-[#ebecef] text-[#16181c] text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <AppleLogo className="w-3.5 h-3.5" />
          <span>Continue with Apple</span>
        </button>
      </div>

      <div className="my-3 border-t border-[rgba(31,30,28,0.08)]" />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onOpenEmailAuth(emailInput.trim());
        }}
        className="space-y-2"
      >
        <input
          type="email"
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
          placeholder="Enter your email"
          aria-label="Enter your email"
          className="w-full h-10 rounded-xl bg-[#f4f4f6] border border-transparent focus:bg-white focus:border-[rgba(31,30,28,0.28)] px-3 text-[13px] placeholder:text-[#9ca3af] focus:outline-none transition-colors"
        />
        <button
          type="submit"
          className="w-full h-10 rounded-xl bg-[#f4f4f6] hover:bg-[#ebecef] text-[#16181c] text-[13px] font-medium transition-colors cursor-pointer"
        >
          Continue with email
        </button>
      </form>

      {note && <p className="mt-2 text-[11px] text-[var(--pplx-ink-secondary)]">{note}</p>}

      <button
        type="button"
        onClick={() => onOpenEmailAuth(emailInput.trim())}
        className="mt-3 text-[11.5px] text-[var(--pplx-ink-secondary)] hover:text-[#16181c] underline underline-offset-2 cursor-pointer"
      >
        Sign in with SSO
      </button>

      <p className="mt-3 text-[10.5px] text-[var(--pplx-ink-muted)] leading-snug">
        By continuing, you agree to the{' '}
        <span className="underline">Terms of Service</span> and{' '}
        <span className="underline">Privacy Policy</span>
      </p>
    </motion.aside>
  );
}

/* -------------------------------------------------------------------------- */
/*                                Plans Modal                                 */
/* -------------------------------------------------------------------------- */

interface PlansModalProps {
  open: boolean;
  onClose: () => void;
  currentPlan: PlanTier;
  onSelectPlan: (plan: PlanTier) => Promise<void>;
}

export function PlansModal({ open, onClose, currentPlan, onSelectPlan }: PlansModalProps) {
  const [segment, setSegment] = useState<'Personal' | 'Education' | 'Business'>('Personal');
  const [saving, setSaving] = useState<PlanTier | null>(null);

  const proPrice = segment === 'Education' ? '$8' : segment === 'Business' ? '$40' : '$17';
  const maxPrice = segment === 'Education' ? '$99' : segment === 'Business' ? '$200' : '$167';

  const pickPlan = async (plan: PlanTier) => {
    setSaving(plan);
    try {
      await onSelectPlan(plan);
      onClose();
    } finally {
      setSaving(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="plans-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Select your plan"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            key="plans-modal-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18, ease: MODAL_EASE }}
            className="relative w-full max-w-[920px] rounded-2xl bg-[var(--pplx-surface)] p-6 sm:p-8 shadow-2xl my-auto"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close plans"
              className="absolute right-5 top-5 w-8 h-8 rounded-full border border-[var(--pplx-border)] flex items-center justify-center text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center">
              <h2 className="font-pplx-serif text-[32px] text-[var(--pplx-ink)]">Select your plan</h2>
              <p className="text-[14px] text-[var(--pplx-ink-secondary)] mt-1">
                Upgrade for a broader search experience and premium AI models.
              </p>

              <div className="relative inline-flex items-center rounded-full bg-[var(--pplx-surface-soft)] p-1 mt-4">
                {(['Personal', 'Education', 'Business'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSegment(tab)}
                    className={`relative z-10 px-3.5 py-1 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
                      segment === tab
                        ? 'text-[var(--pplx-ink)]'
                        : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                    }`}
                  >
                    {segment === tab && (
                      <motion.span
                        layoutId="plans-segment-pill"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 -z-10 rounded-full bg-[var(--pplx-surface)] shadow-xs"
                      />
                    )}
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6 items-stretch">
              {/* Free */}
              <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-5 flex flex-col justify-between">
                <div>
                  <div className="text-[16px] font-semibold">Free</div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-0.5">
                    Answers with accurate AI and citations
                  </p>
                  <div className="text-[36px] font-medium mt-4 mb-4">$0</div>
                  <ul className="space-y-2 text-[13px] text-[var(--pplx-ink-secondary)] border-t border-[var(--pplx-border)] pt-4">
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> 512 MB Cloud Artifact Vault</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> GLM-5.3-Flash + Auto-Fallback</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> Live plugin citations in every answer</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> Access to Hydrogen Fast</li>
                  </ul>
                </div>
                <button
                  type="button"
                  disabled={saving !== null}
                  onClick={() => pickPlan('free')}
                  className="mt-6 w-full h-10 rounded-lg bg-[var(--pplx-surface-soft)] hover:bg-[var(--pplx-surface-hover)] text-[var(--pplx-ink)] text-[13.5px] font-medium transition-colors cursor-pointer"
                >
                  {currentPlan === 'free' ? 'Current plan' : 'Continue with free'}
                </button>
              </div>

              {/* Pro */}
              <div className="rounded-2xl border-2 border-[var(--pplx-accent)] bg-[var(--pplx-surface)] overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="bg-[var(--pplx-accent-soft)] px-5 py-1.5 text-[11.5px] font-medium text-[var(--pplx-accent)]">
                    +$40 bonus Computer credits
                  </div>
                  <div className="p-5">
                    <div className="flex items-center gap-2">
                      <span className="text-[17px] font-semibold">perfelyniX&#39;s</span>
                      <span className="font-pplx-mono text-[14px] text-[var(--pplx-accent)]">pro</span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] text-[11px] font-medium">
                        Popular
                      </span>
                    </div>
                    <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-0.5">
                      Advanced answers and top AI models
                    </p>
                    <div className="flex items-baseline gap-2 mt-4 mb-4">
                      <span className="text-[36px] font-medium">{proPrice}</span>
                      <span className="text-[11px] text-[var(--pplx-ink-muted)] leading-tight">
                        per month<br />billed yearly
                      </span>
                    </div>
                    <ul className="space-y-2 text-[13px] text-[var(--pplx-ink-secondary)] border-t border-[var(--pplx-border)] pt-4">
                      <li className="flex items-center gap-2 text-[var(--pplx-accent)] font-medium">
                        <Laptop className="w-3.5 h-3.5" /> Expanded Computer access
                      </li>
                      <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> 5 GB Cloud Artifact Vault</li>
                      <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> Deep Research &amp; GLM-5.3-Flash</li>
                      <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> Create diagrams &amp; custom MCP plugins</li>
                    </ul>
                  </div>
                </div>
                <div className="px-5 pb-5">
                  <button
                    type="button"
                    disabled={saving !== null}
                    onClick={() => pickPlan('pro')}
                    className="w-full h-10 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
                  >
                    {saving === 'pro' ? 'Activating…' : currentPlan === 'pro' ? 'Active (Pro)' : 'Get Pro'}
                  </button>
                </div>
              </div>

              {/* Max */}
              <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="bg-[var(--pplx-surface-soft)] px-5 py-1.5 text-[11.5px] font-medium text-[var(--pplx-ink-secondary)]">
                    +$350 bonus Computer credits
                  </div>
                  <div className="p-5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[17px] font-semibold">perfelyniX&#39;s</span>
                      <span className="font-pplx-mono text-[14px] text-[var(--pplx-ink)]">max</span>
                    </div>
                    <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-0.5">
                      Maximum usage and top performance
                    </p>
                    <div className="flex items-baseline gap-2 mt-4 mb-4">
                      <span className="text-[36px] font-medium">{maxPrice}</span>
                      <span className="text-[11px] text-[var(--pplx-ink-muted)] leading-tight">
                        per month<br />billed yearly
                      </span>
                    </div>
                    <ul className="space-y-2 text-[13px] text-[var(--pplx-ink-secondary)] border-t border-[var(--pplx-border)] pt-4">
                      <li className="flex items-center gap-2 text-[var(--pplx-accent)] font-medium">
                        <Laptop className="w-3.5 h-3.5" /> Maximum Computer usage
                      </li>
                      <li className="flex items-center gap-2 text-[var(--pplx-accent)] font-medium">
                        <RefreshCw className="w-3.5 h-3.5" /> 50 GB Cloud Artifact Vault
                      </li>
                      <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> Priority MCP Connectors &amp; Model Council</li>
                      <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5" /> Unlimited projects &amp; teammates</li>
                    </ul>
                  </div>
                </div>
                <div className="px-5 pb-5">
                  <button
                    type="button"
                    disabled={saving !== null}
                    onClick={() => pickPlan('max')}
                    className="w-full h-10 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
                  >
                    {saving === 'max' ? 'Activating…' : currentPlan === 'max' ? 'Active (Max)' : 'Get Max'}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                           Command / Search Modal                           */
/* -------------------------------------------------------------------------- */

interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
  sessions: SessionThread[];
  onSelectSession: (id: string) => void;
  onStartSearch: () => void;
  onStartComputer: () => void;
  onOpenCreateProject: () => void;
}

export function CommandSearchModal({
  open,
  onClose,
  sessions,
  onSelectSession,
  onStartSearch,
  onStartComputer,
  onOpenCreateProject,
}: CommandSearchModalProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const matchedSessions = filterSessionsByQuery(sessions, query);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmd-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Command and session search"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/25 backdrop-blur-[1px] px-4"
          onClick={onClose}
        >
          <motion.div
            key="cmd-modal-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.16, ease: MODAL_EASE }}
            className="w-full max-w-[540px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--pplx-border)]">
              <Search className="w-4 h-4 text-[var(--pplx-ink-muted)]" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a command or search"
                className="flex-1 bg-transparent text-[14.5px] text-[var(--pplx-ink)] placeholder:text-[var(--pplx-ink-muted)] focus:outline-none"
              />
              <kbd className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] px-1.5 py-0.5 rounded border border-[var(--pplx-border)]">
                ESC
              </kbd>
            </div>

            <div className="p-2 max-h-[340px] overflow-y-auto space-y-3">
              <div>
                <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--pplx-ink-muted)]">
                  Commands
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onStartSearch();
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] hover:bg-[var(--pplx-surface-soft)] text-left transition-colors cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                  <span>Search with perfelyniX&#39;s</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onStartComputer();
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] hover:bg-[var(--pplx-surface-soft)] text-left transition-colors cursor-pointer"
                >
                  <Laptop className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                  <span>Start a Computer session</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCreateProject();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] hover:bg-[var(--pplx-surface-soft)] text-left transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                  <span>Create a new project</span>
                </button>
              </div>

              {matchedSessions.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--pplx-ink-muted)]">
                    Recent sessions
                  </div>
                  {matchedSessions.slice(0, 8).map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => {
                        onSelectSession(sess.id);
                        onClose();
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13.5px] hover:bg-[var(--pplx-surface-soft)] text-left transition-colors cursor-pointer"
                    >
                      <span className="truncate">{sess.title}</span>
                      <span className="text-[11px] text-[var(--pplx-ink-muted)] shrink-0">
                        {formatRelativeTime(sess.updatedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                          Keyboard Shortcuts Modal                          */
/* -------------------------------------------------------------------------- */

export function KeyboardShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const shortcuts = [
    { keys: '⌘ / Ctrl + K', desc: 'Open command & session search' },
    { keys: '⌘ / Ctrl + I', desc: 'Start a new thread' },
    { keys: '⌘ / Ctrl + B', desc: 'Toggle sidebar' },
    { keys: '⌘ / Ctrl + Shift + I', desc: 'Toggle Incognito mode' },
    { keys: '⌘ / Ctrl + .', desc: 'Toggle Search / Computer mode' },
    { keys: '@', desc: 'Select knowledge connector in composer' },
    { keys: '/', desc: 'Switch search modes in composer' },
    { keys: '?', desc: 'Show keyboard shortcuts' },
    { keys: 'Esc', desc: 'Close active menu or modal' },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="shortcuts-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] px-4"
          onClick={onClose}
        >
          <motion.div
            key="shortcuts-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.17, ease: MODAL_EASE }}
            className="w-full max-w-[440px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[var(--pplx-accent)]" />
                <h3 className="text-[16px] font-semibold">Keyboard Shortcuts</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close shortcuts"
                className="p-1 rounded-md text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-[var(--pplx-border)]">
              {shortcuts.map((s) => (
                <div key={s.keys} className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-[13px] text-[var(--pplx-ink-secondary)]">{s.desc}</span>
                  <kbd className="px-2 py-0.5 rounded bg-[var(--pplx-surface-soft)] border border-[var(--pplx-border)] font-pplx-mono text-[11.5px] text-[var(--pplx-ink)] shrink-0">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Voice Mode Modal                              */
/* -------------------------------------------------------------------------- */

interface VoiceModeModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitVoiceQuery: (query: string, opts?: { autoSpeak?: boolean; lang?: 'en-US' | 'id-ID' }) => void;
}

const VOICE_SUGGESTIONS: Record<'en-US' | 'id-ID', string[]> = {
  'en-US': [
    'Summarize global AI chip supply chain news today',
    'Compare Gemini 2.5 Pro and Flash latency trade-offs',
    'Design an event-driven RAG pipeline diagram',
  ],
  'id-ID': [
    'Ringkas berita teknologi AI terbaru hari ini',
    'Bandingkan arsitektur microservices vs modular monolith',
    'Jelaskan tren pasar semikonduktor kuartal ini',
  ],
};

export function VoiceModeModal({ open, onClose, onSubmitVoiceQuery }: VoiceModeModalProps) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [lang, setLang] = useState<'en-US' | 'id-ID'>('en-US');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [statusMsg, setStatusMsg] = useState('Tap the orb to start live voice capture.');

  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const recognitionRef = useRef<{ stop?: () => void; abort?: () => void } | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);

  const resetBars = () => {
    barRefs.current.forEach((bar) => {
      if (bar) bar.style.transform = 'scaleY(0.18)';
    });
  };

  const stopAudioCapture = () => {
    window.cancelAnimationFrame(rafRef.current);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop?.();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setListening(false);
    resetBars();
  };

  useEffect(() => {
    if (!open) {
      stopAudioCapture();
      setTranscript('');
      setStatusMsg('Tap the orb to start live voice capture.');
      window.speechSynthesis?.cancel?.();
    }
    return () => {
      stopAudioCapture();
    };
  }, [open]);

  const startVisualizer = async () => {
    let phase = 0;
    let lastDraw = 0;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const AudioCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtor();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = (now: number) => {
        if (now - lastDraw >= 36) {
          lastDraw = now;
          analyser.getByteFrequencyData(data);
          for (let idx = 0; idx < 24; idx++) {
            const bar = barRefs.current[idx];
            if (!bar) continue;
            const bin = data[idx % data.length] || 0;
            const level = Math.min(1, Math.max(0.18, bin / 220));
            bar.style.transform = `scaleY(${level.toFixed(2)})`;
          }
        }
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Smooth GPU-composited harmonic fallback when mic access is unavailable
      const tickFallback = (now: number) => {
        if (now - lastDraw >= 36) {
          lastDraw = now;
          phase += 0.22;
          for (let idx = 0; idx < 24; idx++) {
            const bar = barRefs.current[idx];
            if (!bar) continue;
            const wave = Math.min(0.95, Math.abs(Math.sin(phase + idx * 0.42)) * 0.58 + 0.2);
            bar.style.transform = `scaleY(${wave.toFixed(2)})`;
          }
        }
        rafRef.current = window.requestAnimationFrame(tickFallback);
      };
      rafRef.current = window.requestAnimationFrame(tickFallback);
    }
  };

  const toggleVoiceListen = () => {
    if (listening) {
      stopAudioCapture();
      setStatusMsg(transcript ? 'Ready to send or refine your question.' : 'Listening paused. Tap orb to resume.');
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;

    setListening(true);
    setStatusMsg(lang === 'id-ID' ? 'Mendengarkan… silakan bicara.' : 'Listening… speak naturally.');
    void startVisualizer();

    if (!SpeechRec) {
      setStatusMsg('Speech Recognition is unavailable in this browser — type or pick a prompt below.');
      return;
    }

    const rec = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    })();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += ev.results[i][0]?.transcript || '';
      }
      setTranscript(text.trim());
    };
    rec.onerror = () => {
      stopAudioCapture();
      setStatusMsg('Could not capture microphone speech. Edit or pick a quick prompt below.');
    };
    rec.onend = () => {
      stopAudioCapture();
    };
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      stopAudioCapture();
      setStatusMsg('Microphone unavailable. Type your question below.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="voice-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="perfelyniX's Voice Mode"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[4px] px-4"
          onClick={onClose}
        >
          <motion.div
            key="voice-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.18, ease: MODAL_EASE }}
            className="relative w-full max-w-[464px] rounded-[28px] border border-white/10 bg-[#141413] text-[#F4F2ED] p-6 shadow-[0_28px_72px_rgba(0,0,0,0.45)] overflow-hidden"
          >
            {/* Subtle radial terracotta aura */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[240px] rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(217, 119, 87, 0.30) 0%, rgba(217, 119, 87, 0) 70%)',
              }}
            />

            {/* Top Studio Header Bar */}
            <div className="relative z-10 flex items-center justify-between gap-2 mb-6">
              <div className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[#E8B19D]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    listening ? 'bg-[#D97757] animate-pulse' : 'bg-[#C96442]'
                  }`}
                />
                <span>Voice Studio</span>
              </div>

              <div className="flex items-center gap-1.5">
                {/* Language Switcher EN / ID */}
                <div className="inline-flex rounded-full bg-white/[0.08] p-0.5 text-[11px] font-medium">
                  {(
                    [
                      { id: 'en-US', label: 'EN' },
                      { id: 'id-ID', label: 'ID' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLang(item.id)}
                      className={`px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                        lang === item.id ? 'bg-[#C96442] text-white' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Auto-speak toggle */}
                <button
                  type="button"
                  onClick={() => setAutoSpeak((v) => !v)}
                  aria-label={autoSpeak ? 'Mute spoken answers' : 'Speak answers aloud'}
                  title={autoSpeak ? 'Spoken answers on' : 'Spoken answers off'}
                  className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                    autoSpeak ? 'bg-[#D97757]/25 text-[#E8B19D]' : 'bg-white/[0.08] text-white/50 hover:text-white'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close voice mode"
                  className="p-1.5 rounded-full bg-white/[0.08] text-white/65 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Interactive Acoustic Orb */}
            <div className="relative z-10 flex flex-col items-center">
              <div className="relative flex items-center justify-center">
                {listening && (
                  <motion.span
                    aria-hidden="true"
                    animate={{ scale: [1, 1.32, 1], opacity: [0.45, 0.08, 0.45] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute w-24 h-24 rounded-full bg-[#D97757]/40"
                  />
                )}
                <button
                  type="button"
                  onClick={toggleVoiceListen}
                  aria-label={listening ? 'Stop listening' : 'Start listening'}
                  className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shadow-[0_0_32px_rgba(217,119,87,0.34)] ${
                    listening
                      ? 'bg-gradient-to-br from-[#C96442] to-[#E28A6C] text-white scale-105'
                      : 'bg-white/[0.12] hover:bg-white/[0.18] border border-white/15 text-white'
                  }`}
                >
                  {listening ? (
                    <MicOff className="w-6 h-6" />
                  ) : (
                    <VoiceWaveformIcon className="w-7 h-7" />
                  )}
                </button>
              </div>

              {/* 24-Bar Acoustic Spectrum Equalizer */}
              <div
                aria-hidden="true"
                className="mt-5 h-9 flex items-center justify-center gap-[3px]"
              >
                {Array.from({ length: 24 }, (_, idx) => (
                  <span
                    key={idx}
                    ref={(el) => {
                      barRefs.current[idx] = el;
                    }}
                    className={`w-[3px] h-[34px] rounded-full origin-center will-change-transform transition-colors duration-150 ${
                      listening ? 'bg-[#E5A38C]' : 'bg-white/25'
                    }`}
                    style={{ transform: 'scaleY(0.18)' }}
                  />
                ))}
              </div>

              <p className="mt-3 text-[12.5px] text-white/70 text-center">{statusMsg}</p>
            </div>

            {/* Quick Voice Prompts */}
            <div className="relative z-10 mt-4 flex flex-wrap justify-center gap-1.5">
              {VOICE_SUGGESTIONS[lang].map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setTranscript(sug)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-[11px] text-white/80 hover:text-white transition-colors cursor-pointer truncate max-w-[205px]"
                >
                  {sug}
                </button>
              ))}
            </div>

            {/* Transcript / Text Fallback Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!transcript.trim()) return;
                stopAudioCapture();
                onSubmitVoiceQuery(transcript.trim(), { autoSpeak, lang });
                onClose();
              }}
              className="relative z-10 mt-4 space-y-2.5"
            >
              <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.07] focus-within:border-[#D97757]/70 px-3.5 h-11 transition-colors">
                <Mic className="w-4 h-4 text-white/45 shrink-0" />
                <input
                  type="text"
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder={lang === 'id-ID' ? 'Hasil suara atau ketik pertanyaan…' : 'Recognized speech or type question…'}
                  className="w-full bg-transparent text-[13.5px] text-white placeholder:text-white/40 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!transcript.trim()}
                className="w-full h-10 rounded-xl bg-[#C96442] hover:bg-[#D97757] text-white text-[13.5px] font-medium disabled:opacity-35 transition-colors cursor-pointer"
              >
                Ask perfelyniX&#39;s
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                       Create Project & Teammate Modals                     */
/* -------------------------------------------------------------------------- */

export function CreateProjectModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string, systemPrompt: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="project-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Create new project"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] px-4"
          onClick={onClose}
        >
          <motion.form
            key="project-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.17, ease: MODAL_EASE }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              await onCreate(name.trim(), description.trim(), systemPrompt.trim());
              setName('');
              setDescription('');
              setSystemPrompt('');
              onClose();
            }}
            className="w-full max-w-[440px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-semibold">Create a Project</h3>
              <button type="button" onClick={onClose} aria-label="Close" className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Q4 Market Research"
                  className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional short summary"
                  className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1">
                  Custom AI Instructions
                </label>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  placeholder="How should perfelyniX's format answers in this project?"
                  className="w-full rounded-lg border border-[var(--pplx-border-strong)] p-3 text-[13.5px]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--pplx-surface-soft)] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[13px] font-medium cursor-pointer"
              >
                Create project
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function CreateTeammateModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, role: string, instructions: string, avatarType?: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [instructions, setInstructions] = useState('');
  const [avatarType, setAvatarType] = useState<BotAvatarType>('droid');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="teammate-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Create new teammate"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] px-4"
          onClick={onClose}
        >
          <motion.form
            key="teammate-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.17, ease: MODAL_EASE }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim() || !role.trim()) return;
              await onCreate(name.trim(), role.trim(), instructions.trim(), avatarType);
              setName('');
              setRole('');
              setInstructions('');
              setAvatarType('droid');
              onClose();
            }}
            className="w-full max-w-[460px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <BotAvatar
                  type={avatarType}
                  state={name.trim() ? 'working' : 'default'}
                  size={30}
                  shading="crisp"
                  className="shrink-0"
                />
                <h3 className="text-[16px] font-semibold">Hire a Teammate</h3>
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1">
                  Teammate Name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Research Analyst"
                  className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1">
                  Specialty / Role
                </label>
                <input
                  type="text"
                  required
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="e.g. Fact-checks market claims & SEC filings"
                  className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1.5">
                  Avatar Style
                </label>
                <div className="grid grid-cols-6 gap-1.5">
                  {botAvatarTypes.slice(0, 12).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setAvatarType(t)}
                      className={`flex items-center justify-center p-1.5 rounded-lg border cursor-pointer transition-colors ${
                        avatarType === t
                          ? 'border-[var(--pplx-ink)] bg-[var(--pplx-surface-soft)]'
                          : 'border-[var(--pplx-border)] hover:border-[var(--pplx-border-strong)]'
                      }`}
                    >
                      <BotAvatar type={t} size={24} shading="crisp" paused />
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1">
                  Persistent Instructions
                </label>
                <textarea
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Always include primary sources and key risk bullet points."
                  className="w-full rounded-lg border border-[var(--pplx-border-strong)] p-3 text-[13.5px]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--pplx-surface-soft)] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[13px] font-medium cursor-pointer"
              >
                Create teammate
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Share Modal                                */
/* -------------------------------------------------------------------------- */

export function ShareModal({
  open,
  onClose,
  message,
  user,
  onCreateShareLink,
}: {
  open: boolean;
  onClose: () => void;
  message: SessionMessage | null;
  user: PerplexityUser | null;
  onCreateShareLink: (msg: SessionMessage) => Promise<string | null>;
}) {
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setShareUrl(null);
      setCopied(false);
    }
  }, [open]);

  const handleCopyMarkdown = async () => {
    if (!message) return;
    const sourcesText = message.sources.map((s) => `[${s.id}] ${s.title} - ${s.url}`).join('\n');
    await navigator.clipboard.writeText(
      `# ${message.query}\n\n${message.answer}\n\n## Sources\n${sourcesText}`
    );
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handlePublishSnapshot = async () => {
    if (!message) return;
    setLoading(true);
    try {
      const link = await onCreateShareLink(message);
      if (link) {
        setShareUrl(link);
        await navigator.clipboard.writeText(link);
        setCopied(true);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && message && (
        <motion.div
          key="share-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Share thread"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] px-4"
          onClick={onClose}
        >
          <motion.div
            key="share-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.17, ease: MODAL_EASE }}
            className="w-full max-w-[440px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-semibold">Share Answer</h3>
              <button type="button" onClick={onClose} aria-label="Close" className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[13px] text-[var(--pplx-ink-secondary)] line-clamp-2">
              {message.query}
            </p>

            <div className="space-y-2.5">
              {user?.provider === 'google' && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handlePublishSnapshot}
                  className="w-full h-10 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13.5px] font-medium cursor-pointer"
                >
                  {loading ? 'Creating link…' : shareUrl ? 'Link copied!' : 'Create public snapshot link'}
                </button>
              )}

              {shareUrl && (
                <div className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-3 py-2 text-[12px] font-pplx-mono truncate">
                  {shareUrl}
                </div>
              )}

              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="w-full h-10 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)] hover:bg-[var(--pplx-surface-hover)] text-[13.5px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-[var(--pplx-accent)]" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied to clipboard' : 'Copy answer & sources as Markdown'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                    AI Architecture & Security Modal                        */
/* -------------------------------------------------------------------------- */

export function SecurityArchitectureModal({
  open,
  onClose,
  cluster,
  storage,
  hermesSubModel,
  onHermesModelChange,
  onClusterUpdated,
  onOpenMcpPluginsTab,
}: {
  open: boolean;
  onClose: () => void;
  cluster: HermesClusterStatus | null;
  storage: StorageQuotaStatus | null;
  hermesSubModel?: string;
  onHermesModelChange?: (modelId: string) => Promise<void> | void;
  onClusterUpdated?: (cluster: HermesClusterStatus) => void;
  onOpenMcpPluginsTab?: () => void;
}) {
  const [tab, setTab] = useState<'pipeline' | 'security'>('pipeline');
  const [selectedHermesModel, setSelectedHermesModel] = useState(
    hermesSubModel || cluster?.activeHermesModel || 'deepseek-v4.1-flash'
  );
  const [switchingModel, setSwitchingModel] = useState(false);
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [bridgeSecret, setBridgeSecret] = useState('');
  const [connectingBridge, setConnectingBridge] = useState(false);
  const [bridgeStatusMsg, setBridgeStatusMsg] = useState<string | null>(null);
  const [copiedSsh, setCopiedSsh] = useState(false);

  useEffect(() => {
    setSelectedHermesModel(hermesSubModel || cluster?.activeHermesModel || 'deepseek-v4.1-flash');
  }, [hermesSubModel, cluster?.activeHermesModel, open]);

  const sshCommand =
    cluster?.nodes?.[0]?.sshHint ||
    'ssh -p 2222 ibssh_rzfh43jt57ui7v47hvye5xh62y@ssh.instabox.sh';

  const handleApplyHermesModel = async (nextId: string) => {
    setSelectedHermesModel(nextId);
    setSwitchingModel(true);
    try {
      if (onHermesModelChange) {
        await onHermesModelChange(nextId);
      } else {
        await fetch('/api/hermes/model', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelId: nextId }),
        });
      }
      setBridgeStatusMsg(`Model Hermes aktif diubah ke ${nextId}`);
    } catch {
      setBridgeStatusMsg('Gagal mengganti model Hermes.');
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleConnectBridge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bridgeUrl.trim()) return;
    setConnectingBridge(true);
    setBridgeStatusMsg(null);
    try {
      const res = await fetch('/api/hermes/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bridgeUrl: bridgeUrl.trim(), secret: bridgeSecret.trim() || undefined }),
      });
      const data = (await res.json()) as {
        error?: string;
        node?: { reachable?: boolean; hermesStatus?: string };
        cluster?: HermesClusterStatus;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menghubungkan InstaBox bridge.');
      }
      if (data.cluster) {
        onClusterUpdated?.(data.cluster);
      }
      setBridgeStatusMsg(
        data.node?.reachable
          ? `Terhubung: ${data.node.hermesStatus || 'Hermes Online'}`
          : `Tersimpan (${data.node?.hermesStatus || 'menunggu bridge online'})`
      );
    } catch (err) {
      setBridgeStatusMsg(err instanceof Error ? err.message : 'Gagal menghubungkan bridge.');
    } finally {
      setConnectingBridge(false);
    }
  };

  const pipelineStages = [
    {
      step: '01',
      title: 'Query Classifier & Connector Routing',
      detail:
        'Detects Search vs Computer effort, @connector scope (Web, Academic, Finance, Code, NEJM, BMJ, RSC), slash commands (/diagram, /deep), and project instructions.',
    },
    {
      step: '02',
      title: 'Multi-Provider Inference (Bansos.Gratis · Dahl · MegaSeek · Gemini)',
      detail:
        'Routes requests across Bansos.Gratis (Claude Fable 5.2, GPT-6.2 Astra, GLM-5.4, Kimi K3.1 Pro, Qwen4 Max, DeepSeek V4.1 1017 with dual API key rotation), Dahl (GLM-5.3, DeepSeek V4, MiniMax M2.7), MegaSeek, and Gemini.',
    },
    {
      step: '03',
      title: 'InstaBox Hermes Node & Live Model Switching',
      detail:
        'Connects to your InstaBox SSH runtime (port 3100 bridge) so Hermes Agent can switch underlying inference models dynamically without downtime.',
    },
    {
      step: '04',
      title: 'Fast Auto-Failover Chain',
      detail:
        'Connect timeout (10s) and first-token guard (22s) skip sluggish upstreams and rotate across Bansos dual keys, Dahl, MegaSeek, and Gemini before failing over.',
    },
  ];

  const securityControls = [
    {
      title: 'Cryptographic Auth & Cloudflare Email OTP',
      detail:
        'Google OAuth (perfelynix.com / auth.perfelynix.com), 6-digit email verification OTP codes hashed in Cloudflare KV, and timing-safe HMAC-SHA256 HttpOnly cookies.',
    },
    {
      title: 'Per-User 512 MB Cloud Vault & Path Confinement',
      detail:
        'Every account receives an isolated server vault checked with strict path confinement and server-side quota enforcement.',
    },
    {
      title: 'SSRF & Outbound MCP Server Protection',
      detail:
        'Custom MCP endpoints, Hermes bridges, and webhooks are validated against private RFC1918 ranges, loopback addresses, and cloud metadata IPs.',
    },
    {
      title: 'Encrypted Secrets & XSS-Hardened Outputs',
      detail:
        'Provider API keys live solely in Cloudflare Worker secrets / server environment variables and never reach client JS; SVG diagrams strip unsafe tags and handlers.',
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="sec-arch-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="AI Architecture, Trust and Security"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[3px] p-4 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            key="sec-arch-panel"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18, ease: MODAL_EASE }}
            className="w-full max-w-[840px] max-h-[86vh] flex flex-col rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-2xl overflow-hidden my-auto"
          >
            {/* Header */}
            <div className="shrink-0 px-6 py-4 border-b border-[var(--pplx-border)] flex items-center justify-between gap-3 bg-[var(--pplx-bg)]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--pplx-ink)]">
                    perfelyniX&#39;s AI Architecture &amp; Hermes Node
                  </h2>
                  <p className="text-[12px] text-[var(--pplx-ink-secondary)]">
                    Bansos · Dahl · MegaSeek · Gemini multi-provider router &amp; InstaBox Hermes control
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close architecture modal"
                className="p-1.5 rounded-full hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="shrink-0 px-6 pt-3 pb-2 border-b border-[var(--pplx-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--pplx-surface)]">
              <div className="flex items-center gap-2">
                {(
                  [
                    { id: 'pipeline', label: 'Hermes & Providers', icon: Cpu },
                    { id: 'security', label: 'Trust & Security', icon: Lock },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--pplx-btn-dark)] text-white'
                          : 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              {onOpenMcpPluginsTab && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMcpPluginsTab();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[12px] font-medium text-[var(--pplx-ink)] cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                  <span>Manage MCP Plugins</span>
                </button>
              )}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 space-y-4">
              {tab === 'pipeline' && (
                <>
                  {/* Provider Health & Hermes Model Control */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] uppercase">
                          Hermes Dynamic Model
                        </span>
                        <span className="text-[11px] font-pplx-mono text-[#C96442]">
                          {switchingModel ? 'Menyimpan…' : 'Siap Pakai'}
                        </span>
                      </div>
                      <select
                        aria-label="Pilih model aktif Hermes"
                        value={selectedHermesModel}
                        disabled={switchingModel}
                        onChange={(e) => handleApplyHermesModel(e.target.value)}
                        className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] px-3 text-[13px] font-medium text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)] cursor-pointer"
                      >
                        {HERMES_SELECTABLE_MODELS.map((hm) => (
                          <option key={hm.id} value={hm.id}>
                            {hm.label} — {hm.providerLabel}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                        Pilih model yang dipakai Hermes Agent saat menjawab chat atau dieksekusi di node InstaBox.
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 space-y-2">
                      <div className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] uppercase">
                        Upstream Providers Status
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--pplx-ink-secondary)]">Bansos.Gratis</span>
                          <span className="font-pplx-mono text-emerald-700 dark:text-emerald-400">
                            {cluster?.bansosConfigured !== false ? '2 Keys' : 'Pending'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--pplx-ink-secondary)]">Dahl Inference</span>
                          <span className="font-pplx-mono text-emerald-700 dark:text-emerald-400">
                            {cluster?.dahlConfigured ? 'Active' : 'Ready'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--pplx-ink-secondary)]">MegaSeek</span>
                          <span className="font-pplx-mono text-emerald-700 dark:text-emerald-400">
                            {cluster?.megaseekConfigured ? 'Active' : 'Ready'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--pplx-ink-secondary)]">Cloud Vault</span>
                          <span className="font-pplx-mono text-[var(--pplx-ink)]">
                            {storage ? formatBytes(storage.usedBytes) : '512 MB'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* InstaBox Hermes SSH & Bridge Connection */}
                  <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                          InstaBox Hermes SSH Node
                        </div>
                        <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                          {cluster?.nodes?.[0]?.hermesStatus || 'Siap ditautkan ke bridge InstaBox port 3100'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(sshCommand);
                          setCopiedSsh(true);
                          window.setTimeout(() => setCopiedSsh(false), 1800);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[11.5px] font-pplx-mono text-[var(--pplx-ink)] cursor-pointer hover:bg-[var(--pplx-surface-soft)]"
                      >
                        {copiedSsh ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedSsh ? 'SSH Disalin' : 'Salin SSH'}</span>
                      </button>
                    </div>

                    <div className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-3 py-2 font-pplx-mono text-[11.5px] text-[var(--pplx-ink)] overflow-x-auto">
                      {sshCommand}
                    </div>

                    <form onSubmit={handleConnectBridge} className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-2">
                      <input
                        type="url"
                        value={bridgeUrl}
                        onChange={(e) => setBridgeUrl(e.target.value)}
                        placeholder="https://<instabox-host>:3100"
                        aria-label="InstaBox Bridge URL"
                        className="h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[12.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                      />
                      <input
                        type="password"
                        value={bridgeSecret}
                        onChange={(e) => setBridgeSecret(e.target.value)}
                        placeholder="Bridge secret (opsional)"
                        aria-label="Bridge Secret"
                        className="h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[12.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                      />
                      <button
                        type="submit"
                        disabled={connectingBridge || !bridgeUrl.trim()}
                        className="h-9 px-3.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium cursor-pointer disabled:opacity-45"
                      >
                        {connectingBridge ? 'Menguji…' : 'Hubungkan'}
                      </button>
                    </form>
                    {bridgeStatusMsg && (
                      <p className="text-[12px] text-[var(--pplx-accent)] font-medium">{bridgeStatusMsg}</p>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {pipelineStages.map((stage) => (
                      <div
                        key={stage.step}
                        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 flex items-start gap-3.5"
                      >
                        <span className="px-2 py-0.5 rounded bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] font-pplx-mono text-[11px] font-semibold shrink-0 mt-0.5">
                          {stage.step}
                        </span>
                        <div>
                          <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                            {stage.title}
                          </div>
                          <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1 leading-relaxed">
                            {stage.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {tab === 'security' && (
                <div className="space-y-3">
                  {securityControls.map((ctrl) => (
                    <div
                      key={ctrl.title}
                      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4"
                    >
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                        <ShieldCheck className="w-4 h-4 text-[var(--pplx-accent)] shrink-0" />
                        <span>{ctrl.title}</span>
                      </div>
                      <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                        {ctrl.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* -------------------------------------------------------------------------- */
/*                     Perplexity-Style All Settings Modal                     */
/* -------------------------------------------------------------------------- */

export type SettingsTabId = 'account' | 'preferences' | 'ai-profile' | 'privacy';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  user: PerplexityUser | null;
  settings: UserSettingsProfile;
  storage: StorageQuotaStatus | null;
  onClose: () => void;
  onSaveSettings: (next: UserSettingsProfile) => Promise<void> | void;
  onOpenPlans: () => void;
  onOpenSecurityArch: () => void;
  onOpenArtifacts: () => void;
  onSignOut: () => void;
  onDeleteAccount: () => Promise<void>;
}

export function SettingsModal({
  open,
  initialTab = 'account',
  user,
  settings,
  storage,
  onClose,
  onSaveSettings,
  onOpenPlans,
  onOpenSecurityArch,
  onOpenArtifacts,
  onSignOut,
  onDeleteAccount,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [draft, setDraft] = useState<UserSettingsProfile>(settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setDraft({
        ...settings,
        displayName: settings.displayName || user?.displayName || '',
      });
      setSavedNotice(false);
      setConfirmDelete(false);
    }
  }, [open, initialTab, settings, user]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(draft);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: SettingsTabId; label: string; icon: React.ReactNode }> = [
    { id: 'account', label: 'Account', icon: <UserCog className="w-4 h-4" /> },
    { id: 'preferences', label: 'Preferences', icon: <SlidersHorizontal className="w-4 h-4" /> },
    { id: 'ai-profile', label: 'AI Profile', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'privacy', label: 'Privacy & Vault', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  return (
    <AnimatePresence>
      {open && user && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Account and Workspace Settings"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18, ease: MODAL_EASE }}
            className="w-full max-w-[820px] max-h-[88dvh] flex flex-col rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--pplx-border)]">
              <div>
                <h2 className="text-[16.5px] font-semibold text-[var(--pplx-ink)]">
                  Settings &amp; Profile
                </h2>
                <p className="text-[12px] text-[var(--pplx-ink-secondary)]">
                  Manage your account, appearance, AI personalization, and 512 MB Cloud vault.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="p-1.5 rounded-lg text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body: Left Rail + Right Content */}
            <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
              {/* Navigation Rail */}
              <nav
                aria-label="Settings sections"
                className="shrink-0 md:w-52 border-b md:border-b-0 md:border-r border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-2.5 flex md:flex-col gap-1 overflow-x-auto"
              >
                {tabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                      tab === item.id
                        ? 'bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-2xs border border-[var(--pplx-border)]'
                        : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
                    }`}
                  >
                    <span className={tab === item.id ? 'text-[var(--pplx-accent)]' : ''}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>

              {/* Tab Panels */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5">
                {tab === 'account' && (
                  <div className="space-y-5">
                    <div className="flex items-center gap-3.5 pb-4 border-b border-[var(--pplx-border)]">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={draft.displayName || user.displayName}
                          className="w-12 h-12 rounded-full object-cover shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="w-12 h-12 rounded-full bg-[var(--pplx-accent)] text-white text-[18px] font-semibold flex items-center justify-center shrink-0">
                          {(draft.displayName || user.displayName).charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-semibold text-[var(--pplx-ink)] truncate">
                          {draft.displayName || user.displayName}
                        </div>
                        <div className="text-[12.5px] text-[var(--pplx-ink-secondary)] truncate">
                          {user.email} · Signed in via {user.provider === 'google' ? 'Google' : 'Email'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <label className="block space-y-1">
                        <span className="text-[12px] font-medium text-[var(--pplx-ink-secondary)]">
                          Full Name / Display Name
                        </span>
                        <input
                          type="text"
                          value={draft.displayName}
                          onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                          placeholder="Your name"
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13.5px] text-[var(--pplx-ink)]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[12px] font-medium text-[var(--pplx-ink-secondary)]">
                          Username Handle
                        </span>
                        <input
                          type="text"
                          value={draft.username}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              username: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''),
                            })
                          }
                          placeholder="username"
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 font-pplx-mono text-[13px] text-[var(--pplx-ink)]"
                        />
                      </label>
                    </div>

                    {/* Subscription Tier Card */}
                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <CreditCard className="w-4 h-4 text-[var(--pplx-accent)]" />
                          <span className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                            perfelyniX&#39;s {user.plan.toUpperCase()} Plan
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">
                          {user.plan === 'free'
                            ? '512 MB Cloud Artifacts Vault · GLM-5.3-Flash + Auto-Fallback + Web Scrape Media'
                            : user.plan === 'pro'
                            ? '5 GB Cloud Vault · Priority Reasoning · Custom MCP Tools'
                            : '50 GB Cloud Vault · Priority MCP & Multi-Model Council'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPlans();
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium cursor-pointer"
                      >
                        Manage Plan
                      </button>
                    </div>

                    {/* Session & Danger Zone */}
                    <div className="pt-2 border-t border-[var(--pplx-border)] space-y-3">
                      <div className="text-[12.5px] font-semibold text-[var(--pplx-ink)]">
                        Session &amp; Account Actions
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSignOut();
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[13px] font-medium text-[var(--pplx-ink)] cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign out of session</span>
                        </button>

                        {!confirmDelete ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 text-[13px] font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete account &amp; Cloud vault</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-1.5">
                            <span className="text-[12px] text-red-800 font-medium">
                              Permanently erase Cloud vault?
                            </span>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={async () => {
                                setDeleting(true);
                                try {
                                  await onDeleteAccount();
                                  onClose();
                                } finally {
                                  setDeleting(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[12px] font-medium cursor-pointer disabled:opacity-50"
                            >
                              {deleting ? 'Deleting…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(false)}
                              className="px-2 py-1 text-[12px] text-[var(--pplx-ink-secondary)] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {tab === 'preferences' && (
                  <div className="space-y-5">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--pplx-ink)] mb-2">
                        Appearance Theme
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        {(
                          [
                            { id: 'system', label: 'System', icon: <Laptop className="w-4 h-4" /> },
                            { id: 'light', label: 'Light', icon: <Sun className="w-4 h-4" /> },
                            { id: 'dark', label: 'Dark', icon: <Moon className="w-4 h-4" /> },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDraft({ ...draft, theme: opt.id })}
                            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-[13px] font-medium cursor-pointer transition-colors ${
                              draft.theme === opt.id
                                ? 'border-[var(--pplx-accent)] bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)]'
                                : 'border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
                            }`}
                          >
                            {opt.icon}
                            <span>{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <label className="block space-y-1">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                          Preferred AI Response Language
                        </span>
                        <select
                          value={draft.language}
                          onChange={(e) => setDraft({ ...draft, language: e.target.value })}
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                        >
                          <option value="Auto">Auto (Match User Prompt)</option>
                          <option value="Indonesian">Bahasa Indonesia</option>
                          <option value="English">English</option>
                          <option value="Japanese">日本語 (Japanese)</option>
                          <option value="Español">Español</option>
                          <option value="Deutsch">Deutsch</option>
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                          Default Answer Typography
                        </span>
                        <select
                          value={draft.answerFont}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              answerFont: e.target.value as 'sans' | 'serif',
                            })
                          }
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                        >
                          <option value="sans">Modern Sans (Plus Jakarta)</option>
                          <option value="serif">Editorial Serif (Instrument Serif)</option>
                        </select>
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                        Default Hermes Media Pipeline (called automatically inside chat)
                      </span>
                      <select
                        value={draft.defaultMediaEngine}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            defaultMediaEngine: e.target
                              .value as UserSettingsProfile['defaultMediaEngine'],
                          })
                        }
                        className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                      >
                        <option value="scrape-flux">Web Image Scrape Engine (Keyless Recommended)</option>
                        <option value="g-biglove-xl">G-BigLove Photorealistic Lighting Scrape</option>
                        <option value="upsampler-ltx-2.5">Upsampler &amp; Open Web Video Scrape</option>
                      </select>
                    </label>

                    <div className="space-y-2.5 pt-2 border-t border-[var(--pplx-border)]">
                      <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                            Autocomplete &amp; @Connector Suggestions
                          </div>
                          <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                            Show slash commands and live source suggestions while typing.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={draft.autosuggest}
                          onChange={(e) => setDraft({ ...draft, autosuggest: e.target.checked })}
                          className="w-4 h-4 accent-[#C96442]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                            Keyboard Shortcut Hints
                          </div>
                          <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                            Display ⌘K, ⌘I, and ⌘B shortcuts in menus and tooltips.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={draft.showShortcutHints}
                          onChange={(e) =>
                            setDraft({ ...draft, showShortcutHints: e.target.checked })
                          }
                          className="w-4 h-4 accent-[#C96442]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                            Completion Sound Notification
                          </div>
                          <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                            Play a subtle chime when perfelyniX&#39;s finishes an answer or deliverable.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={draft.notificationSoundEnabled !== false}
                          onChange={(e) =>
                            setDraft({ ...draft, notificationSoundEnabled: e.target.checked })
                          }
                          className="w-4 h-4 accent-[#C96442]"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {tab === 'ai-profile' && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-3.5 text-[12.5px] text-[var(--pplx-ink-secondary)]">
                      Perplexity-style <strong className="text-[var(--pplx-ink)]">AI Profile</strong>{' '}
                      tailors how <strong className="text-[var(--pplx-ink)]">perfelyniX&#39;s</strong>{' '}
                      formats answers, chooses depth, and collaborates with your Hermes Agent.
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                        Introduce Yourself (Role, Expertise, Context)
                      </span>
                      <textarea
                        value={draft.aiBio}
                        onChange={(e) => setDraft({ ...draft, aiBio: e.target.value })}
                        rows={2}
                        placeholder="e.g., Full-stack TypeScript engineer & product designer building web apps..."
                        className="w-full rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 py-2 text-[13px] text-[var(--pplx-ink)] resize-none"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <label className="block space-y-1">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                          Communication Tone
                        </span>
                        <select
                          value={draft.aiTone}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              aiTone: e.target.value as UserSettingsProfile['aiTone'],
                            })
                          }
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                        >
                          <option value="balanced">Balanced &amp; Clear</option>
                          <option value="concise">Direct &amp; Concise</option>
                          <option value="technical">Deep Technical / Engineering</option>
                          <option value="casual">Friendly &amp; Conversational</option>
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                          Preferred Formatting
                        </span>
                        <select
                          value={draft.aiFormatting}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              aiFormatting: e.target.value as UserSettingsProfile['aiFormatting'],
                            })
                          }
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                        >
                          <option value="auto">Adaptive (Auto)</option>
                          <option value="bullets">Executive Bullet Points</option>
                          <option value="paragraphs">Structured Narrative Paragraphs</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <label className="block space-y-1">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                          Interests &amp; Focus Areas
                        </span>
                        <input
                          type="text"
                          value={draft.aiInterests}
                          onChange={(e) => setDraft({ ...draft, aiInterests: e.target.value })}
                          placeholder="AI systems, cloud infra, macro markets..."
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                          Location / Region Context
                        </span>
                        <input
                          type="text"
                          value={draft.aiLocation}
                          onChange={(e) => setDraft({ ...draft, aiLocation: e.target.value })}
                          placeholder="e.g., Jakarta, Indonesia (WIB)"
                          className="w-full h-9 rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
                        Custom Instructions
                      </span>
                      <textarea
                        value={draft.aiCustomInstructions}
                        onChange={(e) =>
                          setDraft({ ...draft, aiCustomInstructions: e.target.value })
                        }
                        rows={3}
                        placeholder="Optional persistent rules (e.g., always provide runnable TypeScript examples, highlight security trade-offs...)"
                        className="w-full rounded-xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 py-2 text-[13px] text-[var(--pplx-ink)] resize-none"
                      />
                    </label>
                  </div>
                )}

                {tab === 'privacy' && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 space-y-2.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-semibold text-[var(--pplx-ink)] flex items-center gap-2">
                          <HardDrive className="w-4 h-4 text-[var(--pplx-accent)]" />
                          <span>Cloud Artifacts Storage Vault</span>
                        </span>
                        <span className="font-pplx-mono text-[12px] text-[var(--pplx-ink-secondary)]">
                          {storage
                            ? `${formatBytes(storage.usedBytes)} / ${formatBytes(storage.quotaBytes)}`
                            : '0 B / 512.0 MB'}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[var(--pplx-surface-soft)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--pplx-accent)] transition-all"
                          style={{ width: `${Math.min(100, storage?.percentUsed || 0)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                          {storage?.artifactsCount || 0} artifacts stored · Isolated per user workspace
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenArtifacts();
                          }}
                          className="text-[12px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
                        >
                          Manage Artifacts →
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-3.5 cursor-pointer">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                            AI Data Retention
                          </div>
                          <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                            Keep thread history synchronized inside your isolated Cloud user workspace.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={draft.dataRetention}
                          onChange={(e) => setDraft({ ...draft, dataRetention: e.target.checked })}
                          className="w-4 h-4 accent-[#C96442]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-3.5 cursor-pointer">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                            Opt out of AI training usage
                          </div>
                          <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                            Never use your queries or attached .txt documents to improve upstream models.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={draft.aiTrainingOptOut}
                          onChange={(e) =>
                            setDraft({ ...draft, aiTrainingOptOut: e.target.checked })
                          }
                          className="w-4 h-4 accent-[#C96442]"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSecurityArch();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[12.5px] font-medium cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                        <span>Anti-Jailbreak &amp; AI Architecture</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
              <span className="text-[12px] text-[var(--pplx-ink-secondary)]">
                {savedNotice ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <Check className="w-3.5 h-3.5" />
                    Settings saved to Cloud Vault
                  </span>
                ) : (
                  'Changes apply immediately to new perfelyniX’s & Hermes responses.'
                )}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[13px] font-medium hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="px-4 py-1.5 rounded-xl bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

