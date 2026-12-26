import React, { useState, useRef, useEffect } from 'react';
import { SUPPORTED_LANGUAGES } from '../services/translatorService';
import { authFetch } from '../services/apiClient';
import {
  Mic,
  Square,
  UploadCloud,
  Volume2,
  Copy,
  Check,
  Download,
  Loader2,
  AlertCircle,
  Sparkles,
  FileAudio,
  MessageSquare,
  Share2,
  Play,
  Pause,
  RotateCcw,
  Trash2,
} from 'lucide-react';

interface TabVoiceStudioProps {
  onSendToTranslator: (text: string, sourceLangCode?: string) => void;
  onSaveHistory?: (entry: {
    originalText: string;
    translatedText: string;
    fromLanguage: string;
    toLanguage: string;
    pronunciation?: string;
    sourceType?: 'text';
  }) => void;
}

type VoiceMode = 'voice-to-text' | 'text-to-voice';

interface TranscribeResult {
  transcript: string;
  translatedText?: string;
  pronunciation?: string;
  pronunciationType?: string;
  wordCount: number;
  mimeType: string;
  modelUsed: string;
}

interface TtsResult {
  originalText: string;
  translatedText: string;
  pronunciation: string;
  pronunciationType: string;
  literalNote?: string;
  targetLang: string;
  targetLangName: string;
  tone: string;
  voiceUsed: string;
  bcp47: string;
  audioBase64: string;
  audioMimeType: string;
  ttsError?: string;
}

const AI_VOICES = [
  { id: 'Kore', label: 'Kore (Warm & Clear)' },
  { id: 'Puck', label: 'Puck (Bright & Friendly)' },
  { id: 'Charon', label: 'Charon (Calm & Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Bold & Crisp)' },
  { id: 'Zephyr', label: 'Zephyr (Soft & Natural)' },
];

const QUICK_PHRASES = [
  { text: 'how r u', lang: 'hi', label: '"how r u" → Hindi' },
  { text: 'how r u', lang: 'tam', label: '"how r u" → Tamil' },
  { text: 'thank you so much', lang: 'ja', label: '"thank you" → Japanese' },
  { text: 'good morning', lang: 'ko', label: '"good morning" → Korean' },
  { text: 'where is the bus stand?', lang: 'fr', label: '"bus stand?" → French' },
];

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/webm',
]);

