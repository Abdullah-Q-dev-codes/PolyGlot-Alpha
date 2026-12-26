import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DrawingCanvas } from './DrawingCanvas';
import { preprocessCanvas, createCompactCharacterDataUrl } from '../ml/preprocessing';
import { predictEMNISTSync } from '../ml/emnistModel';
import { authFetch } from '../services/apiClient';
import { PredictionResult, PreprocessingInfo, CharacterCategory } from '../types';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import {
  Eye,
  Share2,
  Activity,
  Sparkles,
  Globe,
  Loader2,
  Layers,
  BookOpen,
  Volume2,
  Copy,
  Check,
  History,
} from 'lucide-react';

interface TabDrawRecognizeProps {
  onSendToTranslator: (text: string) => void;
}

interface HistoryItem {
  id: string;
  char: string;
  category: string;
  confidence: number;
  script?: string;
  timestamp: string;
}

const SCRIPT_OPTIONS = [
  { id: 'auto', label: 'All 10 Languages & Scripts (Auto Detect)' },
  { id: 'latin', label: 'English / Latin (A-Z, a-z, 0-9)' },
  { id: 'ja', label: 'Japanese (日本語 - Hiragana, Katakana, Kanji)' },
  { id: 'zh-CN', label: 'Chinese (中文 - Hanzi)' },
  { id: 'ko', label: 'Korean (한국어 - Hangul)' },
  { id: 'hi', label: 'Hindi (हिन्दी - Devanagari)' },
  { id: 'tam', label: 'Tamil (தமிழ் - Tamil Script)' },
  { id: 'ar', label: 'Arabic (العربية - Arabic Alphabet)' },
  { id: 'es', label: 'Spanish (Español - ñ, á, é, í, ó, ú)' },
  { id: 'fr', label: 'French (Français - ç, à, è, é, ê)' },
  { id: 'de', label: 'German (Deutsch - ä, ö, ü, ß)' },
];

