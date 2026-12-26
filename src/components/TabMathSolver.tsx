import React, { useState, useRef, useEffect, useCallback } from 'react';
import { DrawingCanvas } from './DrawingCanvas';
import { segmentAndSolveMathCanvas } from '../ml/mathSegmentation';
import { SUPPORTED_LANGUAGES } from '../services/translatorService';
import { authFetch } from '../services/apiClient';
import { MathSolution } from '../types';
import * as math from 'mathjs';
import {
  Calculator,
  Play,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Layers,
  Share2,
  Copy,
  Check,
  History,
  Code2,
  PenTool,
  Type,
  UploadCloud,
  Image as ImageIcon,
  GraduationCap,
  BookOpen,
  Lightbulb,
  ShieldCheck,
  AlertCircle,
  Volume2,
  ClipboardPaste,
} from 'lucide-react';

interface TabMathSolverProps {
  onSendToTranslator: (text: string) => void;
}

interface MathHistoryItem {
  id: string;
  equation: string;
  result: string | number;
  topic?: string;
  timestamp: string;
}

type InputMode = 'type' | 'draw' | 'photo';
type SyllabusLevel = 'auto' | 'tn_10' | 'tn_12' | 'general';

const TN_SAMPLE_PROBLEMS: {
  label: string;
  level: SyllabusLevel;
  badge: string;
  text: string;
}[] = [
  {
    label: 'Quadratic Eq',
    level: 'tn_10',
    badge: '10th',
    text: 'Solve the quadratic equation 2x² - 5x + 2 = 0 by formula method.',
  },
  {
    label: 'AP Sum',
    level: 'tn_10',
    badge: '10th',
    text: 'Find the sum of the first 20 terms of the arithmetic progression 3, 7, 11, 15, ...',
  },
  {
    label: 'Trig Identity',
    level: 'tn_10',
    badge: '10th',
    text: 'Prove that (sin θ / (1 - cos θ)) + ((1 - cos θ) / sin θ) = 2 cosec θ.',
  },
  {
    label: 'Definite Integral',
    level: 'tn_12',
    badge: '12th',
    text: 'Evaluate ∫₀^(π/2) sin²x dx using properties of definite integrals.',
  },
  {
    label: 'Matrix Inverse',
    level: 'tn_12',
    badge: '12th',
    text: 'Find the inverse of the matrix A = [[2, 3], [1, 4]] using adjoint method.',
  },
  {
    label: 'Diff. Equation',
    level: 'tn_12',
    badge: '12th',
    text: 'Solve the differential equation dy/dx + 2y = e^(3x).',
  },
];

const MATH_SYMBOLS = [
  '²',
  '³',
  '√',
  'π',
  'θ',
  '∫',
  'd/dx',
  '≤',
  '≥',
  '≠',
  '±',
  '∞',
  'sin',
  'cos',
  'tan',
  'log',
  'lim',
  '∑',
];

function mapApiMathToSolution(data: any): MathSolution {
  const rawSteps = Array.isArray(data.detailedSteps)
    ? data.detailedSteps
    : Array.isArray(data.steps)
    ? data.steps.map((s: any, idx: number) =>
        typeof s === 'string'
          ? { title: `Step ${idx + 1}`, expression: data.expression || '', explanation: s }
          : s
      )
    : [];

  const steps =
    rawSteps.length > 0
      ? rawSteps.map((s: any, idx: number) => ({
          stepNumber: idx + 1,
          title: s.title || `Step ${idx + 1}`,
          expression: s.expression || '',
          explanation: s.explanation || '',
        }))
      : [
          {
            stepNumber: 1,
            title: 'Final Result',
            expression: `${data.expression || ''} = ${data.result || ''}`,
            explanation: 'Computed directly from the given expression.',
          },
        ];

  const symbolsList: string[] = Array.isArray(data.detectedSymbols) ? data.detectedSymbols : [];

  return {
    rawDetectedString: data.expression || data.problemStatement || '',
    sanitizedExpression: data.expression || data.problemStatement || '',
    problemStatement: data.problemStatement || data.expression || '',
    topic: data.topic || '',
    syllabusTag: data.syllabusTag || '',
    givenData: Array.isArray(data.givenData) ? data.givenData : [],
    formulasUsed: Array.isArray(data.formulasUsed) ? data.formulasUsed : [],
    result: data.result ?? '',
    latex: data.latex || '',
    isAlgebraic: Boolean(data.isAlgebraic),
    variable: data.variable || '',
    mathjsVerified: Boolean(data.mathjsVerified),
    examTip: data.examTip || '',
    verificationNote: data.verificationNote || '',
    isSuccess: true,
    steps,
    symbols: symbolsList.map((s: string, idx: number) => ({
      id: `sym-${idx}`,
      index: idx,
      box: { x: 0, y: 0, width: 30, height: 30 },
      dataUrl: '',
      recognizedChar: s,
      category: 'Digit',
      confidence: 99,
    })),
  };
}

