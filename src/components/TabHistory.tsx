import React, { useMemo, useState } from 'react';
import { SUPPORTED_LANGUAGES } from '../services/translatorService';
import {
  HistorySourceType,
  TranslationHistoryDoc,
} from '../services/firestoreService';
import {
  History,
  Trash2,
  Search,
  Languages,
  Camera,
  PenTool,
  Calculator,
  ArrowRight,
  RotateCcw,
  Loader2,
  Flame,
  AlertCircle,
} from 'lucide-react';

interface TabHistoryProps {
  items: TranslationHistoryDoc[];
  isLoading: boolean;
  errorMsg?: string;
  streak: number;
  longestStreak: number;
  totalTranslations: number;
  onDeleteItem: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onRetranslate: (item: TranslationHistoryDoc) => void;
}

const SOURCE_META: Record<
  HistorySourceType,
  { label: string; badgeClass: string; Icon: React.FC<{ className?: string }> }
> = {
  text: {
    label: 'Text',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    Icon: Languages,
  },
  camera: {
    label: 'Camera / OCR',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    Icon: Camera,
  },
  drawing: {
    label: 'Drawing',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Icon: PenTool,
  },
  math: {
    label: 'Math',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Icon: Calculator,
  },
};

function getLanguageLabel(code: string): string {
  if (!code || code === 'auto') return 'Auto';
  const found = SUPPORTED_LANGUAGES.find(
    (l) => l.code.toLowerCase() === code.toLowerCase()
  );
  return found ? found.name : code.toUpperCase();
}

function formatTimestamp(ts: TranslationHistoryDoc['timestamp']): string {
  if (!ts) return 'Just now';
  try {
    const date = ts.toDate();
    return date.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently';
  }
}

export const TabHistory: React.FC<TabHistoryProps> = ({
  items,
  isLoading,
  errorMsg,
  streak,
  longestStreak,
  totalTranslations,
  onDeleteItem,
  onClearAll,
  onRetranslate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | HistorySourceType>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const sourceMatch =
        sourceFilter === 'all' || (item.sourceType || 'text') === sourceFilter;
      if (!sourceMatch) return false;
      if (!q) return true;
      return (
        item.originalText.toLowerCase().includes(q) ||
        item.translatedText.toLowerCase().includes(q) ||
        item.fromLanguage.toLowerCase().includes(q) ||
        item.toLanguage.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, sourceFilter]);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await onDeleteItem(id);
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAllConfirmed = async () => {
    setIsClearingAll(true);
    try {
      await onClearAll();
      setConfirmClearAll(false);
    } finally {
      setIsClearingAll(false);
    }
  };

  return (
    <div id="tab-history" className="w-full max-w-6xl mx-auto space-y-5">
      {/* Top Stats Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between border border-amber-500/20">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Current Streak
            </div>
            <div className="text-2xl font-extrabold text-amber-300 mt-0.5 flex items-center gap-1.5">
              <span>🔥 {streak}</span>
              <span className="text-sm font-semibold text-slate-300">
                {streak === 1 ? 'Day' : 'Days'}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Flame className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between border border-cyan-500/20">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Best Streak
            </div>
            <div className="text-2xl font-extrabold text-cyan-300 mt-0.5">
              {longestStreak}{' '}
              <span className="text-sm font-semibold text-slate-300">
                {longestStreak === 1 ? 'Day' : 'Days'}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <History className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between border border-indigo-500/20">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Saved Translations
            </div>
            <div className="text-2xl font-extrabold text-indigo-300 mt-0.5">
              {Math.max(totalTranslations, items.length)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Languages className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Search, Filter & Clear Controls */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="history-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your saved translations..."
              className="w-full glass-input rounded-xl pl-10 pr-4 py-2 text-sm text-white placeholder-slate-500 outline-none"
            />
          </div>

          {items.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              {confirmClearAll ? (
                <>
                  <button
                    type="button"
                    disabled={isClearingAll}
                    onClick={handleClearAllConfirmed}
                    className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isClearingAll ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Confirm Delete All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  id="history-clear-all-btn"
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="px-3 py-2 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/50 text-rose-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Source filter buttons */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs font-mono">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'text', label: 'Text' },
              { id: 'camera', label: 'Camera / OCR' },
              { id: 'drawing', label: 'Drawing' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSourceFilter(f.id)}
              className={`px-3 py-1 rounded-lg border transition-colors cursor-pointer ${
                sourceFilter === f.id
                  ? 'bg-cyan-950 text-cyan-300 border-cyan-500/60 font-semibold'
                  : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-slate-400">
            Tap any entry to translate again
          </span>
        </div>
      </div>

      {/* Error banner */}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* History List */}
      {isLoading ? (
        <div className="glass-panel rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
          <span className="text-sm">Loading your saved translations...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center space-y-2">
          <History className="w-10 h-10 text-slate-600 mx-auto" />
          <h3 className="text-base font-semibold text-slate-200">
            {items.length === 0 ? 'No saved translations yet' : 'No matching history found'}
          </h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            {items.length === 0
              ? 'Every text translation and camera OCR scan you complete is saved automatically to your private cloud history.'
              : 'Try a different search phrase or filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const meta = SOURCE_META[item.sourceType || 'text'] || SOURCE_META.text;
            const SourceIcon = meta.Icon;
            const isDeleting = deletingId === item.id;

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onRetranslate(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onRetranslate(item);
                  }
                }}
                className="group glass-panel rounded-2xl p-4 space-y-3 border border-slate-800 hover:border-cyan-500/50 transition-all cursor-pointer text-left"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono ${meta.badgeClass}`}
                    >
                      <SourceIcon className="w-3 h-3" />
                      <span>{meta.label}</span>
                    </span>
                    <span className="text-[11px] font-mono text-slate-300 flex items-center gap-1">
                      <span>{getLanguageLabel(item.fromLanguage)}</span>
                      <ArrowRight className="w-3 h-3 text-slate-500" />
                      <span className="text-cyan-300">{getLanguageLabel(item.toLanguage)}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-slate-400">
                      {formatTimestamp(item.timestamp)}
                    </span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={(e) => handleDelete(e, item.id)}
                      title="Delete this translation"
                      className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-slate-800 hover:border-rose-700/60 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-sm text-slate-200 line-clamp-2 break-words">
                    {item.originalText}
                  </div>
                  <div className="text-sm font-semibold text-cyan-300 line-clamp-3 break-words">
                    {item.translatedText}
                  </div>
                  {item.pronunciation && (
                    <div className="text-xs font-mono text-indigo-300/90 line-clamp-1">
                      {item.pronunciation}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono text-slate-400 group-hover:text-cyan-300 transition-colors">
                  <span className="flex items-center gap-1">
                    <RotateCcw className="w-3 h-3" />
                    <span>Tap to translate again</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
