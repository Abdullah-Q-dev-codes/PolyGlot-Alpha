import React, { useState } from 'react';
import { signInWithPopup, type User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  Sparkles,
  ScanText,
  Languages,
  Flame,
  History,
  ShieldCheck,
  Loader2,
  AlertCircle,
} from 'lucide-react';

interface LoginScreenProps {
  onLoginSuccess?: (user: User) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setErrorMsg('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result?.user && onLoginSuccess) {
        onLoginSuccess(result.user);
      }
    } catch (err: any) {
      const code = err?.code ? String(err.code) : '';
      const rawMessage = err?.message ? String(err.message) : String(err || 'Unknown sign-in error.');
      const combined = code ? `${code}: ${rawMessage}` : rawMessage;

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg(`Sign-in canceled (${combined})`);
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(`Browser blocked the Google pop-up. Allow pop-ups and try again. (${combined})`);
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `This domain (${window.location.hostname}) is not authorized in Firebase Auth. Add it under Firebase Console → Authentication → Settings → Authorized domains. (${combined})`
        );
      } else {
        setErrorMsg(combined);
      }
      console.error('Google Sign-In failed:', err);
    } finally {
      setIsSigningIn(false);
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
          <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Google Sign-In Button */}
        <button
          id="google-signin-btn"
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSigningIn}
          className="w-full py-3.5 px-5 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.99] text-slate-900 font-semibold text-sm flex items-center justify-center gap-3 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
        >
          {isSigningIn ? (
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

        {/* Privacy note */}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 text-center">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Your history and streak are securely tied to your private account.</span>
        </div>
      </div>
    </div>
  );
};