export const TabMathSolver: React.FC<TabMathSolverProps> = ({ onSendToTranslator }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const problemTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [inputMode, setInputMode] = useState<InputMode>('type');
  const [syllabusLevel, setSyllabusLevel] = useState<SyllabusLevel>('auto');
  const [explanationLang, setExplanationLang] = useState<string>('English');
  const [problemText, setProblemText] = useState<string>('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [solution, setSolution] = useState<MathSolution | null>(null);
  const [isSolving, setIsSolving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [editableExpression, setEditableExpression] = useState('');
  const [detectedSymbolsList, setDetectedSymbolsList] = useState<string[]>([]);
  const [engineUsed, setEngineUsed] = useState<string>('');
  const [copiedField, setCopiedField] = useState<'result' | 'equation' | 'steps' | null>(null);
  const [history, setHistory] = useState<MathHistoryItem[]>([]);

  const handlePhotoFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid image file (PNG, JPG, WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      setPhotoPreview(dataUrl);
      setInputMode('photo');
      setErrorMsg('');
    };
    reader.readAsDataURL(file);
  }, []);

  // Support Ctrl+V image pasting when in Photo mode
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (inputMode !== 'photo') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handlePhotoFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [inputMode, handlePhotoFile]);

  const insertSymbol = (sym: string) => {
    const el = problemTextareaRef.current;
    if (!el) {
      setProblemText((prev) => prev + sym);
      return;
    }
    const start = el.selectionStart ?? problemText.length;
    const end = el.selectionEnd ?? problemText.length;
    const next = problemText.slice(0, start) + sym + problemText.slice(end);
    setProblemText(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + sym.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  // Solve math problem from Type, Draw, or Photo mode
  const handleSolve = async (overrideText?: string, overrideLevel?: SyllabusLevel) => {
    setErrorMsg('');
    const activeText = (overrideText ?? problemText).trim();
    const activeLevel = overrideLevel ?? syllabusLevel;

    if (inputMode === 'type' && !overrideText && !activeText) {
      setErrorMsg('Please enter or select a math question to solve.');
      return;
    }
    if (inputMode === 'photo' && !overrideText && !photoPreview) {
      setErrorMsg('Please upload or paste a photo of the math question.');
      return;
    }
    if (inputMode === 'draw' && !overrideText && !canvasRef.current) {
      setErrorMsg('Please draw an equation on the canvas first.');
      return;
    }

    setIsSolving(true);
    try {
      let imageBase64: string | undefined;
      if (!overrideText) {
        if (inputMode === 'draw' && canvasRef.current) {
          imageBase64 = canvasRef.current.toDataURL('image/jpeg', 0.85);
        } else if (inputMode === 'photo' && photoPreview) {
          imageBase64 = photoPreview;
        }
      }

      const payload = {
        imageBase64,
        problemText: overrideText ? activeText : inputMode === 'type' ? activeText : activeText || undefined,
        syllabusLevel: activeLevel,
        explanationLang,
      };

      let solved = false;
      let serverError = '';

      try {
        const res = await authFetch('/api/vision/solve-math', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const json = await res.json();
        if (res.ok && json.success && json.data) {
          const mapped = mapApiMathToSolution(json.data);
          setSolution(mapped);
          setEditableExpression(mapped.sanitizedExpression || mapped.rawDetectedString);
          setDetectedSymbolsList(
            Array.isArray(json.data.detectedSymbols) ? json.data.detectedSymbols : []
          );
          setEngineUsed(
            json.modelUsed ? `Step-by-Step AI (${json.modelUsed})` : 'Step-by-Step AI'
          );

          setHistory((prev) =>
            [
              {
                id: Date.now().toString(),
                equation: mapped.problemStatement || mapped.sanitizedExpression,
                result: mapped.result,
                topic: mapped.topic,
                timestamp: new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              },
              ...prev.filter((p) => p.equation !== (mapped.problemStatement || mapped.sanitizedExpression)),
            ].slice(0, 8)
          );

          solved = true;
        } else {
          serverError = json.error || 'Unable to solve this problem right now.';
        }
      } catch (apiErr: any) {
        serverError = apiErr?.message || 'Unable to reach math solver service.';
      }

      // Fallback to local math.js parser ONLY for simple drawn arithmetic canvas or pure arithmetic text
      if (!solved) {
        if (inputMode === 'draw' && canvasRef.current && !overrideText) {
          const result = await segmentAndSolveMathCanvas(canvasRef.current);
          setSolution(result);
          setEditableExpression(result.sanitizedExpression || result.rawDetectedString);
          setEngineUsed('math.js local parser');
          if (result.symbols && result.symbols.length > 0) {
            setDetectedSymbolsList(result.symbols.map((s) => s.recognizedChar));
          }
          if (result.isSuccess) {
            setHistory((prev) =>
              [
                {
                  id: Date.now().toString(),
                  equation: result.sanitizedExpression || result.rawDetectedString,
                  result: result.result,
                  timestamp: new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                },
                ...prev,
              ].slice(0, 8)
            );
            solved = true;
          }
        }

        if (!solved && serverError) {
          setErrorMsg(serverError);
        }
      }
    } catch (err: any) {
      console.error('Math solve error:', err);
      setErrorMsg(err?.message || 'Failed to solve the math question.');
    } finally {
      setIsSolving(false);
    }
  };

  // Live recalculate with math.js if user types/edits simple expression in output box
  const handleRecalculate = (newExpr: string) => {
    setEditableExpression(newExpr);
    if (!newExpr.trim()) return;

    try {
      const evaluated = math.evaluate(newExpr);
      const formattedResult =
        typeof evaluated === 'number'
          ? Math.round(evaluated * 10000) / 10000
          : String(evaluated);

      setSolution((prev) => ({
        rawDetectedString: newExpr,
        sanitizedExpression: newExpr,
        problemStatement: newExpr,
        topic: 'Arithmetic Evaluation',
        syllabusTag: prev?.syllabusTag || 'Instant Calc',
        result: formattedResult,
        isSuccess: true,
        mathjsVerified: true,
        steps: [
          {
            stepNumber: 1,
            title: 'Expression Evaluation',
            expression: `${newExpr} = ${formattedResult}`,
            explanation: 'Evaluated instantly with math.js engine.',
          },
        ],
        symbols: prev?.symbols || [],
      }));
      setEngineUsed('math.js live parser');
    } catch {
      // Do not overwrite rich algebraic solution when user edits text
    }
  };

  const handleClear = () => {
    setSolution(null);
    setEditableExpression('');
    setDetectedSymbolsList([]);
    setEngineUsed('');
    setErrorMsg('');
  };

  const copyValue = (text: string, field: 'result' | 'equation' | 'steps') => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const buildFullSolutionText = (sol: MathSolution): string => {
    const parts: string[] = [];
    if (sol.problemStatement) parts.push(`Problem: ${sol.problemStatement}`);
    if (sol.syllabusTag || sol.topic) {
      parts.push(`[${[sol.syllabusTag, sol.topic].filter(Boolean).join(' • ')}]`);
    }
    if (sol.givenData && sol.givenData.length > 0) {
      parts.push(`\nGiven:\n${sol.givenData.map((g) => `- ${g}`).join('\n')}`);
    }
    if (sol.formulasUsed && sol.formulasUsed.length > 0) {
      parts.push(`\nFormulas Used:\n${sol.formulasUsed.map((f) => `- ${f}`).join('\n')}`);
    }
    if (sol.steps.length > 0) {
      parts.push(
        `\nStep-by-Step Solution:\n${sol.steps
          .map(
            (s) =>
              `Step ${s.stepNumber}: ${s.title}\n  ${s.expression}\n  ${s.explanation}`
          )
          .join('\n\n')}`
      );
    }
    parts.push(`\nFinal Answer: ${sol.result}`);
    if (sol.examTip) parts.push(`\nExam Tip: ${sol.examTip}`);
    return parts.join('\n');
  };

  const handleSpeakSolution = () => {
    if (!solution || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const narration = [
      `Final answer is ${solution.result}.`,
      ...solution.steps.map((s) => `Step ${s.stepNumber}: ${s.title}. ${s.explanation}`),
    ].join(' ');
    const utterance = new SpeechSynthesisUtterance(narration);
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  };

  const mathPresets = [
    {
      label: '12+5*2',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.font = 'bold 42px monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('12 + 5 * 2', w * 0.17, h * 0.56);
      },
    },
    {
      label: 'x²-5x+6=0',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.font = 'bold 38px monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('x² - 5x + 6 = 0', w * 0.10, h * 0.56);
      },
    },
    {
      label: '∫ 2x dx',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.font = 'bold 44px serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('∫ 2x dx', w * 0.25, h * 0.56);
      },
    },
    {
      label: 'sin30°+cos60°',
      action: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.font = 'bold 30px monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('sin30° + cos60°', w * 0.10, h * 0.56);
      },
    },
  ];

  return (
    <div id="tab-math-solver" className="w-full max-w-6xl mx-auto space-y-5">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl glass-card text-xs text-slate-300">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="font-semibold text-cyan-300">
            Step-by-Step Math Solver (TN 10th &amp; 12th Board Ready):
          </span>
          <span className="text-slate-400">
            Algebra, Trigonometry, Matrices, Vectors, Calculus &amp; Diff. Equations
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 border border-slate-700">
            Type • Draw • Photo
          </span>
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT SIDE: Input Controls (Type / Draw / Photo) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
            {/* Input Mode Switcher */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
              {[
                { id: 'type' as InputMode, label: 'Type Question', Icon: Type },
                { id: 'draw' as InputMode, label: 'Draw', Icon: PenTool },
                { id: 'photo' as InputMode, label: 'Upload Photo', Icon: ImageIcon },
              ].map(({ id, label, Icon }) => {
                const active = inputMode === id;
                return (
                  <button
                    key={id}
                    id={`math-mode-${id}`}
                    type="button"
                    onClick={() => {
                      setInputMode(id);
                      setErrorMsg('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-cyan-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Syllabus Level & Explain Language */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                  Syllabus Level
                </label>
                <select
                  id="math-syllabus-select"
                  value={syllabusLevel}
                  onChange={(e) => setSyllabusLevel(e.target.value as SyllabusLevel)}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  <option value="auto" className="bg-slate-900">Auto (TN 10th / 12th Friendly)</option>
                  <option value="tn_10" className="bg-slate-900">TN 10th Std (SSLC)</option>
                  <option value="tn_12" className="bg-slate-900">TN 12th Std (HSC)</option>
                  <option value="general" className="bg-slate-900">General Math</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                  Explain Steps In
                </label>
                <select
                  id="math-explain-lang-select"
                  value={explanationLang}
                  onChange={(e) => setExplanationLang(e.target.value)}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.name} className="bg-slate-900">
                      {lang.name} ({lang.nativeName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* MODE 1: TYPE / PASTE QUESTION */}
            {inputMode === 'type' && (
              <div className="space-y-3">
                <textarea
                  ref={problemTextareaRef}
                  id="math-problem-textarea"
                  rows={4}
                  value={problemText}
                  onChange={(e) => setProblemText(e.target.value)}
                  placeholder="Type or paste any 10th/12th math question...&#10;e.g. Find the inverse of A = [[2,3],[1,4]] or Solve 2x² - 5x + 2 = 0"
                  className="w-full glass-input rounded-xl p-3.5 text-sm text-white placeholder-slate-500 font-mono leading-relaxed outline-none resize-y border border-slate-700 focus:border-cyan-500"
                />

                {/* Symbol Insertion Toolbar */}
                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                    Quick Math Symbols
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {MATH_SYMBOLS.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => insertSymbol(sym)}
                        className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-mono text-cyan-300 hover:text-white cursor-pointer transition-colors"
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* MODE 2: DRAW EQUATION */}
            {inputMode === 'draw' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-400">
                  Draw any arithmetic, algebra, trig, or calculus expression below:
                </p>
                <DrawingCanvas
                  id="math-canvas"
                  width={460}
                  height={240}
                  brushSize={16}
                  onStrokeEnd={(canvas) => {
                    canvasRef.current = canvas;
                  }}
                  onClear={handleClear}
                  presetTemplates={mathPresets}
                />
              </div>
            )}

            {/* MODE 3: PHOTO / TEXTBOOK UPLOAD */}
            {inputMode === 'photo' && (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    if (e.target.files?.[0]) handlePhotoFile(e.target.files[0]);
                  }}
                  className="hidden"
                />
                <div
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files?.[0]) handlePhotoFile(e.dataTransfer.files[0]);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                    isDragging
                      ? 'border-cyan-400 bg-cyan-950/30'
                      : 'border-slate-700 hover:border-cyan-500/50 bg-slate-950/40'
                  }`}
                >
                  {photoPreview ? (
                    <div className="space-y-2 w-full">
                      <img
                        src={photoPreview}
                        alt="Uploaded math question"
                        className="max-h-52 mx-auto rounded-xl object-contain border border-slate-700"
                      />
                      <span className="text-[11px] font-mono text-cyan-400 block">
                        Tap or paste (Ctrl+V) to change photo
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2 py-3">
                      <div className="w-12 h-12 rounded-xl bg-cyan-950/60 border border-cyan-800/50 flex items-center justify-center mx-auto text-cyan-400">
                        <UploadCloud className="w-6 h-6" />
                      </div>
                      <span className="text-sm font-semibold text-slate-200 block">
                        Upload textbook or notebook photo
                      </span>
                      <span className="text-xs text-slate-400 flex items-center justify-center gap-1">
                        <ClipboardPaste className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Supports Ctrl+V screenshot paste</span>
                      </span>
                    </div>
                  )}
                </div>

                <input
                  type="text"
                  value={problemText}
                  onChange={(e) => setProblemText(e.target.value)}
                  placeholder="Optional hint (e.g. 'solve part (ii)' or 'use Cramer's rule')"
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 border border-slate-700 outline-none"
                />
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Primary Solve Button */}
            <button
              id="math-solve-btn"
              type="button"
              onClick={() => handleSolve()}
              disabled={isSolving}
              className="w-full py-3 px-6 rounded-xl bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSolving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Solving Step-by-Step...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Solve Step-by-Step</span>
                </>
              )}
            </button>
          </div>

          {/* TN 10th & 12th Quick Sample Problems */}
          <div className="glass-panel rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
                <span>Try TN 10th / 12th Examples</span>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {TN_SAMPLE_PROBLEMS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  disabled={isSolving}
                  onClick={() => {
                    setInputMode('type');
                    setSyllabusLevel(sample.level);
                    setProblemText(sample.text);
                    handleSolve(sample.text, sample.level);
                  }}
                  className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/40 text-left transition-all cursor-pointer disabled:opacity-50 flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-medium text-slate-200 truncate">
                    {sample.label}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                      sample.level === 'tn_10'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                    }`}
                  >
                    {sample.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT SIDE: Textbook-Style Step-by-Step Solution */}
        <div className="lg:col-span-7 space-y-4">
          {!solution ? (
            <div className="glass-panel-glow rounded-2xl p-8 flex flex-col items-center justify-center text-center space-y-3 min-h-[320px]">
              <div className="w-14 h-14 rounded-2xl bg-cyan-950/60 border border-cyan-800/50 flex items-center justify-center text-cyan-400">
                <Calculator className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-white">
                Step-by-Step Math Tutor Ready
              </h3>
              <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                Type a problem, draw an equation, or upload a photo of any textbook question—including{' '}
                <strong className="text-cyan-300">TN 10th &amp; 12th State Board</strong> chapters—and get every formula, intermediate step, final answer, and exam tip explained clearly.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Top Final Answer Card */}
              <div className="glass-panel-glow rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center flex-wrap gap-2">
                    {solution.syllabusTag && (
                      <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
                        <GraduationCap className="w-3 h-3" />
                        <span>{solution.syllabusTag}</span>
                      </span>
                    )}
                    {solution.topic && (
                      <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        {solution.topic}
                      </span>
                    )}
                  </div>
                  {engineUsed && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
                      {engineUsed}
                    </span>
                  )}
                </div>

                {/* Problem Statement */}
                {solution.problemStatement && (
                  <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs sm:text-sm text-slate-200 font-mono leading-relaxed">
                    <span className="text-slate-500 text-[10px] uppercase tracking-wider block mb-1">
                      Question
                    </span>
                    {solution.problemStatement}
                  </div>
                )}

                {/* Highlighted Final Answer */}
                <div className="p-4 rounded-xl bg-emerald-950/25 border border-emerald-500/35 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Final Answer</span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={handleSpeakSolution}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>Listen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyValue(String(solution.result), 'result')}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'result' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedField === 'result' ? 'Copied' : 'Answer'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyValue(buildFullSolutionText(solution), 'steps')}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'steps' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedField === 'steps' ? 'Copied' : 'All Steps'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-xl sm:text-2xl font-mono font-black text-emerald-300 break-words">
                    {solution.result}
                  </div>
                  {solution.latex && (
                    <div className="pt-1.5 border-t border-emerald-500/20 flex items-center gap-2 text-xs font-mono text-slate-400 overflow-x-auto">
                      <Code2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <code className="text-indigo-300 whitespace-nowrap">{solution.latex}</code>
                    </div>
                  )}
                </div>

                {/* Quick Arithmetic Live Edit */}
                {!solution.isAlgebraic && editableExpression && !/[a-zA-Z]{3,}/.test(editableExpression) && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editableExpression}
                      onChange={(e) => handleRecalculate(e.target.value)}
                      className="flex-1 glass-input rounded-xl px-3 py-2 text-xs font-mono text-white border border-slate-700 outline-none"
                    />
                    <span className="text-[10px] font-mono text-slate-500">live calc</span>
                  </div>
                )}

                <button
                  id="math-send-to-translator-btn"
                  type="button"
                  onClick={() => onSendToTranslator(buildFullSolutionText(solution))}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Send Full Solution to Translator (Tab 4)</span>
                </button>
              </div>

              {/* Given Data & Formulas Used */}
              {((solution.givenData && solution.givenData.length > 0) ||
                (solution.formulasUsed && solution.formulasUsed.length > 0)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {solution.givenData && solution.givenData.length > 0 && (
                    <div className="glass-panel rounded-2xl p-4 space-y-2">
                      <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-300">
                        Given Data
                      </h4>
                      <ul className="space-y-1 text-xs text-slate-200 font-mono">
                        {solution.givenData.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="text-cyan-400">•</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {solution.formulasUsed && solution.formulasUsed.length > 0 && (
                    <div className="glass-panel rounded-2xl p-4 space-y-2">
                      <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Formulas &amp; Theorems Used</span>
                      </h4>
                      <ul className="space-y-1 text-xs text-indigo-200 font-mono">
                        {solution.formulasUsed.map((formula, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="text-indigo-400">→</span>
                            <span>{formula}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Step-by-Step Breakdown */}
              {solution.steps.length > 0 && (
                <div className="glass-panel rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-cyan-400" />
                      <span>Step-by-Step Textbook Explanation ({solution.steps.length} Steps)</span>
                    </h3>
                  </div>

                  <div className="space-y-3">
                    {solution.steps.map((step) => (
                      <div
                        key={step.stepNumber}
                        className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start gap-3"
                      >
                        <div className="w-7 h-7 rounded-lg bg-cyan-950 border border-cyan-700/60 text-cyan-300 font-mono font-bold flex items-center justify-center shrink-0 text-xs">
                          {step.stepNumber}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="text-xs font-bold text-slate-100">
                            {step.title}
                          </div>
                          {step.expression && (
                            <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-xs sm:text-sm font-mono text-cyan-300 overflow-x-auto whitespace-pre-wrap">
                              {step.expression}
                            </div>
                          )}
                          <div className="text-xs text-slate-300 leading-relaxed">
                            {step.explanation}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Exam Tip & Verification Check */}
              {(solution.examTip || solution.verificationNote) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {solution.examTip && (
                    <div className="glass-panel rounded-2xl p-4 border border-amber-500/25 space-y-1.5">
                      <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>Board Exam Tip</span>
                      </h4>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {solution.examTip}
                      </p>
                    </div>
                  )}
                  {solution.verificationNote && (
                    <div className="glass-panel rounded-2xl p-4 border border-emerald-500/25 space-y-1.5">
                      <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Verify Answer</span>
                      </h4>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {solution.verificationNote}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Detected Tokens (compact) */}
              {detectedSymbolsList.length > 0 && (
                <div className="glass-panel rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono text-slate-400">
                      Detected Symbols ({detectedSymbolsList.length})
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedSymbolsList.map((token, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-cyan-300"
                      >
                        {token}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Session History */}
          {history.length > 0 && (
            <div className="glass-panel rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="flex items-center gap-1.5 font-mono">
                  <History className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Recent Problems</span>
                </span>
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[10px] text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setInputMode('type');
                      setProblemText(item.equation);
                      handleSolve(item.equation);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-mono text-slate-200 cursor-pointer shrink-0 max-w-[260px] truncate"
                  >
                    <span className="text-cyan-400">{item.equation.slice(0, 28)}</span>
                    <span className="text-slate-500 mx-1">=</span>
                    <span className="text-emerald-400 font-bold">{String(item.result).slice(0, 14)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