function getSafeAudioMime(mime?: string): string {
  const normalized = (mime || '').split(';')[0].trim().toLowerCase();
  return ALLOWED_AUDIO_MIMES.has(normalized) ? normalized : 'audio/wav';
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const TabVoiceStudio: React.FC<TabVoiceStudioProps> = ({
  onSendToTranslator,
  onSaveHistory,
}) => {
  const [mode, setMode] = useState<VoiceMode>('text-to-voice');

  // --- Option 1: Voice Note -> Readable Text ---
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioDataUrl, setAudioDataUrl] = useState<string>('');
  const [audioMimeType, setAudioMimeType] = useState<string>('audio/webm');
  const [audioFileName, setAudioFileName] = useState<string>('');
  const [sourceLangHint, setSourceLangHint] = useState<string>('auto');
  const [transcribeTranslateTo, setTranscribeTranslateTo] = useState<string>('none');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeResult, setTranscribeResult] = useState<TranscribeResult | null>(null);
  const [editableTranscript, setEditableTranscript] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // --- Option 2: Text -> Voice & Pronunciation ---
  const [inputText, setInputText] = useState<string>('how r u');
  const [targetLang, setTargetLang] = useState<string>('hi');
  const [tone, setTone] = useState<'casual' | 'formal'>('casual');
  const [speakMode, setSpeakMode] = useState<'translated' | 'original'>('translated');
  const [selectedVoice, setSelectedVoice] = useState<string>('Kore');
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);
  const [ttsResult, setTtsResult] = useState<TtsResult | null>(null);
  const [ttsError, setTtsError] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Cleanup mic stream & timer on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Update playback speed on audio element
  useEffect(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, ttsResult]);

  const handleCopy = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  // --- Microphone Recording ---
  const startRecording = async () => {
    setVoiceError('');
    setTranscribeResult(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setVoiceError('Microphone recording is not supported in this browser. Please upload an audio file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: mime });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;

        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          setAudioDataUrl(dataUrl);
          setAudioMimeType(mime);
          setAudioFileName(`Voice Note (${formatDuration(recordSeconds || 1)})`);
          // Automatically transcribe right after stopping
          transcribeAudio(dataUrl, mime);
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecording(true);
      recorder.start();

      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err: any) {
      setVoiceError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Please allow mic access or upload an audio file.'
          : err?.message || 'Unable to start microphone recording.'
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileUpload = (file: File) => {
    setVoiceError('');
    setTranscribeResult(null);
    if (!file.type.startsWith('audio/') && !file.name.match(/\.(mp3|wav|m4a|ogg|webm|aac|flac|opus)$/i)) {
      setVoiceError('Please upload a valid audio file (MP3, WAV, M4A, OGG, WebM, AAC, FLAC).');
      return;
    }
    if (file.size > 16 * 1024 * 1024) {
      setVoiceError('Audio file is too large. Please keep voice notes under 16 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const mime = file.type || 'audio/mp3';
      setAudioDataUrl(dataUrl);
      setAudioMimeType(mime);
      setAudioFileName(file.name);
      transcribeAudio(dataUrl, mime);
    };
    reader.readAsDataURL(file);
  };

  const transcribeAudio = async (dataUrl: string = audioDataUrl, mime: string = audioMimeType) => {
    if (!dataUrl) {
      setVoiceError('Please record or upload a voice note first.');
      return;
    }
    setIsTranscribing(true);
    setVoiceError('');
    try {
      const translateTargetName =
        transcribeTranslateTo !== 'none'
          ? SUPPORTED_LANGUAGES.find((l) => l.code === transcribeTranslateTo)?.name || transcribeTranslateTo
          : '';
      const langHintName =
        sourceLangHint !== 'auto'
          ? SUPPORTED_LANGUAGES.find((l) => l.code === sourceLangHint)?.name || sourceLangHint
          : 'auto';

      const res = await authFetch('/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: dataUrl,
          mimeType: mime,
          languageHint: langHintName,
          translateTo: transcribeTranslateTo,
          translateToName: translateTargetName,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setVoiceError(json.error || 'Could not transcribe this voice note.');
        return;
      }

      const data: TranscribeResult = json.data;
      setTranscribeResult(data);
      setEditableTranscript(data.transcript);

      if (onSaveHistory && data.translatedText && transcribeTranslateTo !== 'none') {
        onSaveHistory({
          originalText: data.transcript,
          translatedText: data.translatedText,
          fromLanguage: sourceLangHint === 'auto' ? 'auto' : sourceLangHint,
          toLanguage: transcribeTranslateTo,
          pronunciation: data.pronunciation,
          sourceType: 'text',
        });
      }
    } catch (err: any) {
      setVoiceError(err?.message || 'Voice transcription service unavailable.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const downloadTranscript = () => {
    if (!editableTranscript.trim()) return;
    const content = transcribeResult?.translatedText
      ? `Transcript:\n${editableTranscript}\n\nTranslation:\n${transcribeResult.translatedText}\n\nPronunciation:\n${transcribeResult.pronunciation || ''}`
      : editableTranscript;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'polyglot-voice-transcript.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const speakWithBrowserFallback = (text: string, langCode: string = 'en-US') => {
    if (!text || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langCode;
    utterance.rate = playbackRate * 0.92;
    window.speechSynthesis.speak(utterance);
  };

  // --- Option 2: Text -> Voice & Pronunciation ---
  const handleGenerateVoice = async (overrideText?: string, overrideLang?: string) => {
    const textToConvert = (overrideText ?? inputText).trim();
    const langCode = overrideLang ?? targetLang;
    if (!textToConvert) {
      setTtsError('Please enter text to convert to voice.');
      return;
    }

    const langObj = SUPPORTED_LANGUAGES.find((l) => l.code === langCode) || SUPPORTED_LANGUAGES[0];

    setIsGeneratingVoice(true);
    setTtsError('');
    setIsPlaying(false);

    try {
      const res = await authFetch('/api/voice/text-to-speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToConvert,
          targetLang: langCode,
          targetLangName: langObj.name,
          tone,
          voice: selectedVoice,
          speakMode,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setTtsError(json.error || 'Could not generate voice output right now.');
        return;
      }

      const data: TtsResult = json.data;
      setTtsResult(data);
      if (data.ttsError) {
        setTtsError(`Voice audio note: ${data.ttsError} You can still use Browser Speech below.`);
      }

      // Auto-save to Firestore History when translating
      if (onSaveHistory && speakMode === 'translated' && data.translatedText) {
        onSaveHistory({
          originalText: data.originalText,
          translatedText: data.translatedText,
          fromLanguage: 'en',
          toLanguage: langCode,
          pronunciation: data.pronunciation,
          sourceType: 'text',
        });
      }

      // Auto-play WAV when ready
      if (data.audioBase64) {
        setTimeout(() => {
          if (audioPlayerRef.current) {
            audioPlayerRef.current.playbackRate = playbackRate;
            audioPlayerRef.current.play().catch(() => {
              // Autoplay may be blocked on some mobile browsers; user can tap Play
            });
          }
        }, 120);
      }
    } catch (err: any) {
      setTtsError(err?.message || 'Unable to reach text-to-voice service.');
    } finally {
      setIsGeneratingVoice(false);
    }
  };

  const togglePlayAudio = () => {
    const player = audioPlayerRef.current;
    if (!player) return;
    if (player.paused) {
      player.playbackRate = playbackRate;
      player.play().catch(() => {});
    } else {
      player.pause();
    }
  };

  const replayAudio = () => {
    const player = audioPlayerRef.current;
    if (!player) return;
    player.currentTime = 0;
    player.playbackRate = playbackRate;
    player.play().catch(() => {});
  };

  const downloadWavAudio = () => {
    if (!ttsResult?.audioBase64) return;
    const safeMime = getSafeAudioMime(ttsResult.audioMimeType);
    const link = document.createElement('a');
    link.href = `data:${safeMime};base64,${ttsResult.audioBase64}`;
    link.download = `polyglot-${ttsResult.targetLang}-${Date.now()}.wav`;
    link.click();
  };

  const audioSrc = ttsResult?.audioBase64
    ? `data:${getSafeAudioMime(ttsResult.audioMimeType)};base64,${ttsResult.audioBase64}`
    : '';

  return (
    <div id="tab-voice-studio" className="w-full max-w-6xl mx-auto space-y-5">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl glass-card text-xs text-slate-300">
        <div className="flex items-center gap-2">
          <FileAudio className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="font-semibold text-cyan-300">Voice Studio:</span>
          <span className="text-slate-400">
            Convert voice notes into readable text, or turn text into spoken pronunciation &amp; natural AI voice
          </span>
        </div>
        <span className="px-2 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700 font-mono text-[11px]">
          2-in-1 Audio AI
        </span>
      </div>

      {/* 2-Option Segmented Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-1.5 rounded-2xl bg-slate-950/80 border border-slate-800 max-w-2xl mx-auto">
        <button
          id="voice-option-to-text"
          type="button"
          onClick={() => setMode('voice-to-text')}
          className={`flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
            mode === 'voice-to-text'
              ? 'bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-lg shadow-cyan-950/40'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Mic className="w-4 h-4 shrink-0" />
          <span>Voice Note → Readable Text</span>
        </button>

        <button
          id="voice-option-to-voice"
          type="button"
          onClick={() => setMode('text-to-voice')}
          className={`flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
            mode === 'text-to-voice'
              ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-950/40'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Volume2 className="w-4 h-4 shrink-0" />
          <span>Text → Voice &amp; Pronunciation</span>
        </button>
      </div>

      {/* ===================== OPTION 1: VOICE NOTE -> READABLE / COPYABLE TEXT ===================== */}
      {mode === 'voice-to-text' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Record / Upload Controls */}
          <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Mic className="w-4 h-4 text-cyan-400" />
              <span>Record or Upload Voice Note</span>
            </h3>

            {/* Live Record Button */}
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col items-center gap-3 text-center">
              <button
                id="voice-record-btn"
                type="button"
                onClick={isRecording ? stopRecording : startRecording}
                disabled={isTranscribing}
                className={`w-16 h-16 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-lg ${
                  isRecording
                    ? 'bg-rose-500 hover:bg-rose-400 text-white animate-pulse shadow-rose-500/40'
                    : 'bg-gradient-to-tr from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white shadow-cyan-500/30'
                }`}
              >
                {isRecording ? <Square className="w-6 h-6 fill-current" /> : <Mic className="w-7 h-7" />}
              </button>
              <div>
                <div className="text-xs font-semibold text-white">
                  {isRecording
                    ? `Recording... ${formatDuration(recordSeconds)}`
                    : 'Tap to Record Voice Note'}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {isRecording
                    ? 'Tap the red square when finished'
                    : 'Automatically converts speech to clean, copyable text'}
                </div>
              </div>
            </div>

            {/* Or Upload Audio File */}
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac,.opus"
              onChange={(e) => {
                if (e.target.files?.[0]) handleAudioFileUpload(e.target.files[0]);
              }}
              className="hidden"
            />
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.[0]) handleAudioFileUpload(e.dataTransfer.files[0]);
              }}
              className="border-2 border-dashed border-slate-700 hover:border-cyan-500/50 rounded-2xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors bg-slate-950/40"
            >
              <UploadCloud className="w-6 h-6 text-cyan-400 mb-1.5" />
              <span className="text-xs font-semibold text-slate-200">
                Upload Voice Note File
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5">
                WhatsApp / MP3 / WAV / M4A / OGG / WebM
              </span>
            </div>

            {/* Uploaded/Recorded Audio Preview */}
            {audioDataUrl && (
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-cyan-300 font-mono truncate">{audioFileName || 'Audio clip'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAudioDataUrl('');
                      setAudioFileName('');
                      setTranscribeResult(null);
                      setEditableTranscript('');
                    }}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    title="Remove audio"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <audio controls src={audioDataUrl} className="w-full h-9" />
              </div>
            )}

            {/* Spoken Language & Optional Translation */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                  Spoken Language
                </label>
                <select
                  value={sourceLangHint}
                  onChange={(e) => setSourceLangHint(e.target.value)}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  <option value="auto" className="bg-slate-900">Auto-Detect</option>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-slate-900">
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                  Also Translate To
                </label>
                <select
                  value={transcribeTranslateTo}
                  onChange={(e) => setTranscribeTranslateTo(e.target.value)}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  <option value="none" className="bg-slate-900">Keep Original Only</option>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-slate-900">
                      {l.name} ({l.nativeName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {voiceError && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{voiceError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => transcribeAudio()}
              disabled={isTranscribing || !audioDataUrl}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-40 text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {isTranscribing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Converting Voice Note to Text...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Convert Voice Note to Text</span>
                </>
              )}
            </button>
          </div>

          {/* Right: Readable / Copyable Output */}
          <div className="lg:col-span-7 glass-panel-glow rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-cyan-400" />
                <span>Readable &amp; Copyable Text</span>
              </h3>
              {transcribeResult && (
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    {editableTranscript.split(/\s+/).filter(Boolean).length} words
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
                    {transcribeResult.modelUsed}
                  </span>
                </div>
              )}
            </div>

            {isTranscribing ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-300">
                <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
                <span className="text-xs font-mono">Listening &amp; transcribing your voice note...</span>
              </div>
            ) : editableTranscript ? (
              <div className="space-y-4">
                <textarea
                  id="voice-transcript-output"
                  rows={8}
                  value={editableTranscript}
                  onChange={(e) => setEditableTranscript(e.target.value)}
                  className="w-full glass-input rounded-xl p-4 text-sm text-white leading-relaxed border border-slate-700 focus:border-cyan-500 outline-none resize-y select-text"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(editableTranscript, 'transcript')}
                    className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'transcript' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'transcript' ? 'Copied!' : 'Copy Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadTranscript}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .txt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => speakWithBrowserFallback(editableTranscript)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Listen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendToTranslator(editableTranscript, sourceLangHint === 'auto' ? 'en' : sourceLangHint)}
                    className="px-3.5 py-2 rounded-xl bg-indigo-950/70 hover:bg-indigo-900/70 border border-indigo-500/40 text-indigo-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer ml-auto"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Send to Translator</span>
                  </button>
                </div>

                {/* Optional Translated Output */}
                {transcribeResult?.translatedText && (
                  <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-indigo-300 font-bold">
                        Translated Text
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(transcribeResult.translatedText || '', 'trVoice')}
                        className="text-[11px] font-mono text-indigo-200 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'trVoice' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'trVoice' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-sm text-white font-medium">{transcribeResult.translatedText}</p>
                    {transcribeResult.pronunciation && (
                      <div className="pt-2 border-t border-indigo-500/20 flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono text-slate-400 block">
                            {transcribeResult.pronunciationType || 'How to pronounce'}
                          </span>
                          <span className="text-sm font-mono font-bold text-cyan-300">
                            {transcribeResult.pronunciation}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(transcribeResult.pronunciation || '', 'pronVoice')}
                          className="text-[11px] font-mono text-cyan-300 hover:text-white flex items-center gap-1 cursor-pointer"
                        >
                          {copiedKey === 'pronVoice' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>Copy</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-16 flex flex-col items-center justify-center text-center space-y-2">
                <FileAudio className="w-10 h-10 text-slate-600" />
                <h4 className="text-sm font-semibold text-slate-300">No Voice Note Transcribed Yet</h4>
                <p className="text-xs text-slate-500 max-w-sm">
                  Tap the microphone to record or upload any audio voice note to turn it into clean, copyable text.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== OPTION 2: TEXT -> VOICE & PRONUNCIATION ===================== */}
      {mode === 'text-to-voice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Text Input & Voice Settings */}
          <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-indigo-400" />
                <span>Enter Text to Speak</span>
              </h3>
              <div className="flex items-center gap-1 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setSpeakMode('translated')}
                  className={`px-2 py-1 rounded-md border cursor-pointer ${
                    speakMode === 'translated'
                      ? 'bg-indigo-950 text-indigo-300 border-indigo-500/60 font-semibold'
                      : 'bg-slate-900 text-slate-400 border-slate-800'
                  }`}
                >
                  Translate &amp; Pronounce
                </button>
                <button
                  type="button"
                  onClick={() => setSpeakMode('original')}
                  className={`px-2 py-1 rounded-md border cursor-pointer ${
                    speakMode === 'original'
                      ? 'bg-indigo-950 text-indigo-300 border-indigo-500/60 font-semibold'
                      : 'bg-slate-900 text-slate-400 border-slate-800'
                  }`}
                >
                  Read Directly
                </button>
              </div>
            </div>

            <textarea
              id="tts-input-text"
              rows={4}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder='Type any message (e.g. "how r u", "where is the station?", "good morning")...'
              className="w-full glass-input rounded-xl p-3.5 text-sm text-white placeholder-slate-500 border border-slate-700 focus:border-indigo-500 outline-none resize-none"
            />

            {/* Quick Sample Chips */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Try Quick Examples
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PHRASES.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={isGeneratingVoice}
                    onClick={() => {
                      setSpeakMode('translated');
                      setInputText(chip.text);
                      setTargetLang(chip.lang);
                      handleGenerateVoice(chip.text, chip.lang);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[11px] font-mono text-cyan-300 cursor-pointer transition-colors"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Target Language + Tone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                  {speakMode === 'translated' ? 'Pronounce In Language' : 'Language'}
                </label>
                <select
                  id="tts-target-lang"
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  disabled={speakMode === 'original'}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer disabled:opacity-50"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-slate-900">
                      {l.name} — {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                  AI Voice
                </label>
                <select
                  id="tts-voice-select"
                  value={selectedVoice}
                  onChange={(e) => setSelectedVoice(e.target.value)}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  {AI_VOICES.map((v) => (
                    <option key={v.id} value={v.id} className="bg-slate-900">
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Speaking Tone */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs font-mono text-slate-400">Speaking Style:</span>
              <div className="flex items-center gap-1.5">
                {(['casual', 'formal'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTone(t)}
                    className={`px-3 py-1 rounded-lg text-xs capitalize border cursor-pointer ${
                      tone === t
                        ? 'bg-indigo-950 text-indigo-200 border-indigo-500/60 font-semibold'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {t === 'casual' ? 'Casual (kaise ho)' : 'Formal (aap kaise hain)'}
                  </button>
                ))}
              </div>
            </div>

            {ttsError && (
              <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-700/60 text-xs text-amber-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>{ttsError}</span>
              </div>
            )}

            <button
              id="tts-generate-btn"
              type="button"
              onClick={() => handleGenerateVoice()}
              disabled={isGeneratingVoice || !inputText.trim()}
              className="w-full py-3 px-6 rounded-xl bg-gradient-to-r from-indigo-600 via-purple-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-40 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer"
            >
              {isGeneratingVoice ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Pronunciation &amp; Voice...</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4" />
                  <span>Convert to Voice &amp; Pronunciation</span>
                </>
              )}
            </button>
          </div>

          {/* Right: Pronunciation Card + Native Text + Audio Player */}
          <div className="lg:col-span-7 space-y-4">
            {!ttsResult ? (
              <div className="glass-panel-glow rounded-2xl p-8 flex flex-col items-center justify-center text-center space-y-3 min-h-[320px]">
                <div className="w-14 h-14 rounded-2xl bg-indigo-950/60 border border-indigo-800/50 flex items-center justify-center text-indigo-400">
                  <Volume2 className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-white">
                  Type Text to Hear &amp; Read Pronunciation
                </h3>
                <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                  For example, type <strong className="text-cyan-300">&quot;how r u&quot;</strong> and choose{' '}
                  <strong className="text-indigo-300">Hindi</strong>—you&apos;ll see{' '}
                  <strong className="text-emerald-300">&quot;kaise ho&quot;</strong>, the Hindi text{' '}
                  <strong className="text-white">&quot;कैसे हो?&quot;</strong>, and hear it spoken aloud naturally.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* BIG Pronunciation Card */}
                <div className="glass-panel-glow rounded-2xl p-5 space-y-3 border border-cyan-500/35">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>How to Pronounce ({ttsResult.pronunciationType})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(ttsResult.pronunciation, 'pronMain')}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-cyan-300 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'pronMain' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'pronMain' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div className="text-2xl sm:text-3xl font-bold text-cyan-200 tracking-tight break-words">
                    {ttsResult.pronunciation}
                  </div>

                  {ttsResult.literalNote && (
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {ttsResult.literalNote}
                    </p>
                  )}
                </div>

                {/* Translated Script Text Card */}
                <div className="glass-panel rounded-2xl p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-300">
                      {speakMode === 'translated'
                        ? `Spoken Text (${ttsResult.targetLangName})`
                        : 'Text Spoken'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(ttsResult.translatedText, 'nativeMain')}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'nativeMain' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'nativeMain' ? 'Copied' : 'Copy Text'}</span>
                    </button>
                  </div>
                  <div className="text-xl sm:text-2xl font-semibold text-white leading-relaxed break-words">
                    {ttsResult.translatedText}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    From: &quot;{ttsResult.originalText}&quot;
                  </div>
                </div>

                {/* Audio Voice Player Card */}
                <div className="glass-panel rounded-2xl p-5 space-y-3 border border-indigo-500/30">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-mono font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                      <Volume2 className="w-4 h-4 text-cyan-400" />
                      <span>Voice Playback ({ttsResult.voiceUsed})</span>
                    </span>
                    <div className="flex items-center gap-1">
                      {[0.75, 1, 1.25].map((speed) => (
                        <button
                          key={speed}
                          type="button"
                          onClick={() => setPlaybackRate(speed)}
                          className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                            playbackRate === speed
                              ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-bold'
                              : 'bg-slate-900 text-slate-400 border-slate-800'
                          }`}
                        >
                          {speed}x
                        </button>
                      ))}
                    </div>
                  </div>

                  {audioSrc ? (
                    <div className="space-y-3">
                      <audio
                        ref={audioPlayerRef}
                        src={audioSrc}
                        controls
                        onPlay={() => setIsPlaying(true)}
                        onPause={() => setIsPlaying(false)}
                        onEnded={() => setIsPlaying(false)}
                        className="w-full"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={togglePlayAudio}
                          className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                          <span>{isPlaying ? 'Pause' : 'Play Voice'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={replayAudio}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Replay</span>
                        </button>
                        <button
                          type="button"
                          onClick={downloadWavAudio}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download .wav</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => speakWithBrowserFallback(ttsResult.translatedText, ttsResult.bcp47)}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Play with Browser Voice</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => speakWithBrowserFallback(ttsResult.pronunciation, 'en-US')}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Hear English Pronunciation</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