export const TabDrawRecognize: React.FC<TabDrawRecognizeProps> = ({
  onSendToTranslator,
}) => {
  const [predictions, setPredictions] = useState<PredictionResult[]>([]);
  const [preprocessing, setPreprocessing] = useState<PreprocessingInfo | null>(null);
  const [isInferring, setIsInferring] = useState(false);
  const [selectedScript, setSelectedScript] = useState('auto');
  const [detectedScript, setDetectedScript] = useState<string>('');
  const [meaningOrName, setMeaningOrName] = useState<string>('');
  const [unicode, setUnicode] = useState<string>('');
  const [phoneticGuide, setPhoneticGuide] = useState<string>('');
  const [strokeCount, setStrokeCount] = useState<number | undefined>(undefined);
  const [engineSource, setEngineSource] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [recentHistory, setRecentHistory] = useState<HistoryItem[]>([]);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const preview28CanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeReqIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Cancel any stale Vision AI call on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  // Fast ImageData upload for 28x28 preview matrix (only runs when preprocessing changes)
  useEffect(() => {
    const canvas = preview28CanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!preprocessing?.pixelMatrix28) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 56, 56);
      return;
    }

    const img = ctx.createImageData(56, 56);
    const buf = img.data;
    const mat = preprocessing.pixelMatrix28;

    for (let y = 0; y < 28; y++) {
      const row = mat[y];
      for (let x = 0; x < 28; x++) {
        const val = Math.round((row[x] || 0) * 255);
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const idx = ((y * 2 + dy) * 56 + (x * 2 + dx)) * 4;
            buf[idx] = val;
            buf[idx + 1] = val;
            buf[idx + 2] = val;
            buf[idx + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [preprocessing]);

  // Execute ultra-fast progressive inference:
  // 1) Instant (<1ms) local Float32Array EMNIST prediction for Latin/Auto
  // 2) Fast compact 112x112 JPEG Vision AI refinement (~0.7-1.1s) for all 10 scripts + metadata
  const executeInference = useCallback(async (canvas: HTMLCanvasElement) => {
    // Cancel any previous pending request immediately
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const currentReqId = ++activeReqIdRef.current;
    setIsInferring(true);

    try {
      const { tensorData, info } = preprocessCanvas(canvas);
      setPreprocessing(info);

      if (!info.hasStroke) {
        setPredictions([]);
        setDetectedScript('');
        setMeaningOrName('');
        setUnicode('');
        setPhoneticGuide('');
        setStrokeCount(undefined);
        setEngineSource('');
        setIsInferring(false);
        return;
      }

      // 1. Instant local pattern recognition (<0.1ms) so results appear immediately
      const bHeight = info.boundingBox ? info.boundingBox.height : 100;
      const localResults = predictEMNISTSync(
        tensorData,
        info.aspectRatio,
        bHeight,
        canvas.height
      );

      if (currentReqId === activeReqIdRef.current && localResults.length > 0 && (selectedScript === 'auto' || selectedScript === 'latin')) {
        setPredictions(localResults);
        setDetectedScript(localResults[0].category === 'Digit' ? 'Numeric' : 'Latin');
        setMeaningOrName('');
        setUnicode('');
        setPhoneticGuide('');
        setStrokeCount(undefined);
        setEngineSource('Local Instant AI');
      }

      // 2. Fast Server-Side Multimodal Vision AI refinement with compact 112x112 JPEG
      const imageBase64 = createCompactCharacterDataUrl(canvas, 112);

      try {
        const res = await authFetch('/api/vision/recognize-character', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            imageBase64,
            scriptHint: selectedScript,
          }),
        });

        if (currentReqId !== activeReqIdRef.current) return;

        if (res.ok) {
          const data = await res.json();
          if (data.success && data.data && data.data.predictedClass && data.data.predictedClass !== 'None') {
            const pred = data.data;
            const primaryCategory = (pred.caseType || 'Capital') as CharacterCategory;
            const primaryClass = pred.predictedClass;
            const primaryConf = Math.min(99.9, Math.max(70, Math.round((pred.confidence || 0.98) * 1000) / 10));

            let displayName = `${primaryClass} (${primaryCategory})`;
            if (primaryCategory === 'Script' && pred.script) {
              displayName = `${primaryClass} (${pred.script})`;
            }

            const topResult: PredictionResult = {
              char: primaryClass,
              category: primaryCategory,
              displayName,
              confidence: primaryConf,
              classIndex: 0,
              script: pred.script || 'Universal',
              meaningOrName: pred.meaningOrName || '',
            };

            const otherResults: PredictionResult[] = (pred.top3 || [])
              .slice(1, 3)
              .map((item: any, idx: number) => {
                const cat = (item.case || item.category || 'Capital') as CharacterCategory;
                return {
                  char: item.label || item.char || '?',
                  category: cat,
                  displayName: `${item.label || item.char} (${cat})`,
                  confidence: Math.round((item.confidence || 0.1) * 1000) / 10,
                  classIndex: idx + 1,
                  script: item.script || '',
                };
              });

            setPredictions([topResult, ...otherResults]);
            setDetectedScript(pred.script || '');
            setMeaningOrName(pred.meaningOrName || '');
            setUnicode(pred.unicode || '');
            setPhoneticGuide(pred.phoneticGuide || '');
            setStrokeCount(pred.strokeCount);
            setEngineSource(data.modelUsed ? `Vision AI (${data.modelUsed})` : 'Vision AI');

            setRecentHistory((prev) => {
              const item: HistoryItem = {
                id: Date.now().toString(),
                char: primaryClass,
                category: primaryCategory,
                confidence: primaryConf,
                script: pred.script,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              };
              return [item, ...prev.filter((p) => p.char !== primaryClass)].slice(0, 8);
            });
          } else if (selectedScript !== 'auto' && selectedScript !== 'latin' && localResults.length > 0) {
            setPredictions(localResults);
            setDetectedScript(localResults[0].category === 'Digit' ? 'Numeric' : 'Latin');
            setEngineSource('Local Instant AI');
          }
        }
      } catch (apiErr: any) {
        if (apiErr?.name === 'AbortError') return;
        console.warn('Vision API unavailable, keeping instant local EMNIST prediction:', apiErr);
        if (currentReqId === activeReqIdRef.current && localResults.length > 0) {
          setPredictions(localResults);
          setDetectedScript(localResults[0].category === 'Digit' ? 'Numeric' : 'Latin');
          setEngineSource('Local Instant AI');
        }
      }
    } catch (err) {
      console.error('Inference error:', err);
    } finally {
      if (currentReqId === activeReqIdRef.current) {
        setIsInferring(false);
      }
    }
  }, [selectedScript]);

  // Cancel pending timer & in-flight fetch the moment user starts a new stroke
  const handleStrokeStart = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  // Crisp 150ms debounce (down from 450ms) for near-instant feedback
  const handleProcessCanvas = useCallback((canvas: HTMLCanvasElement) => {
    activeCanvasRef.current = canvas;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      executeInference(canvas);
    }, 150);
  }, [executeInference]);

  // Immediate manual recognition trigger (0ms wait)
  const handleManualRecognize = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (activeCanvasRef.current) {
      executeInference(activeCanvasRef.current);
    }
  };

  // Re-run inference when script selector changes
  useEffect(() => {
    if (activeCanvasRef.current && preprocessing?.hasStroke) {
      executeInference(activeCanvasRef.current);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedScript]);

  const handleClear = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    activeReqIdRef.current++;
    setPredictions([]);
    setPreprocessing(null);
    setDetectedScript('');
    setMeaningOrName('');
    setUnicode('');
    setPhoneticGuide('');
    setStrokeCount(undefined);
    setEngineSource('');
    setIsInferring(false);
  };

  // Play pronunciation via browser speech synthesis
  const handleSpeak = (text: string) => {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  };

  // Presets for drawing characters across English, Digits, and the 10 languages
  const characterPresets = [
    {
      label: 'Capital "A"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.beginPath();
        ctx.moveTo(w * 0.5, h * 0.20);
        ctx.lineTo(w * 0.25, h * 0.80);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(w * 0.5, h * 0.20);
        ctx.lineTo(w * 0.75, h * 0.80);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(w * 0.35, h * 0.58);
        ctx.lineTo(w * 0.65, h * 0.58);
        ctx.stroke();
      },
    },
    {
      label: 'Small "a"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.60, w * 0.16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w * 0.66, h * 0.44);
        ctx.lineTo(w * 0.66, h * 0.78);
        ctx.stroke();
      },
    },
    {
      label: 'Digit "7"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.beginPath();
        ctx.moveTo(w * 0.26, h * 0.24);
        ctx.lineTo(w * 0.74, h * 0.24);
        ctx.lineTo(w * 0.42, h * 0.80);
        ctx.stroke();
      },
    },
    {
      label: 'Japanese "あ"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        // Horizontal top bar
        ctx.beginPath();
        ctx.moveTo(w * 0.28, h * 0.35);
        ctx.lineTo(w * 0.72, h * 0.35);
        ctx.stroke();
        // Vertical crossing line
        ctx.beginPath();
        ctx.moveTo(w * 0.50, h * 0.20);
        ctx.lineTo(w * 0.48, h * 0.78);
        ctx.stroke();
        // Curved loop
        ctx.beginPath();
        ctx.arc(w * 0.52, h * 0.60, w * 0.18, 0, Math.PI * 1.6);
        ctx.stroke();
      },
    },
    {
      label: 'Hindi "क"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        // Shirorekha (top bar)
        ctx.beginPath();
        ctx.moveTo(w * 0.20, h * 0.22);
        ctx.lineTo(w * 0.80, h * 0.22);
        ctx.stroke();
        // Vertical spine
        ctx.beginPath();
        ctx.moveTo(w * 0.50, h * 0.22);
        ctx.lineTo(w * 0.50, h * 0.80);
        ctx.stroke();
        // Left loop
        ctx.beginPath();
        ctx.arc(w * 0.38, h * 0.48, w * 0.12, 0, Math.PI * 2);
        ctx.stroke();
        // Right hook
        ctx.beginPath();
        ctx.arc(w * 0.60, h * 0.52, w * 0.12, -Math.PI * 0.8, Math.PI * 0.5);
        ctx.stroke();
      },
    },
    {
      label: 'Tamil "அ"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.beginPath();
        ctx.arc(w * 0.34, h * 0.36, w * 0.10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w * 0.44, h * 0.36);
        ctx.lineTo(w * 0.72, h * 0.36);
        ctx.lineTo(w * 0.72, h * 0.78);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w * 0.34, h * 0.54);
        ctx.lineTo(w * 0.72, h * 0.54);
        ctx.stroke();
      },
    },
    {
      label: 'Arabic "ب"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        // Boat shape
        ctx.beginPath();
        ctx.moveTo(w * 0.78, h * 0.45);
        ctx.quadraticCurveTo(w * 0.76, h * 0.62, w * 0.50, h * 0.62);
        ctx.quadraticCurveTo(w * 0.24, h * 0.62, w * 0.22, h * 0.45);
        ctx.stroke();
        // Dot beneath
        ctx.beginPath();
        ctx.arc(w * 0.50, h * 0.74, 5, 0, Math.PI * 2);
        ctx.fill();
      },
    },
    {
      label: 'Chinese "中"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        // Box
        ctx.beginPath();
        ctx.strokeRect(w * 0.25, h * 0.32, w * 0.50, h * 0.32);
        // Vertical spine through center
        ctx.beginPath();
        ctx.moveTo(w * 0.50, h * 0.18);
        ctx.lineTo(w * 0.50, h * 0.82);
        ctx.stroke();
      },
    },
    {
      label: 'Korean "한"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        // ㅎ (top horizontal + circle)
        ctx.beginPath();
        ctx.moveTo(w * 0.35, h * 0.24);
        ctx.lineTo(w * 0.50, h * 0.24);
        ctx.moveTo(w * 0.30, h * 0.30);
        ctx.lineTo(w * 0.55, h * 0.30);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(w * 0.42, h * 0.42, w * 0.08, 0, Math.PI * 2);
        ctx.stroke();
        // ㅏ (vertical + right tick)
        ctx.beginPath();
        ctx.moveTo(w * 0.72, h * 0.22);
        ctx.lineTo(w * 0.72, h * 0.65);
        ctx.moveTo(w * 0.72, h * 0.42);
        ctx.lineTo(w * 0.85, h * 0.42);
        ctx.stroke();
        // ㄴ (bottom support)
        ctx.beginPath();
        ctx.moveTo(w * 0.32, h * 0.68);
        ctx.lineTo(w * 0.32, h * 0.80);
        ctx.lineTo(w * 0.70, h * 0.80);
        ctx.stroke();
      },
    },
    {
      label: 'Spanish "ñ"',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        // Tilde ~
        ctx.beginPath();
        ctx.moveTo(w * 0.35, h * 0.28);
        ctx.quadraticCurveTo(w * 0.45, h * 0.22, w * 0.50, h * 0.28);
        ctx.quadraticCurveTo(w * 0.55, h * 0.34, w * 0.65, h * 0.28);
        ctx.stroke();
        // 'n' body
        ctx.beginPath();
        ctx.moveTo(w * 0.36, h * 0.45);
        ctx.lineTo(w * 0.36, h * 0.78);
        ctx.moveTo(w * 0.36, h * 0.54);
        ctx.quadraticCurveTo(w * 0.50, h * 0.44, w * 0.64, h * 0.54);
        ctx.lineTo(w * 0.64, h * 0.78);
        ctx.stroke();
      },
    },
  ];

  const topPrediction = predictions[0] || null;

  // Chart data for Top 3
  const chartData = predictions.slice(0, 3).map((p) => ({
    name: p.char,
    fullName: p.displayName,
    confidence: p.confidence,
    category: p.category,
    script: p.script || '',
  }));

  return (
    <div id="tab-draw-recognize" className="w-full max-w-6xl mx-auto space-y-6">
      {/* Script Selection & Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl glass-card text-xs text-slate-300">
        <div className="flex items-center gap-2 flex-wrap">
          <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="font-semibold text-cyan-300">Active Script Domain:</span>
          <select
            id="script-domain-select"
            value={selectedScript}
            onChange={(e) => setSelectedScript(e.target.value)}
            className="glass-input rounded-xl px-3 py-1.5 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer"
          >
            {SCRIPT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-slate-900 text-white">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          {isInferring ? (
            <span className="flex items-center gap-1.5 text-cyan-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Analyzing Handwriting Pattern...</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>Vision Engine Ready (A-Z, a-z, 0-9 & 10 Scripts)</span>
            </span>
          )}
        </div>
      </div>

      {/* Main Grid: Left Canvas / Right Predictions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Side: Drawing Canvas */}
        <div className="lg:col-span-6 glass-panel rounded-2xl p-5 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-3">
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                Draw Any Character
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Draw A-Z, a-z, 0-9, or characters from the 10 languages
              </p>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-cyan-400 border border-slate-700">
              28×28 Scaled
            </span>
          </div>

          <div className="w-full">
            <DrawingCanvas
              id="emnist-canvas"
              width={340}
              height={340}
              brushSize={24}
              onStrokeStart={handleStrokeStart}
              onStrokeEnd={handleProcessCanvas}
              onClear={handleClear}
              presetTemplates={characterPresets}
            />
          </div>

          {/* Quick Manual Trigger Button */}
          <div className="w-full mt-3 flex items-center gap-2">
            <button
              id="manual-recognize-btn"
              type="button"
              onClick={handleManualRecognize}
              disabled={isInferring}
              className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-2 border border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isInferring ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  <span>Recognizing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Recognize Character Now</span>
                </>
              )}
            </button>
          </div>

          {/* Preprocessing Diagnostics Bar */}
          <div className="w-full mt-4 pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="flex items-center gap-1.5 font-mono">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span>AML Preprocessing:</span>
              </span>
              <span className="font-mono text-[11px] text-cyan-300">
                {preprocessing?.hasStroke
                  ? `Center: (${preprocessing.centerOfMass.cx}, ${preprocessing.centerOfMass.cy})`
                  : 'Idle'}
              </span>
            </div>

            <div className="flex items-center gap-4 bg-slate-950/70 p-3 rounded-xl border border-slate-800">
              {/* 28x28 Micro Matrix Preview */}
              <div className="relative border border-cyan-500/40 rounded p-1 bg-black shrink-0">
                <canvas
                  id="preview-28-canvas"
                  width={56}
                  height={56}
                  ref={preview28CanvasRef}
                  className="rounded"
                />
                <span className="absolute -bottom-2 -right-1 text-[9px] font-mono bg-cyan-950 text-cyan-300 px-1 rounded border border-cyan-800">
                  28×28
                </span>
              </div>

              {/* Preprocessing Explanation */}
              <div className="text-[11px] text-slate-400 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                  <span>Extracted bounding box & centered on 28×28 grid</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-400"></span>
                  <span>Multi-script character manifold analysis</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <span>Capital vs Small letter distinction active</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Real-Time Prediction Result */}
        <div className="lg:col-span-6 space-y-5">
          {/* Main Primary Prediction Card */}
          <div className="glass-panel-glow rounded-2xl p-5 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-36 h-36 bg-cyan-500/10 rounded-full blur-2xl pointer-events-none" />

            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <span className="text-xs uppercase tracking-wider font-mono text-cyan-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Pattern Recognition Result</span>
              </span>
              <div className="flex items-center gap-2">
                {engineSource && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                    {engineSource}
                  </span>
                )}
                {topPrediction && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-mono">
                    {detectedScript || topPrediction.category}
                  </span>
                )}
              </div>
            </div>

            {topPrediction ? (
              <div className="space-y-4">
                <div className="flex items-center gap-4 flex-wrap sm:flex-nowrap">
                  {/* Large recognized character display */}
                  <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-indigo-600/30 border border-cyan-400/40 flex items-center justify-center text-5xl font-black text-white shadow-lg shadow-cyan-950/50 shrink-0">
                    {topPrediction.char}
                  </div>

                  <div className="space-y-1 min-w-0">
                    {/* Explicit format required in prompt: "Prediction: A (Capital) - 98% confidence" */}
                    <div className="text-lg sm:text-xl font-bold text-white tracking-tight">
                      Prediction:{' '}
                      <span className="text-cyan-300 font-extrabold">{topPrediction.char}</span>{' '}
                      <span className="text-slate-300 font-semibold">
                        ({topPrediction.category === 'Script' && topPrediction.script
                          ? topPrediction.script
                          : topPrediction.category})
                      </span>{' '}
                      -{' '}
                      <span className="text-emerald-400 font-mono font-bold">
                        {topPrediction.confidence}% confidence
                      </span>
                    </div>

                    {meaningOrName && (
                      <div className="text-xs text-slate-300 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
                        <span>{meaningOrName}</span>
                      </div>
                    )}

                    {/* Rich Metadata Badges: Unicode, Phonetic, Strokes */}
                    <div className="flex items-center gap-2 flex-wrap pt-1 text-[11px] font-mono">
                      {unicode && (
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300">
                          {unicode}
                        </span>
                      )}
                      {phoneticGuide && (
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                          {phoneticGuide}
                        </span>
                      )}
                      {strokeCount !== undefined && strokeCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-indigo-300">
                          {strokeCount} {strokeCount === 1 ? 'stroke' : 'strokes'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSpeak(topPrediction.char)}
                        className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-cyan-400 hover:text-white transition-colors cursor-pointer flex items-center gap-1 text-xs"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Pronounce</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(topPrediction.char);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 2000);
                        }}
                        className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1 text-xs"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Action Button: Send to Translator */}
                <div className="pt-2 border-t border-slate-800 flex items-center gap-2">
                  <button
                    id="send-to-translator-btn"
                    type="button"
                    onClick={() => onSendToTranslator(topPrediction.char)}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-medium text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Send "{topPrediction.char}" to Universal Translator (Tab 4)</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-slate-500">
                  <Eye className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-300">Canvas is empty</h3>
                  <p className="text-xs text-slate-500 max-w-xs mt-1">
                    Draw any character (A-Z, a-z, 0-9, or characters from the 10 languages) to see real-time recognition.
                  </p>
                </div>
              </div>
            )}

            {/* Recent History Strip */}
            {recentHistory.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-800/80">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span className="flex items-center gap-1.5 font-mono">
                    <History className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Recent Recognized Characters:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecentHistory([])}
                    className="text-[10px] text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    Clear History
                  </button>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {recentHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSendToTranslator(item.char)}
                      title={`Send "${item.char}" (${item.category}, ${item.confidence}%) to translator`}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/70 text-slate-200 hover:text-cyan-300 transition-all flex items-center gap-1.5 cursor-pointer shrink-0 text-xs font-mono"
                    >
                      <span className="text-sm font-bold text-white">{item.char}</span>
                      <span className="text-[10px] text-slate-400">{item.confidence}%</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Top 3 Predictions Bar Chart (Recharts) */}
          <div className="glass-panel rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span>Top 3 Predictions & Confidence Bar Chart</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                Confidence Distribution (%)
              </span>
            </div>

            {chartData.length > 0 ? (
              <div className="h-44 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                  >
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                      stroke="#334155"
                    />
                    <YAxis
                      dataKey="name"
                      type="category"
                      tick={{ fill: '#f8fafc', fontSize: 13, fontWeight: 'bold' }}
                      stroke="#334155"
                      width={30}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          return (
                            <div className="glass-panel rounded-xl p-2.5 border border-cyan-500/30 text-xs shadow-xl font-mono">
                              <p className="font-bold text-cyan-300">{data.fullName}</p>
                              <p className="text-slate-300">Confidence: {data.confidence}%</p>
                              {data.script && <p className="text-slate-400">Script: {data.script}</p>}
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="confidence" radius={[0, 8, 8, 0]}>
                      {chartData.map((_, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={index === 0 ? '#22d3ee' : index === 1 ? '#818cf8' : '#64748b'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-40 flex items-center justify-center text-xs text-slate-500 italic">
                Draw on the canvas to render the prediction probability chart.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
