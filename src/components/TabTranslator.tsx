import React, { useState, useEffect } from 'react';
import { SUPPORTED_LANGUAGES, translateText } from '../services/translatorService';
import { TranslationResult } from '../types';
import {
  Languages,
  ArrowRightLeft,
  Volume2,
  Copy,
  Check,
  Sparkles,
  BookOpen,
  MessageSquareQuote,
  Loader2,
  Layers,
  HelpCircle,
} from 'lucide-react';

interface TabTranslatorProps {
  initialText?: string;
  initialFromLang?: string;
  initialToLang?: string;
  tab1LastChar?: string;
  tab3LastText?: string;
  onTranslationComplete?: (entry: {
    originalText: string;
    translatedText: string;
    fromLanguage: string;
    toLanguage: string;
    pronunciation?: string;
    sourceType?: 'text' | 'drawing';
  }) => void;
}

interface TranslationHistoryItem {
  id: string;
  from: string;
  to: string;
  original: string;
  translated: string;
  romanization?: string;
  timestamp: string;
}

export const TabTranslator: React.FC<TabTranslatorProps> = ({
  initialText = '',
  initialFromLang = 'en',
  initialToLang,
  tab1LastChar = '',
  tab3LastText = '',
  onTranslationComplete,
}) => {
  const [inputText, setInputText] = useState(initialText);
  const [fromLang, setFromLang] = useState(initialFromLang);
  const [toLang, setToLang] = useState(initialToLang || 'ja'); // Default translate to Japanese to show Romaji
  const [sourceType, setSourceType] = useState<'text' | 'drawing'>('text');
  const [tone, setTone] = useState<'formal' | 'casual' | 'academic'>('formal');
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [copiedOriginal, setCopiedOriginal] = useState(false);
  const [copiedTranslated, setCopiedTranslated] = useState(false);
  const [copiedPronunciation, setCopiedPronunciation] = useState(false);
  const [history, setHistory] = useState<TranslationHistoryItem[]>([]);

  // Sync if initialText / languages prop changes (e.g. from Tab 1, Tab 3, or History)
  useEffect(() => {
    if (initialText) {
      setInputText(initialText);
      setResult(null);
      setSourceType('text');
    }
  }, [initialText]);

  useEffect(() => {
    if (initialFromLang) {
      setFromLang(initialFromLang);
    }
  }, [initialFromLang]);

  useEffect(() => {
    if (initialToLang) {
      setToLang(initialToLang);
    }
  }, [initialToLang]);

  // Handle translation
  const handleTranslate = async () => {
    if (!inputText.trim()) return;
    setIsTranslating(true);
    try {
      const res = await translateText(inputText, fromLang, toLang, tone);
      setResult(res);

      if (res && res.translatedText) {
        setHistory((prev) => [
          {
            id: Date.now().toString(),
            from: fromLang,
            to: toLang,
            original: inputText,
            translated: res.translatedText,
            romanization: res.pronunciation,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          },
          ...prev.filter((p) => p.original !== inputText),
        ].slice(0, 6));

        if (onTranslationComplete) {
          onTranslationComplete({
            originalText: inputText,
            translatedText: res.translatedText,
            fromLanguage: fromLang,
            toLanguage: toLang,
            pronunciation: res.pronunciation,
            sourceType,
          });
        }
      }
    } catch (err) {
      console.error('Translation error:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  // Swap From and To languages
  const handleSwapLanguages = () => {
    const temp = fromLang;
    setFromLang(toLang);
    setToLang(temp);
    if (result && result.translatedText) {
      setInputText(result.translatedText);
      setResult(null);
    }
  };

  // Audio Speech Synthesis playback
  const handleSpeak = (text: string, langCode: string) => {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel(); // stop previous
    const utterance = new SpeechSynthesisUtterance(text);

    // Map langCode to speech synthesis BCP-47
    const speechLangMap: Record<string, string> = {
      en: 'en-US',
      ja: 'ja-JP',
      'zh-CN': 'zh-CN',
      ko: 'ko-KR',
      hi: 'hi-IN',
      tam: 'ta-IN',
      ar: 'ar-SA',
      es: 'es-ES',
      fr: 'fr-FR',
      de: 'de-DE',
    };

    utterance.lang = speechLangMap[langCode] || langCode;
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  };

  const copyToClipboard = (
    text: string,
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    navigator.clipboard.writeText(text);
    setter(true);
    setTimeout(() => setter(false), 2000);
  };

  const fromLangObj = SUPPORTED_LANGUAGES.find((l) => l.code === fromLang) || SUPPORTED_LANGUAGES[0];
  const toLangObj = SUPPORTED_LANGUAGES.find((l) => l.code === toLang) || SUPPORTED_LANGUAGES[1];

  return (
    <div id="tab-translator" className="w-full max-w-6xl mx-auto space-y-6">
      {/* Top Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl glass-card text-xs text-slate-300">
        <div className="flex items-center gap-2">
          <Languages className="w-4 h-4 text-cyan-400" />
          <span className="font-semibold text-cyan-300">
            Universal Vision Translator & Romanization:
          </span>
          <span className="text-slate-400">
            MyMemory Global Translation Cloud + Multi-Script Phonetic Romanizer
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
          <span className="px-2 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
            10 Script Engines
          </span>
        </div>
      </div>

      {/* Input & Control Panel */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        {/* Quick-Import from Tabs bar */}
        {(tab1LastChar || tab3LastText) && (
          <div className="flex items-center gap-2 flex-wrap pb-2 border-b border-slate-800 text-xs">
            <span className="text-slate-400 font-mono flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              <span>Quick Import:</span>
            </span>
            {tab1LastChar && (
              <button
                type="button"
                onClick={() => {
                  setInputText(tab1LastChar);
                  setSourceType('drawing');
                }}
                className="px-2.5 py-1 rounded-lg bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-800/60 text-cyan-300 font-mono text-xs cursor-pointer flex items-center gap-1"
              >
                <span>From Tab 1:</span>
                <strong className="text-white">"{tab1LastChar}"</strong>
              </button>
            )}
            {tab3LastText && (
              <button
                type="button"
                onClick={() => {
                  setInputText(tab3LastText);
                  setSourceType('text');
                }}
                className="px-2.5 py-1 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-800/60 text-indigo-300 font-mono text-xs cursor-pointer flex items-center gap-1"
              >
                <span>From Tab 3 OCR ({tab3LastText.slice(0, 16)}...)</span>
              </button>
            )}
          </div>
        )}

        {/* Language Selection Row */}
        <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-center">
          {/* From Language Dropdown */}
          <div className="md:col-span-5 space-y-1.5">
            <label
              htmlFor="from-lang-select"
              className="text-xs font-mono text-slate-400 block"
            >
              From Language
            </label>
            <select
              id="from-lang-select"
              value={fromLang}
              onChange={(e) => setFromLang(e.target.value)}
              className="w-full glass-input rounded-xl px-3.5 py-2.5 text-sm text-white font-medium bg-slate-900 border border-slate-700 outline-none cursor-pointer"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-slate-900 text-white">
                  {lang.name} — {lang.nativeName}
                </option>
              ))}
            </select>
          </div>

          {/* Swap Button */}
          <div className="md:col-span-1 flex justify-center pt-5">
            <button
              id="swap-languages-btn"
              type="button"
              onClick={handleSwapLanguages}
              title="Swap languages"
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-400 hover:text-white border border-slate-700 transition-colors cursor-pointer"
            >
              <ArrowRightLeft className="w-4 h-4" />
            </button>
          </div>

          {/* To Language Dropdown */}
          <div className="md:col-span-5 space-y-1.5">
            <label
              htmlFor="to-lang-select"
              className="text-xs font-mono text-slate-400 block"
            >
              To Language
            </label>
            <select
              id="to-lang-select"
              value={toLang}
              onChange={(e) => setToLang(e.target.value)}
              className="w-full glass-input rounded-xl px-3.5 py-2.5 text-sm text-white font-medium bg-slate-900 border border-slate-700 outline-none cursor-pointer"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-slate-900 text-white">
                  {lang.name} — {lang.nativeName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Input Textarea */}
        <div className="space-y-1.5">
          <label htmlFor="translator-input-text" className="text-xs font-mono text-slate-400 flex items-center justify-between">
            <span>Input Text to Translate:</span>
            <span className="text-[11px] text-slate-500">{inputText.length} characters</span>
          </label>
          <textarea
            id="translator-input-text"
            rows={3}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type, paste text, or use extracted text from Tab 1 & Tab 3..."
            className="w-full glass-input rounded-xl p-3.5 text-sm text-slate-100 placeholder-slate-500 leading-relaxed outline-none resize-none"
          />
        </div>

        {/* Translate Action Button & Tone Selector */}
        <div className="flex items-center justify-between gap-3 pt-2 flex-wrap">
          {/* Tone Selector */}
          <div className="flex items-center gap-1.5 text-xs font-mono">
            <span className="text-slate-400">Tone:</span>
            {(['formal', 'casual', 'academic'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTone(t)}
                className={`px-2.5 py-1 rounded-lg capitalize transition-colors cursor-pointer border ${
                  tone === t
                    ? 'bg-indigo-950 text-indigo-300 border-indigo-500/60 font-semibold'
                    : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 ml-auto">
            {/* Quick sample prompt for user convenience */}
            <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-500">
              <span>Quick:</span>
              <button
                type="button"
                onClick={() => {
                  setInputText('Artificial intelligence and computer vision');
                  setFromLang('en');
                  setToLang('ja');
                }}
                className="underline hover:text-slate-300 font-mono text-[11px] cursor-pointer"
              >
                "AI & Vision" → JA
              </button>
            </div>

            <button
              id="translate-action-btn"
              type="button"
              onClick={handleTranslate}
              disabled={isTranslating || !inputText.trim()}
              className="py-2.5 px-6 rounded-xl bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 disabled:opacity-40 text-white font-medium text-sm flex items-center gap-2 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer"
            >
              {isTranslating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Translating...</span>
                </>
              ) : (
                <>
                  <Languages className="w-4 h-4" />
                  <span>Translate</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Output Section: Exactly 3 Required Cards */}
      {/* 1. Original Text */}
      {/* 2. Translated Text */}
      {/* 3. Pronunciation / Romanization in English */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* CARD 1: Original Text */}
        <div
          id="card-original-text"
          className="glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4 border border-slate-700/60 relative overflow-hidden"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                <MessageSquareQuote className="w-3.5 h-3.5" />
                <span>Card 1: Original Text</span>
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                {fromLangObj.name}
              </span>
            </div>

            <div className="min-h-[100px] p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-sm text-slate-200 leading-relaxed font-sans select-text">
              {result ? (
                result.originalText
              ) : inputText ? (
                inputText
              ) : (
                <span className="text-slate-500 italic">No input text entered yet.</span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => handleSpeak(result?.originalText || inputText, fromLang)}
              disabled={!(result?.originalText || inputText)}
              title="Listen pronunciation"
              className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-cyan-400 hover:text-white transition-colors cursor-pointer disabled:opacity-30 flex items-center gap-1 text-xs"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Listen</span>
            </button>

            <button
              type="button"
              onClick={() => copyToClipboard(result?.originalText || inputText, setCopiedOriginal)}
              disabled={!(result?.originalText || inputText)}
              className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 flex items-center gap-1 text-xs"
            >
              {copiedOriginal ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedOriginal ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* CARD 2: Translated Text */}
        <div
          id="card-translated-text"
          className="glass-panel-glow rounded-2xl p-5 flex flex-col justify-between space-y-4 border border-cyan-500/30 relative overflow-hidden"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Card 2: Translated Text</span>
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
                {toLangObj.name} ({toLangObj.nativeName})
              </span>
            </div>

            <div className="min-h-[100px] p-3 rounded-xl bg-slate-950/80 border border-cyan-500/20 text-base font-semibold text-white leading-relaxed font-sans select-text">
              {result ? (
                result.translatedText
              ) : (
                <span className="text-slate-500 font-normal italic text-sm">
                  Click Translate above to retrieve translated output.
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => handleSpeak(result?.translatedText || '', toLang)}
              disabled={!result?.translatedText}
              title="Listen native pronunciation"
              className="p-2 rounded-lg bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 flex items-center gap-1 text-xs"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Native Audio</span>
            </button>

            <button
              type="button"
              onClick={() => copyToClipboard(result?.translatedText || '', setCopiedTranslated)}
              disabled={!result?.translatedText}
              className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 flex items-center gap-1 text-xs"
            >
              {copiedTranslated ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedTranslated ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* CARD 3: Pronunciation / Romanization in English */}
        <div
          id="card-pronunciation"
          className="glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4 border border-indigo-500/30 relative overflow-hidden"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Card 3: Pronunciation</span>
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                {result?.pronunciationType || 'Romanization'}
              </span>
            </div>

            <div className="min-h-[100px] p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-sm font-mono text-indigo-200 leading-relaxed select-text">
              {result ? (
                <div>
                  <div className="text-base text-cyan-200 font-semibold mb-1">
                    {result.pronunciation}
                  </div>
                  <div className="text-[11px] text-slate-400 font-sans">
                    System: {result.pronunciationType}
                  </div>
                </div>
              ) : (
                <span className="text-slate-500 font-sans italic text-sm">
                  English romanization (e.g. Romaji, Pinyin, Hangul RR) generated upon translation.
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => handleSpeak(result?.pronunciation || '', 'en')}
              disabled={!result?.pronunciation}
              title="Listen romanized pronunciation"
              className="p-2 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 flex items-center gap-1 text-xs"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Phonetic Audio</span>
            </button>

            <button
              type="button"
              onClick={() => copyToClipboard(result?.pronunciation || '', setCopiedPronunciation)}
              disabled={!result?.pronunciation}
              className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 flex items-center gap-1 text-xs"
            >
              {copiedPronunciation ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPronunciation ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Synonyms and Contextual Nuance Notes (when available) */}
      {result && (result.contextualNotes || (result.synonyms && result.synonyms.length > 0)) && (
        <div className="glass-panel rounded-2xl p-4 space-y-2 border border-slate-800">
          <div className="flex items-center gap-2 text-xs font-mono text-cyan-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Linguistic Context & Nuances ({result.tone || tone} register):</span>
          </div>

          {result.contextualNotes && (
            <p className="text-xs text-slate-300 leading-relaxed font-sans">
              {result.contextualNotes}
            </p>
          )}

          {result.synonyms && result.synonyms.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[11px] font-mono text-slate-400">Alternative Synonyms:</span>
              {result.synonyms.map((syn, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] font-mono text-indigo-300"
                >
                  {syn}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Translation History */}
      {history.length > 0 && (
        <div className="glass-panel rounded-2xl p-4 space-y-2 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-mono">
              <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
              <span>Recent Translations:</span>
            </span>
            <button
              type="button"
              onClick={() => setHistory([])}
              className="text-[10px] text-slate-500 hover:text-rose-400 cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
            {history.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  setInputText(item.original);
                  setFromLang(item.from);
                  setToLang(item.to);
                }}
                className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800/80 border border-slate-800 transition-colors cursor-pointer text-xs space-y-1"
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>{item.from.toUpperCase()} → {item.to.toUpperCase()}</span>
                  <span>{item.timestamp}</span>
                </div>
                <div className="text-slate-200 truncate font-medium">{item.original}</div>
                <div className="text-cyan-400 truncate font-semibold">{item.translated}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
