import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  PenTool,
  Calculator,
  ScanText,
  Languages,
  Mic,
  History,
  Sparkles,
  LogOut,
  Flame,
} from 'lucide-react';

export type TabId = 'tab1' | 'tab2' | 'tab3' | 'tab4' | 'tabVoice' | 'tab5';

interface HeaderProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  user: User;
  streak: number;
  historyCount?: number;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onTabChange,
  user,
  streak,
  historyCount = 0,
  onLogout,
}) => {
  const [imgError, setImgError] = useState(false);

  const tabs = [
    {
      id: 'tab1' as TabId,
      label: 'TAB 1: Draw',
      sublabel: 'EMNIST Pattern AI',
      icon: PenTool,
    },
    {
      id: 'tab2' as TabId,
      label: 'TAB 2: Math Solver',
      sublabel: '10th/12th TN & AI',
      icon: Calculator,
    },
    {
      id: 'tab3' as TabId,
      label: 'TAB 3: Vision OCR',
      sublabel: 'Camera & Explainer',
      icon: ScanText,
    },
    {
      id: 'tab4' as TabId,
      label: 'TAB 4: Translator',
      sublabel: '+ Romanization',
      icon: Languages,
    },
    {
      id: 'tabVoice' as TabId,
      label: 'TAB 5: Voice Studio',
      sublabel: 'Voice ↔ Text',
      icon: Mic,
    },
    {
      id: 'tab5' as TabId,
      label: 'TAB 6: History',
      sublabel: historyCount > 0 ? `${historyCount} Saved` : 'Cloud Saved',
      icon: History,
    },
  ];

  const displayName = user.displayName || user.email?.split('@')[0] || 'User';
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-50 w-full glass-panel border-b border-white/10 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 pt-3 pb-2 flex flex-col items-center">
        {/* Top Bar: User Streak / Logo / Profile & Logout */}
        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4">
          {/* Logo and Title */}
          <div className="flex items-center gap-2.5">
            <div className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-cyan-500 via-indigo-500 to-purple-600 p-0.5 shadow-lg shadow-cyan-500/20 flex items-center justify-center shrink-0">
              <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <span className="font-mono font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-indigo-400 text-lg sm:text-xl tracking-tighter">
                  α
                </span>
              </div>
              <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-cyan-400 flex items-center justify-center border-2 border-slate-950">
                <Sparkles className="w-2 h-2 sm:w-2.5 sm:h-2.5 text-slate-950" />
              </div>
            </div>

            <div className="flex flex-col text-left">
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white font-sans leading-tight">
                  PolyGlot Alpha
                </h1>
                <span className="hidden xs:inline-flex text-[10px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-gradient-to-r from-cyan-500/20 to-purple-500/20 text-cyan-300 border border-cyan-400/30">
                  AML Vision
                </span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono tracking-wide hidden sm:block">
                AI Vision Translator & Pattern Recognition System
              </span>
            </div>
          </div>

          {/* Streak + User Profile + Logout */}
          <div className="flex items-center flex-wrap justify-center sm:justify-end gap-2">
            {/* Daily Streak Badge */}
            <div
              id="daily-streak-badge"
              title="Use PolyGlot Alpha daily to keep your streak alive!"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                streak > 0
                  ? 'bg-amber-500/15 border-amber-400/40 text-amber-200 shadow-sm shadow-amber-500/10'
                  : 'bg-slate-900/70 border-slate-700/80 text-slate-300'
              }`}
            >
              <Flame
                className={`w-3.5 h-3.5 ${
                  streak > 0 ? 'text-amber-400 fill-amber-400/30' : 'text-slate-500'
                }`}
              />
              <span className="whitespace-nowrap">
                {streak} Day Streak
              </span>
            </div>

            {/* User Avatar & Name */}
            <div className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl bg-slate-900/80 border border-slate-700/70">
              {user.photoURL && !imgError ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-6 h-6 sm:w-7 sm:h-7 rounded-full object-cover border border-cyan-400/40"
                />
              ) : (
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gradient-to-br from-cyan-500 to-indigo-600 text-slate-950 font-bold text-xs flex items-center justify-center">
                  {initial}
                </div>
              )}
              <span className="text-xs font-medium text-slate-200 max-w-[110px] sm:max-w-[150px] truncate">
                {displayName}
              </span>
            </div>

            {/* Logout Button */}
            <button
              id="btn-logout"
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/80 hover:bg-rose-500/20 border border-slate-700/80 hover:border-rose-400/40 text-slate-300 hover:text-rose-200 text-xs font-medium transition-colors cursor-pointer"
              title="Log out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <nav className="w-full max-w-6xl mt-3 px-0.5" aria-label="Main Navigation">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 p-1.5 rounded-2xl bg-slate-950/80 border border-slate-800 shadow-inner">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`nav-${tab.id}`}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`relative flex items-center gap-2 px-2.5 py-2 rounded-xl transition-all duration-200 cursor-pointer text-left ${
                    isActive
                      ? 'bg-gradient-to-r from-cyan-950/80 to-indigo-950/80 text-white border border-cyan-500/40 shadow-md shadow-cyan-950/50'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 border border-transparent'
                  }`}
                >
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      isActive
                        ? 'bg-cyan-500 text-slate-950 shadow-sm'
                        : 'bg-slate-800/80 text-slate-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </div>

                  <div className="flex flex-col min-w-0">
                    <span className="text-[11px] sm:text-xs font-semibold truncate leading-tight">
                      {tab.label}
                    </span>
                    <span className="text-[10px] text-slate-400 truncate font-mono">
                      {tab.sublabel}
                    </span>
                  </div>

                  {isActive && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-8 h-1 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </header>
  );
};
