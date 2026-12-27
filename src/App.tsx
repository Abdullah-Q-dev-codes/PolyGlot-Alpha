/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, type User } from 'firebase/auth';
import { auth, formatAuthError } from './firebase';
import {
  deleteAllHistoryEntries,
  deleteHistoryEntry,
  saveTranslationToHistory,
  subscribeToUserHistory,
  syncUserProfileAndStreak,
  type HistorySourceType,
  type TranslationHistoryDoc,
  type UserProfileDoc,
} from './services/firestoreService';
import { SUPPORTED_LANGUAGES } from './services/translatorService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { Header, TabId } from './components/Header';
import { TabDrawRecognize } from './components/TabDrawRecognize';
import { TabMathSolver } from './components/TabMathSolver';
import { TabMultiLangOCR } from './components/TabMultiLangOCR';
import { TabTranslator } from './components/TabTranslator';
import { TabVoiceStudio } from './components/TabVoiceStudio';
import { TabHistory } from './components/TabHistory';
import { motion, AnimatePresence } from 'motion/react';
import { Loader2, AlertCircle, X } from 'lucide-react';

function PolyGlotApp() {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>('tab1');

  // History state from Firestore
  const [historyItems, setHistoryItems] = useState<TranslationHistoryDoc[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');

  // Cross-tab shared state
  const [tab1LastChar, setTab1LastChar] = useState('');
  const [tab3LastText, setTab3LastText] = useState('');
  const [translatorInitialText, setTranslatorInitialText] = useState('');
  const [translatorInitialFromLang, setTranslatorInitialFromLang] = useState('en');
  const [translatorInitialToLang, setTranslatorInitialToLang] = useState<string | undefined>(undefined);

  // Deduplicate profile sync per UID
  const syncedUidRef = useRef<string | null>(null);
  const [verifyingEmail, setVerifyingEmail] = useState(false);

  const extractReadableError = useCallback((err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : String(err || fallback);
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        const op = parsed.operationType ? `${parsed.operationType} ` : '';
        const target = parsed.path ? `(${parsed.path})` : '';
        return `Firestore ${op}error ${target}: ${parsed.error}`.replace(/\s+/g, ' ').trim();
      }
    } catch {
      // Not JSON-wrapped
    }
    return raw || fallback;
  }, []);

  // Safely sync Firestore user profile & daily streak WITHOUT ever signing out on failure
  const syncProfileOnce = useCallback(
    async (firebaseUser: User) => {
      if (syncedUidRef.current === firebaseUser.uid) return;
      syncedUidRef.current = firebaseUser.uid;
      try {
        const profile = await syncUserProfileAndStreak(firebaseUser);
        setUserProfile(profile);
        setSaveNotice('');
      } catch (err: unknown) {
        syncedUidRef.current = null; // allow retry on next session action
        const readable = extractReadableError(err, 'Unable to sync your profile and streak.');
        console.error('Failed to sync user profile & streak:', err);
        setSaveNotice(readable);
      }
    },
    [extractReadableError]
  );

  // Single source of truth: onAuthStateChanged controls both `user` and `authReady`.
  // Never render LoginScreen while auth state is still loading.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        if (!firebaseUser) {
          syncedUidRef.current = null;
          setUser(null);
          setUserProfile(null);
          setHistoryItems([]);
          setHistoryError('');
          setHistoryLoading(false);
          setAuthReady(true);
          return;
        }

        setUser(firebaseUser);
        setAuthError('');
        setAuthReady(true);

        if (firebaseUser.emailVerified) {
          void syncProfileOnce(firebaseUser);
        }
      },
      (err) => {
        const formatted = formatAuthError(err);
        console.error('onAuthStateChanged error:', formatted.code, err);
        setAuthError(formatted.display);
        setAuthReady(true);
      }
    );

    return () => unsubscribe();
  }, [syncProfileOnce]);

  const handleResendVerification = async () => {
    if (!user) return;
    setVerifyingEmail(true);
    try {
      await sendEmailVerification(user);
      setSaveNotice('Verification email sent. Check your inbox and spam folder, then tap Refresh Status.');
    } catch (err) {
      const formatted = formatAuthError(err);
      console.error('Resend verification error:', formatted.code, err);
      setSaveNotice(formatted.display);
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!user) return;
    setVerifyingEmail(true);
    try {
      await user.reload();
      await user.getIdToken(true);
      const refreshed = auth.currentUser;
      if (refreshed?.emailVerified) {
        setUser(refreshed);
        setSaveNotice('');
        void syncProfileOnce(refreshed);
      } else {
        setSaveNotice('Email is not verified yet. Open the verification link in your inbox, then try again.');
      }
    } catch (err) {
      const formatted = formatAuthError(err);
      console.error('Refresh verification error:', formatted.code, err);
      setSaveNotice(formatted.display);
    } finally {
      setVerifyingEmail(false);
    }
  };

  // Subscribe to the signed-in user's Firestore translation history
  useEffect(() => {
    if (!user) return;
    setHistoryLoading(true);
    setHistoryError('');

    const unsubscribe = subscribeToUserHistory(
      user.uid,
      (items) => {
        setHistoryItems(items);
        setHistoryLoading(false);
      },
      (err) => {
        setHistoryError(extractReadableError(err, 'Unable to load translation history.'));
        setHistoryLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user, extractReadableError]);

  // Helper to persist camera / text / drawing translations to Firestore
  const handleSaveHistory = useCallback(
    async (entry: {
      originalText: string;
      translatedText: string;
      fromLanguage: string;
      toLanguage: string;
      sourceType: HistorySourceType;
      pronunciation?: string;
    }) => {
      if (!user || !user.emailVerified) return;
      try {
        const savedId = await saveTranslationToHistory({
          userId: user.uid,
          ...entry,
        });
        if (savedId) {
          setUserProfile((prev) =>
            prev
              ? { ...prev, totalTranslations: (prev.totalTranslations || 0) + 1 }
              : prev
          );
          setSaveNotice('');
        }
      } catch (err: unknown) {
        console.error('Failed to save translation history:', err);
        setSaveNotice(extractReadableError(err, 'Translation could not be saved to cloud history.'));
      }
    },
    [user, extractReadableError]
  );

  const handleLogout = async () => {
    syncedUidRef.current = null;
    try {
      await signOut(auth);
      setUser(null);
      setUserProfile(null);
      setAuthError('');
      setActiveTab('tab1');
      setTranslatorInitialText('');
      setTranslatorInitialToLang(undefined);
      setSaveNotice('');
    } catch (err) {
      console.error('Logout error:', err);
      setSaveNotice(extractReadableError(err, 'Unable to sign out right now.'));
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    await deleteHistoryEntry(id);
  };

  const handleClearAllHistory = async () => {
    const ids = historyItems.map((item) => item.id);
    await deleteAllHistoryEntries(ids);
  };

  const handleRetranslate = (item: TranslationHistoryDoc) => {
    setTranslatorInitialText(item.originalText);

    const fromValid = SUPPORTED_LANGUAGES.some((l) => l.code === item.fromLanguage);
    setTranslatorInitialFromLang(fromValid ? item.fromLanguage : 'en');

    const toValid = SUPPORTED_LANGUAGES.some((l) => l.code === item.toLanguage);
    setTranslatorInitialToLang(toValid ? item.toLanguage : undefined);

    setActiveTab('tab4');
  };

  // Helper when user clicks "Send to Translator" in Tab 1, Tab 2, or Tab 3
  const handleSendToTranslator = (text: string, fromLangCode: string = 'en') => {
    setTranslatorInitialText(text);
    const valid = SUPPORTED_LANGUAGES.some((l) => l.code === fromLangCode);
    setTranslatorInitialFromLang(valid ? fromLangCode : 'en');
    setActiveTab('tab4');
  };

  const handleTab3AnalysisComplete = useCallback(
    (entry: {
      originalText: string;
      translatedText: string;
      fromLanguage: string;
      toLanguage: string;
    }) => {
      handleSaveHistory({
        ...entry,
        sourceType: 'camera',
      });
    },
    [handleSaveHistory]
  );

  const handleTab4TranslationComplete = useCallback(
    (entry: {
      originalText: string;
      translatedText: string;
      fromLanguage: string;
      toLanguage: string;
      pronunciation?: string;
      sourceType?: 'text' | 'drawing';
    }) => {
      handleSaveHistory({
        originalText: entry.originalText,
        translatedText: entry.translatedText,
        fromLanguage: entry.fromLanguage,
        toLanguage: entry.toLanguage,
        pronunciation: entry.pronunciation,
        sourceType: entry.sourceType || 'text',
      });
    },
    [handleSaveHistory]
  );

  // Loading state while checking auth session
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex flex-col items-center justify-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-500 via-indigo-500 to-purple-600 p-0.5 flex items-center justify-center shadow-lg shadow-cyan-500/20">
          <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center">
            <span className="font-mono font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-indigo-400 text-2xl">
              α
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading PolyGlot Alpha...</span>
        </div>
      </div>
    );
  }

  // Require authentication before accessing the app (only after initial auth check finishes)
  if (!user) {
    return (
      <LoginScreen
        initialError={authError}
        onClearError={() => setAuthError('')}
      />
    );
  }

  const currentStreak = userProfile?.streak ?? 0;
  const longestStreak = userProfile?.longestStreak ?? 0;
  const totalTranslations = Math.max(
    userProfile?.totalTranslations ?? 0,
    historyItems.length
  );

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex flex-col selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background ambient lighting glows */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-40 left-1/4 w-[500px] h-[500px] bg-cyan-600/10 rounded-full blur-[120px]" />
        <div className="absolute top-1/3 right-1/4 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[140px]" />
        <div className="absolute -bottom-40 left-1/3 w-[600px] h-[600px] bg-purple-700/10 rounded-full blur-[160px]" />
      </div>

      {/* Top Header with User Profile, Streak, Logout and 5 Tabs */}
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        user={user}
        streak={currentStreak}
        historyCount={historyItems.length}
        onLogout={handleLogout}
      />

      {/* Main Container */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-8">
        {!user.emailVerified && (
          <div className="max-w-6xl mx-auto mb-4 p-3 rounded-xl bg-cyan-950/50 border border-cyan-500/40 text-cyan-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-cyan-400" />
              <span>
                Please verify your email ({user.email}) to enable cloud history and daily streak sync.
              </span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={verifyingEmail}
                className="px-2.5 py-1 rounded-lg bg-slate-900 border border-cyan-500/40 text-cyan-200 hover:text-white cursor-pointer disabled:opacity-60"
              >
                Resend Email
              </button>
              <button
                type="button"
                onClick={handleRefreshVerification}
                disabled={verifyingEmail}
                className="px-2.5 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 cursor-pointer disabled:opacity-60"
              >
                Refresh Status
              </button>
            </div>
          </div>
        )}

        {saveNotice && (
          <div className="max-w-6xl mx-auto mb-4 p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>{saveNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setSaveNotice('')}
              className="text-amber-300 hover:text-white cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          {activeTab === 'tab1' && (
            <motion.div
              key="tab1"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TabDrawRecognize
                onSendToTranslator={(char) => {
                  setTab1LastChar(char);
                  handleSendToTranslator(char, 'en');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'tab2' && (
            <motion.div
              key="tab2"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TabMathSolver
                onSendToTranslator={(text) => {
                  handleSendToTranslator(text, 'en');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'tab3' && (
            <motion.div
              key="tab3"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TabMultiLangOCR
                onSendToTranslator={(text, langCode) => {
                  setTab3LastText(text);
                  handleSendToTranslator(text, langCode || 'en');
                }}
                onAnalysisComplete={handleTab3AnalysisComplete}
              />
            </motion.div>
          )}

          {activeTab === 'tab4' && (
            <motion.div
              key="tab4"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TabTranslator
                initialText={translatorInitialText}
                initialFromLang={translatorInitialFromLang}
                initialToLang={translatorInitialToLang}
                tab1LastChar={tab1LastChar}
                tab3LastText={tab3LastText}
                onTranslationComplete={handleTab4TranslationComplete}
              />
            </motion.div>
          )}

          {activeTab === 'tabVoice' && (
            <motion.div
              key="tabVoice"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TabVoiceStudio
                onSendToTranslator={(text, langCode) => {
                  handleSendToTranslator(text, langCode || 'en');
                }}
                onSaveHistory={handleTab4TranslationComplete}
              />
            </motion.div>
          )}

          {activeTab === 'tab5' && (
            <motion.div
              key="tab5"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TabHistory
                items={historyItems}
                isLoading={historyLoading}
                errorMsg={historyError}
                streak={currentStreak}
                longestStreak={longestStreak}
                totalTranslations={totalTranslations}
                onDeleteItem={handleDeleteHistoryItem}
                onClearAll={handleClearAllHistory}
                onRetranslate={handleRetranslate}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer with AML Architecture Notes */}
      <footer className="relative z-10 w-full border-t border-slate-800/80 bg-slate-950/60 backdrop-blur-md py-4 px-4 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-300">
              PolyGlot Alpha
            </span>
            <span>•</span>
            <span className="font-mono text-cyan-400">
              Applied Machine Learning (AML) Pattern Recognition
            </span>
          </div>

          <div className="flex items-center flex-wrap justify-center gap-3 text-[11px] font-mono text-slate-400">
            <span>Firebase Auth &amp; Firestore</span>
            <span>•</span>
            <span>Tesseract.js LSTM</span>
            <span>•</span>
            <span>math.js</span>
            <span>•</span>
            <span>MyMemory Cloud</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PolyGlotApp />
    </ErrorBoundary>
  );
}
