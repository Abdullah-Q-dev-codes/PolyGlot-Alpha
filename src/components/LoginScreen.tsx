import React, { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth, formatAuthError, googleProvider } from '../firebase';
import {
  Sparkles,
  ScanText,
  Languages,
  Flame,
  History,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Mail,
  Lock,
  User as UserIcon,
} from 'lucide-react';

interface LoginScreenProps {
  initialError?: string;
  onClearError?: () => void;
}

type AuthMode = 'login' | 'signup';

export const LoginScreen: React.FC<LoginScreenProps> = ({
  initialError = '',
  onClearError,
}) => {
  const isNative = Capacitor.isNativePlatform();

  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialError);

  useEffect(() => {
    setErrorMsg(initialError);
  }, [initialError]);

  const handleGoogleSignIn = async () => {
    setIsSubmitting(true);
    setErrorMsg('');
    onClearError?.();

    try {
      await signInWithPopup(auth, googleProvider);
      // Auth state transition is handled solely by onAuthStateChanged in App.tsx.
    } catch (err: unknown) {
      const formatted = formatAuthError(err);
      console.error('Google Sign-In popup failed:', formatted.code, err);
      setErrorMsg(formatted.display);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedName = displayName.trim();

    setErrorMsg('');
    onClearError?.();

    if (!trimmedEmail) {
      setErrorMsg('[validation/email-required] Please enter your email address.');
      return;
    }
    if (!password) {
      setErrorMsg('[validation/password-required] Please enter your password.');
      return;
    }
    if (authMode === 'signup' && password.length < 6) {
      setErrorMsg('[auth/weak-password] Password must be at least 6 characters long.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (authMode === 'signup') {
        const credential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (trimmedName) {
          try {
            await updateProfile(credential.user, { displayName: trimmedName });
          } catch (profileErr) {
            console.warn('Unable to set display name during sign-up:', profileErr);
          }
        }
        try {
          await sendEmailVerification(credential.user);
        } catch (verifyErr) {
          console.warn('Verification email could not be sent right now:', verifyErr);
        }
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
      // Auth state transition is handled solely by onAuthStateChanged in App.tsx.
    } catch (err: unknown) {
      const formatted = formatAuthError(err);
      console.error(`Email ${authMode} failed:`, formatted.code, err);
      setErrorMsg(formatted.display);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      {/* Ambient glows */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-40 left-1/4 w-[480px] h-[480px] bg-cyan-600/15 rounded-full blur-[120px]" />
        <div className="absolute top-1/3 right-1/4 w-[420px] h-[420px] bg-indigo-600/15 rounded-full blur-[140px]" />
        <div className="absolute -bottom-40 left-1/3 w-[520px] h-[520px] bg-purple-700/15 rounded-full blur-[150px]" />
      </div>

      <div className="relative z-10 w-full max-w-md glass-panel-glow rounded-3xl p-6 sm:p-8 space-y-6 border border-cyan-500/25">
        {/* Brand mark */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-tr from-cyan-500 via-indigo-500 to-purple-600 p-0.5 shadow-xl shadow-cyan-500/25">
            <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center">
              <span className="font-mono font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-indigo-400 text-3xl">
                α
              </span>
            </div>
            <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-cyan-400 flex items-center justify-center border-2 border-slate-950">
              <Sparkles className="w-3 h-3 text-slate-950" />
            </div>
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              PolyGlot Alpha
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              AI Vision Translator, Camera OCR &amp; Daily Learning Tracker
            </p>
          </div>
        </div>

        {/* Highlights */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
            <ScanText className="w-4 h-4 text-cyan-400" />
            <div className="font-semibold text-white">Camera &amp; Text</div>
            <div className="text-[11px] text-slate-400">Instant OCR &amp; explanation</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
            <Languages className="w-4 h-4 text-indigo-400" />
            <div className="font-semibold text-white">10 Languages</div>
            <div className="text-[11px] text-slate-400">With audio &amp; Romaji</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
            <History className="w-4 h-4 text-purple-400" />
            <div className="font-semibold text-white">Cloud History</div>
            <div className="text-[11px] text-slate-400">Saved privately per user</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
            <Flame className="w-4 h-4 text-amber-400" />
            <div className="font-semibold text-white">Daily Streak</div>
            <div className="text-[11px] text-slate-400">Build your habit daily</div>
          </div>
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-950/60 border border-rose-700/70 text-xs text-rose-100 flex items-start gap-2 break-words"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
        )}

        {isNative ? (
          /* Native Capacitor WebView: Email & Password Sign-In / Sign-Up */
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900/80 border border-slate-800 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setErrorMsg('');
                  onClearError?.();
                }}
                className={`py-2 rounded-lg transition-colors cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setErrorMsg('');
                  onClearError?.();
                }}
                className={`py-2 rounded-lg transition-colors cursor-pointer ${
                  authMode === 'signup'
                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-3" noValidate>
              {authMode === 'signup' && (
                <div className="space-y-1">
                  <label htmlFor="auth-name" className="text-[11px] font-medium text-slate-300">
                    Name (optional)
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder-slate-500"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="auth-email" className="text-[11px] font-medium text-slate-300">
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder-slate-500"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-password" className="text-[11px] font-medium text-slate-300">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Your password'}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder-slate-500"
                    required
                  />
                </div>
              </div>

              <button
                id="email-auth-submit-btn"
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 active:scale-[0.99] text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{authMode === 'signup' ? 'Creating account...' : 'Logging in...'}</span>
                  </>
                ) : (
                  <span>{authMode === 'signup' ? 'Create Account' : 'Log In with Email'}</span>
                )}
              </button>
            </form>
          </div>
        ) : (
          /* Web: Google Popup Sign-In */
          <button
            id="google-signin-btn"
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isSubmitting}
            className="w-full py-3.5 px-5 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.99] text-slate-900 font-semibold text-sm flex items-center justify-center gap-3 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin text-slate-700" />
                <span>Signing in with Google...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>
        )}

        {/* Privacy note */}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 text-center">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Your history and streak are securely tied to your private account.</span>
        </div>
      </div>
    </div>
  );
};
