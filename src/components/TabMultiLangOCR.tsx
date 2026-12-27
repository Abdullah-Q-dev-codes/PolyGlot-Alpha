import React, { useState, useRef, useEffect, useCallback } from 'react';
import Tesseract from 'tesseract.js';
import { SUPPORTED_LANGUAGES } from '../services/translatorService';
import { authFetch } from '../services/apiClient';
import { LanguageOption, MultimodalContentType, OCRResult } from '../types';
import {
  extractVisualTelemetry,
  generateCodeSample,
  generateDiagramSample,
  generateMathSample,
  generateNatureSceneSample,
  VisualTelemetry,
} from '../utils/imageFeatureAnalyzer';
import {
  UploadCloud,
  FileText,
  Copy,
  Check,
  Share2,
  Image as ImageIcon,
  Sparkles,
  Loader2,
  AlertCircle,
  Globe,
  RefreshCw,
  Volume2,
  Cpu,
  Tag,
  Lightbulb,
  Code2,
  Calculator,
  Network,
  Trees,
  CheckCircle2,
  Eye,
  ClipboardPaste,
  Camera,
  SwitchCamera,
  X,
} from 'lucide-react';

interface TabMultiLangOCRProps {
  onSendToTranslator: (text: string, sourceLangCode?: string) => void;
  onAnalysisComplete?: (entry: {
    originalText: string;
    translatedText: string;
    fromLanguage: string;
    toLanguage: string;
  }) => void;
}

const CONTENT_TYPE_META: Record<
  MultimodalContentType,
  { label: string; badgeClass: string; Icon: React.FC<{ className?: string }> }
> = {
  text_document: {
    label: 'Text & Document',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    Icon: FileText,
  },
  diagram_chart: {
    label: 'Diagram & Flowchart',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    Icon: Network,
  },
  nature_scene: {
    label: 'Scene & Picture',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    Icon: Trees,
  },
  code_program: {
    label: 'Program & Code',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    Icon: Code2,
  },
  math_problem: {
    label: 'Math Question',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    Icon: Calculator,
  },
  mixed_media: {
    label: 'Mixed Visual & Text',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
    Icon: ImageIcon,
  },
  general_image: {
    label: 'Visual Image',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    Icon: Eye,
  },
};

/**
 * Local heuristic analyzer used when Tesseract.js local-only mode runs
 * so text, code, and math expressions still get a helpful local breakdown.
 */
function buildLocalFallbackAnalysis(
  rawText: string,
  lang: LanguageOption,
  tesseractConf: number,
  telemetry: VisualTelemetry | null
): OCRResult {
  const trimmed = rawText.trim();
  const isCodeLike =
    /(def |function |const |let |var |import |class |return |print\(|console\.log|\{\s*\n|;\s*$)/m.test(
      trimmed
    );
  const isMathLike =
    /([0-9]+\s*[+\-*/^=]\s*[0-9]+|solve for|equation|hypotenuse|integral|sqrt|\bx\^2\b)/i.test(
      trimmed
    );

  let contentType: MultimodalContentType = 'text_document';
  let contentCategoryLabel = 'Text Document (Local LSTM)';
  let simplifiedExplanation = '';

  if (!trimmed) {
    contentType = telemetry?.colorfulness && telemetry.colorfulness > 25 ? 'nature_scene' : 'general_image';
    contentCategoryLabel = telemetry?.preliminaryProfile || 'Visual Image';
    simplifiedExplanation =
      'No readable text was detected by the local Tesseract LSTM engine. Switch Engine to "Hybrid AI" or "Vision AI" to analyze pictures, diagrams, nature scenes, code, and math visually.';
  } else if (isCodeLike) {
    contentType = 'code_program';
    contentCategoryLabel = 'Program / Code Snippet (Local LSTM)';
    simplifiedExplanation =
      'Detected programming source code via local OCR. Switch to Hybrid/Vision AI for a full line-by-line code explanation and solution.';
  } else if (isMathLike) {
    contentType = 'math_problem';
    contentCategoryLabel = 'Math Expression / Question (Local LSTM)';
    simplifiedExplanation =
      'Detected mathematical notation via local OCR. Switch to Hybrid/Vision AI or Tab 2 Math Solver for full step-by-step solving.';
  } else {
    const words = trimmed.split(/\s+/).filter(Boolean);
    const preview = words.slice(0, 28).join(' ') + (words.length > 28 ? '...' : '');
    simplifiedExplanation = `Local Tesseract LSTM extracted ${words.length} words (${lang.name} dictionary). Summary preview: "${preview}". Switch to Hybrid/Vision AI for deep simplified explanation.`;
  }

  return {
    extractedText: trimmed,
    contentType,
    contentCategoryLabel,
    simplifiedExplanation,
    keyTakeaways: trimmed
      ? [
          `Detected ${trimmed.split(/\s+/).filter(Boolean).length} words using ${lang.name} LSTM dictionary.`,
          'Processed completely offline in browser WebAssembly threads.',
        ]
      : ['No optical text detected locally; enable Vision AI for visual scene understanding.'],
    visualObjects: [],
    solutionOrAnswer: null,
    detectedLanguage: lang.name,
    detectedLangCode: lang.code,
    script: lang.script,
    confidence: tesseractConf,
    wordCount: trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0,
    entities: [],
    engineUsed: 'Tesseract.js (Local LSTM)',
  };
}

export const TabMultiLangOCR: React.FC<TabMultiLangOCRProps> = ({
  onSendToTranslator,
  onAnalysisComplete,
}) => {
  const [sourceLangCode, setSourceLangCode] = useState<string>('auto');
  const [explanationLang, setExplanationLang] = useState<string>('English');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<VisualTelemetry | null>(null);
  const [extractedText, setExtractedText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressStatus, setProgressStatus] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [copiedField, setCopiedField] = useState<'text' | 'explanation' | 'solution' | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [engineUsed, setEngineUsed] = useState<string>('');
  const [ocrDetails, setOcrDetails] = useState<OCRResult | null>(null);
  const [engineMode, setEngineMode] = useState<'hybrid' | 'vision' | 'tesseract'>('hybrid');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const activeLanguageOption: LanguageOption =
    SUPPORTED_LANGUAGES.find((l) => l.code === sourceLangCode) || SUPPORTED_LANGUAGES[0];

  const runMultimodalAnalysis = useCallback(
    async (
      imgSource: string,
      langHintCode: string = sourceLangCode,
      explLang: string = explanationLang,
      mode: 'hybrid' | 'vision' | 'tesseract' = engineMode
    ) => {
      setIsProcessing(true);
      setProgressStatus('Extracting CV pixel telemetry (edges, color & contrast)...');
      setProgressPercent(12);
      setErrorMsg('');
      setOcrDetails(null);

      // Stage 1: Fast Client-Side Computer Vision Telemetry
      const cvTelemetry = await extractVisualTelemetry(imgSource);
      setTelemetry(cvTelemetry);

      const resolvedLang =
        SUPPORTED_LANGUAGES.find((l) => l.code === langHintCode) || SUPPORTED_LANGUAGES[0];
      const languageHintStr = langHintCode === 'auto' ? 'auto' : resolvedLang.name;

      let success = false;

      // Stage 2: Multimodal Vision AI (Gemini 4 Hydrogen via Interactions API)
      if (mode === 'hybrid' || mode === 'vision') {
        try {
          setProgressStatus('Running Multimodal Vision AI (OCR, Scene, Diagram, Code & Math)...');
          setProgressPercent(42);

          const telemetrySummary = `${cvTelemetry.width}x${cvTelemetry.height}, edgeDensity=${cvTelemetry.edgeDensity}%, colorfulness=${cvTelemetry.colorfulness}%, darkRatio=${cvTelemetry.darkRatio}%, profile=${cvTelemetry.preliminaryProfile}`;

          const res = await authFetch('/api/vision/ocr-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: imgSource,
              languageHint: languageHintStr,
              explanationLang: explLang,
              visualTelemetryHint: telemetrySummary,
            }),
          });

          const json = await res.json();
          if (res.ok && json.success && json.data) {
            const data: OCRResult = json.data;
            setExtractedText(data.extractedText || '');
            setOcrDetails(data);
            setEngineUsed(data.engineUsed || (json.modelUsed ? `Vision AI (${json.modelUsed})` : 'Vision AI'));
            setProgressPercent(100);
            setProgressStatus('Multimodal Analysis Complete');
            success = true;

            if (onAnalysisComplete && (data.extractedText || data.simplifiedExplanation)) {
              const explCode =
                SUPPORTED_LANGUAGES.find((l) => l.name === explLang)?.code || 'en';
              const fromCode = data.detectedLangCode || langHintCode || 'auto';
              onAnalysisComplete({
                originalText: (data.extractedText || '[Image Scene]').trim(),
                translatedText: (data.simplifiedExplanation || data.extractedText || '').trim(),
                fromLanguage: /^[a-zA-Z0-9_-]+$/.test(fromCode) ? fromCode : 'auto',
                toLanguage: explCode,
              });
            }
          } else if (mode === 'vision') {
            setErrorMsg(json.error || 'Vision AI analysis failed. Try Hybrid mode or retry.');
          }
        } catch (visionErr: any) {
          console.warn('Vision AI analysis failed, attempting Tesseract fallback:', visionErr);
          if (mode === 'vision') {
            setErrorMsg(
              visionErr?.message ||
                'Vision AI service is currently unavailable. Switch to Hybrid or Tesseract mode.'
            );
          }
        }
      }

      // Stage 3: Browser-Side Tesseract.js LSTM Fallback
      if (!success && mode !== 'vision') {
        try {
          setProgressStatus(`Initializing Tesseract.js LSTM (${resolvedLang.tesseractCode})...`);
          setProgressPercent(48);

          const result = await Tesseract.recognize(imgSource, resolvedLang.tesseractCode, {
            logger: (m) => {
              if (m.status === 'recognizing text') {
                setProgressStatus('Recognizing optical glyphs locally...');
                setProgressPercent(Math.round(48 + m.progress * 48));
              } else if (m.status === 'loading language traineddata') {
                setProgressStatus(`Fetching LSTM dictionary (${resolvedLang.tesseractCode})...`);
                setProgressPercent(Math.round(25 + m.progress * 20));
              } else {
                setProgressStatus(m.status);
              }
            },
          });

          const rawText = result.data.text.trim();
          const conf = result.data.confidence ? Math.round(result.data.confidence) / 100 : 0.82;
          const fallbackAnalysis = buildLocalFallbackAnalysis(
            rawText,
            resolvedLang,
            conf,
            cvTelemetry
          );

          setExtractedText(fallbackAnalysis.extractedText);
          setOcrDetails(fallbackAnalysis);
          setEngineUsed('Tesseract.js (Local LSTM)');
          setProgressPercent(100);
          setProgressStatus('Local OCR Extraction Complete');
          success = true;

          if (
            onAnalysisComplete &&
            (fallbackAnalysis.extractedText || fallbackAnalysis.simplifiedExplanation)
          ) {
            const explCode =
              SUPPORTED_LANGUAGES.find((l) => l.name === explLang)?.code || 'en';
            onAnalysisComplete({
              originalText: (fallbackAnalysis.extractedText || '[Image Scene]').trim(),
              translatedText: (
                fallbackAnalysis.simplifiedExplanation ||
                fallbackAnalysis.extractedText ||
                ''
              ).trim(),
              fromLanguage: fallbackAnalysis.detectedLangCode || langHintCode || 'auto',
              toLanguage: explCode,
            });
          }
        } catch (err: any) {
          console.error('Tesseract OCR error:', err);
          setErrorMsg(err.message || 'Failed to analyze image.');
        }
      }

      setIsProcessing(false);
    },
    [sourceLangCode, explanationLang, engineMode, onAnalysisComplete]
  );

  const handleFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setErrorMsg('Please select a valid image file (PNG, JPG, WebP, GIF).');
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        setImagePreview(dataUrl);
        runMultimodalAnalysis(dataUrl);
      };
      reader.readAsDataURL(file);
    },
    [runMultimodalAnalysis]
  );

  // Stop live camera stream cleanly
  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
    setIsCameraStarting(false);
  }, []);

  // Cleanup active camera tracks on unmount
  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => track.stop());
        cameraStreamRef.current = null;
      }
    };
  }, []);

  // Bind live MediaStream to <video> element once viewfinder opens
  useEffect(() => {
    if (isCameraOpen && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current;
      videoRef.current.play().catch(() => {
        // Ignore autoplay rejection; user tapped Camera button
      });
    }
  }, [isCameraOpen]);

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user' = facingMode) => {
      setErrorMsg('');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        cameraInputRef.current?.click();
        return;
      }

      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => track.stop());
        cameraStreamRef.current = null;
      }

      setIsCameraStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        cameraStreamRef.current = stream;
        setFacingMode(requestedFacing);
        setIsCameraOpen(true);
      } catch (err: any) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            'Camera permission was denied. Allow camera access in your browser/app settings, or upload a photo instead.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          cameraInputRef.current?.click();
        } else {
          setErrorMsg(
            err?.message || 'Unable to start live camera. You can still upload or snap a photo.'
          );
          cameraInputRef.current?.click();
        }
      } finally {
        setIsCameraStarting(false);
      }
    },
    [facingMode]
  );

  const flipCamera = useCallback(() => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    void startCamera(nextFacing);
  }, [facingMode, startCamera]);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setErrorMsg('Camera is still warming up. Please wait a moment and tap Capture again.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    setImagePreview(dataUrl);
    void runMultimodalAnalysis(dataUrl);
  }, [facingMode, stopCamera, runMultimodalAnalysis]);

  // Support Ctrl+V / Cmd+V screenshot pasting anywhere while Tab 3 is mounted
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            stopCamera();
            handleFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleFile, stopCamera]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleCopy = (value: string, field: 'text' | 'explanation' | 'solution') => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const speakText = (text: string) => {
    if (!text || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  };

  // Load 10-language text OCR sample
  const loadLanguageSampleImage = (lang: LanguageOption) => {
    setSourceLangCode(lang.code);
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 290;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 640, 290);

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(36, 36, 6, 218);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`${lang.name} (${lang.nativeName}) Document Sample`, 60, 72);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 23px sans-serif';
    ctx.fillText(lang.samplePhrase, 60, 128);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '18px sans-serif';
    ctx.fillText(lang.samplePrompt, 60, 182);

    ctx.fillStyle = '#64748b';
    ctx.font = '13px monospace';
    ctx.fillText(`Script: ${lang.script} | PolyGlot Vision OCR`, 60, 232);

    const dataUrl = canvas.toDataURL('image/png');
    setImagePreview(dataUrl);
    runMultimodalAnalysis(dataUrl, lang.code, explanationLang, engineMode);
  };

  // Load rich visual multimodal samples (Nature Scene, Diagram, Code Question, Math Question)
  const loadMultimodalSample = (kind: 'scene' | 'diagram' | 'code' | 'math') => {
    let dataUrl = '';
    if (kind === 'scene') dataUrl = generateNatureSceneSample();
    if (kind === 'diagram') dataUrl = generateDiagramSample();
    if (kind === 'code') dataUrl = generateCodeSample();
    if (kind === 'math') dataUrl = generateMathSample();
    if (!dataUrl) return;

    setSourceLangCode('auto');
    setImagePreview(dataUrl);
    runMultimodalAnalysis(dataUrl, 'auto', explanationLang, engineMode);
  };

  const contentType: MultimodalContentType = ocrDetails?.contentType || 'general_image';
  const typeMeta = CONTENT_TYPE_META[contentType] || CONTENT_TYPE_META.general_image;
  const TypeIcon = typeMeta.Icon;

  const isCodeOrMath = contentType === 'code_program' || contentType === 'math_problem';
  const hasExtractedText = Boolean(extractedText && extractedText.trim().length > 0);

  return (
    <div id="tab-multilang-ocr" className="w-full max-w-6xl mx-auto space-y-5">
      {/* Top Capability Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl glass-card text-xs text-slate-300">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="font-semibold text-cyan-300">Universal Vision OCR &amp; Image Explainer:</span>
          <span className="text-slate-400">
            Extracts &amp; simplifies dense text, explains diagrams &amp; nature pictures, and solves code or math questions
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-slate-400 text-[11px]">
          <ClipboardPaste className="w-3.5 h-3.5 text-cyan-400" />
          <span>Tip: Paste any image with Ctrl+V</span>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Controls, Samples & Image Input */}
        <div className="lg:col-span-5 space-y-5">
          {/* Upload / Drop Zone Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-cyan-400" />
                <span>Any Image Input</span>
              </h3>
              <div className="flex items-center gap-3">
                {imagePreview && (
                  <>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => runMultimodalAnalysis(imagePreview)}
                      className="text-xs text-cyan-300 hover:text-cyan-200 font-mono flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw className={`w-3 h-3 ${isProcessing ? 'animate-spin' : ''}`} />
                      <span>Re-Analyze</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopCamera();
                        setImagePreview(null);
                        setExtractedText('');
                        setOcrDetails(null);
                        setTelemetry(null);
                        setErrorMsg('');
                        setEngineUsed('');
                      }}
                      className="text-xs text-rose-400 hover:text-rose-300 underline font-mono cursor-pointer"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>

            <input
              ref={fileInputRef}
              id="ocr-file-input"
              type="file"
              accept="image/*"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  stopCamera();
                  handleFile(e.target.files[0]);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />

            <input
              ref={cameraInputRef}
              id="ocr-camera-input"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  stopCamera();
                  handleFile(e.target.files[0]);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />

            {/* Side-by-side Upload & Live Camera Controls */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                id="ocr-upload-btn"
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  stopCamera();
                  fileInputRef.current?.click();
                }}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 hover:border-cyan-500/50 text-xs font-semibold text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <UploadCloud className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Upload Image</span>
              </button>

              <button
                id="ocr-camera-btn"
                type="button"
                disabled={isProcessing || isCameraStarting}
                onClick={() => {
                  if (isCameraOpen) {
                    stopCamera();
                  } else {
                    void startCamera(facingMode);
                  }
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  isCameraOpen
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/50 text-rose-200'
                    : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/45 text-cyan-200'
                }`}
              >
                {isCameraStarting ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : isCameraOpen ? (
                  <X className="w-4 h-4 shrink-0" />
                ) : (
                  <Camera className="w-4 h-4 text-cyan-300 shrink-0" />
                )}
                <span>{isCameraOpen ? 'Close Camera' : 'Take Photo'}</span>
              </button>
            </div>

            {isCameraOpen ? (
              <div className="rounded-2xl overflow-hidden border border-cyan-500/50 bg-black space-y-0">
                <div className="relative w-full aspect-[4/3] bg-black flex items-center justify-center overflow-hidden">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      facingMode === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-slate-950/75 border border-cyan-400/40 text-[10px] font-mono text-cyan-200 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                    <span>Live Camera</span>
                  </div>
                </div>

                <div className="p-3 bg-slate-950/95 border-t border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={flipCamera}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                    title="Switch front/back camera"
                  >
                    <SwitchCamera className="w-4 h-4 text-cyan-400" />
                    <span className="hidden sm:inline">Flip</span>
                  </button>

                  <button
                    id="ocr-capture-btn"
                    type="button"
                    onClick={capturePhoto}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-slate-950 text-xs font-bold shadow-lg shadow-cyan-950/40 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Capture &amp; Explain</span>
                  </button>

                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-xs font-medium text-slate-300 hover:text-rose-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div
                id="ocr-drop-zone"
                onDrop={handleDrop}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-cyan-400 bg-cyan-950/30 scale-[1.01]'
                    : 'border-slate-700/80 hover:border-cyan-500/50 hover:bg-slate-800/40 bg-slate-950/40'
                }`}
              >
                {imagePreview ? (
                  <div className="space-y-3 w-full">
                    <div className="relative max-h-60 w-full rounded-xl overflow-hidden border border-slate-700 bg-black flex items-center justify-center">
                      <img
                        src={imagePreview}
                        alt="Uploaded multimodal analysis target"
                        className="max-h-60 max-w-full object-contain"
                      />
                    </div>
                    <p className="text-xs text-cyan-400 font-mono">
                      Click, drop, paste (Ctrl+V), or use Take Photo to replace
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 py-3">
                    <div className="w-14 h-14 rounded-2xl bg-cyan-950/60 border border-cyan-800/50 flex items-center justify-center mx-auto text-cyan-400">
                      <UploadCloud className="w-7 h-7" />
                    </div>
                    <div>
                      <span className="text-sm font-semibold text-slate-200 block">
                        Drop any image, screenshot, diagram, or photo
                      </span>
                      <span className="text-xs text-slate-400 mt-1 block">
                        Or tap Take Photo above to scan live with your camera
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Client-side Computer Vision Telemetry Strip */}
            {telemetry && (
              <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] font-mono text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <span className="text-cyan-300 font-semibold">
                  CV Profile: {telemetry.preliminaryProfile}
                </span>
                <div className="flex items-center gap-2.5 text-slate-400">
                  <span>
                    {telemetry.width}×{telemetry.height}
                  </span>
                  <span>•</span>
                  <span>Edges: {telemetry.edgeDensity}%</span>
                  <span>•</span>
                  <span>Color: {telemetry.colorfulness}%</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Engine, Language & Instant Samples Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            {/* Language Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="ocr-source-language-select"
                  className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 font-mono block"
                >
                  OCR Text Language
                </label>
                <select
                  id="ocr-source-language-select"
                  value={sourceLangCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    setSourceLangCode(code);
                    if (imagePreview) {
                      runMultimodalAnalysis(imagePreview, code, explanationLang, engineMode);
                    }
                  }}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white font-medium bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  <option value="auto" className="bg-slate-900 text-cyan-300">
                    Auto-Detect (Any Script)
                  </option>
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code} className="bg-slate-900 text-white">
                      {lang.name} — {lang.nativeName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ocr-explanation-language-select"
                  className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 font-mono block"
                >
                  Explain In
                </label>
                <select
                  id="ocr-explanation-language-select"
                  value={explanationLang}
                  onChange={(e) => {
                    const nextExplLang = e.target.value;
                    setExplanationLang(nextExplLang);
                    if (imagePreview) {
                      runMultimodalAnalysis(imagePreview, sourceLangCode, nextExplLang, engineMode);
                    }
                  }}
                  className="w-full glass-input rounded-xl px-3 py-2 text-xs text-white font-medium bg-slate-900 border border-slate-700 outline-none cursor-pointer"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.name} className="bg-slate-900 text-white">
                      {lang.name} ({lang.nativeName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* ML Engine Mode Selector */}
            <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400 font-mono flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                <span>ML Pipeline:</span>
              </span>
              <div className="flex items-center gap-1 text-[11px] font-mono">
                {[
                  { id: 'hybrid', label: 'Hybrid (Vision + LSTM)' },
                  { id: 'vision', label: 'Vision AI' },
                  { id: 'tesseract', label: 'Tesseract Only' },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      const nextMode = mode.id as 'hybrid' | 'vision' | 'tesseract';
                      setEngineMode(nextMode);
                      if (imagePreview) {
                        runMultimodalAnalysis(imagePreview, sourceLangCode, explanationLang, nextMode);
                      }
                    }}
                    className={`px-2 py-1 rounded-md transition-colors cursor-pointer border ${
                      engineMode === mode.id
                        ? 'bg-cyan-950 text-cyan-300 border-cyan-600 font-semibold'
                        : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Multimodal Visual Test Samples */}
            <div className="pt-2.5 border-t border-slate-800 space-y-2">
              <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>Test Multimodal Visual Samples:</span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => loadMultimodalSample('scene')}
                  className="px-3 py-2 rounded-xl text-xs font-mono bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border border-emerald-700/50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Trees className="w-3.5 h-3.5 shrink-0" />
                  <span>Mountain &amp; River</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadMultimodalSample('diagram')}
                  className="px-3 py-2 rounded-xl text-xs font-mono bg-violet-950/40 hover:bg-violet-900/50 text-violet-300 border border-violet-700/50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Network className="w-3.5 h-3.5 shrink-0" />
                  <span>System Diagram</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadMultimodalSample('code')}
                  className="px-3 py-2 rounded-xl text-xs font-mono bg-amber-950/40 hover:bg-amber-900/50 text-amber-300 border border-amber-700/50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Code2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Code Question</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadMultimodalSample('math')}
                  className="px-3 py-2 rounded-xl text-xs font-mono bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-700/50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Calculator className="w-3.5 h-3.5 shrink-0" />
                  <span>Math Problem</span>
                </button>
              </div>
            </div>

            {/* 10-Language Text Samples */}
            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <span className="text-[11px] font-mono text-slate-400 block">
                Multi-Language Text Samples (10 Scripts):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    id={`ocr-sample-${lang.code}`}
                    type="button"
                    onClick={() => loadLanguageSampleImage(lang)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-mono transition-all cursor-pointer border ${
                      sourceLangCode === lang.code
                        ? 'bg-cyan-950 text-cyan-300 border-cyan-500/60 font-semibold'
                        : 'bg-slate-900/80 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {lang.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Adaptive Multimodal Analysis & Results */}
        <div className="lg:col-span-7 space-y-5">
          {/* Progress Bar while processing */}
          {isProcessing && (
            <div className="glass-panel-glow rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-cyan-300 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{progressStatus}</span>
                </span>
                <span className="text-cyan-400 font-bold">{progressPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-indigo-400 to-purple-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Empty State Guide before first image */}
          {!isProcessing && !ocrDetails && (
            <div className="glass-panel-glow rounded-2xl p-6 space-y-5">
              <div className="flex items-center gap-2.5 text-cyan-300">
                <Sparkles className="w-5 h-5" />
                <h2 className="text-base font-bold text-white">
                  Upload or Test Any Image to Begin
                </h2>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                This multimodal engine automatically detects what your image contains and adapts its output—extracting text, simplifying complex paragraphs, explaining diagrams or nature photos, and solving programming or math problems.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                    <FileText className="w-4 h-4" />
                    <span>Dense Text &amp; Documents</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Extracts every line across 10+ languages and summarizes what it means in simple words.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <Trees className="w-4 h-4" />
                    <span>Pictures &amp; Nature Scenes</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Identifies trees, mountains, rivers, objects, and explains the scene clearly.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-violet-300">
                    <Network className="w-4 h-4" />
                    <span>Diagrams &amp; Flowcharts</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Breaks down components, connections, and processes step-by-step.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <Code2 className="w-4 h-4" />
                    <span>Programs &amp; Math Questions</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Explains code logic, spots bugs, and solves programming or math questions step-by-step.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Analysis Results */}
          {ocrDetails && (
            <div className="space-y-5">
              {/* Classification & Metadata Header */}
              <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-semibold ${typeMeta.badgeClass}`}
                  >
                    <TypeIcon className="w-3.5 h-3.5" />
                    <span>{ocrDetails.contentCategoryLabel || typeMeta.label}</span>
                  </span>
                  {ocrDetails.detectedLanguage &&
                    ocrDetails.detectedLanguage !== 'None' &&
                    hasExtractedText && (
                      <span className="text-xs font-mono text-slate-300 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                        {ocrDetails.detectedLanguage}
                        {ocrDetails.script ? ` (${ocrDetails.script})` : ''}
                      </span>
                    )}
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  {ocrDetails.confidence !== undefined && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-950/50 text-emerald-300 border border-emerald-800/50">
                      Confidence: {Math.round(ocrDetails.confidence * 100)}%
                    </span>
                  )}
                  {engineUsed && (
                    <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-300 border border-slate-800">
                      {engineUsed}
                    </span>
                  )}
                </div>
              </div>

              {/* 1. Simplified Explanation Card (Always Shown) */}
              <div className="glass-panel-glow rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs uppercase tracking-wider font-mono text-cyan-300 flex items-center gap-1.5 font-semibold">
                    <Lightbulb className="w-4 h-4 text-amber-400" />
                    <span>Simplified Explanation</span>
                  </span>
                  {ocrDetails.simplifiedExplanation && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => speakText(ocrDetails.simplifiedExplanation || '')}
                        className="px-2.5 py-1 text-xs font-medium text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded-lg border border-slate-700/80 transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Listen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(ocrDetails.simplifiedExplanation || '', 'explanation')
                        }
                        className="px-2.5 py-1 text-xs font-medium text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded-lg border border-slate-700/80 transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'explanation' ? (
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
                  )}
                </div>

                <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-line">
                  {ocrDetails.simplifiedExplanation ||
                    'Analysis complete. Inspect the extracted text below.'}
                </p>

                {/* Key Takeaways */}
                {ocrDetails.keyTakeaways && ocrDetails.keyTakeaways.length > 0 && (
                  <div className="pt-3 border-t border-slate-800/90 space-y-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block">
                      Key Takeaways
                    </span>
                    <ul className="space-y-1.5">
                      {ocrDetails.keyTakeaways.map((point, idx) => (
                        <li
                          key={idx}
                          className="text-xs text-slate-200 flex items-start gap-2 leading-relaxed"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Visual Objects / Scene Elements */}
                {ocrDetails.visualObjects && ocrDetails.visualObjects.length > 0 && (
                  <div className="pt-3 border-t border-slate-800/90 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1 mr-1">
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Detected Elements:</span>
                    </span>
                    {ocrDetails.visualObjects.map((obj, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[11px] font-mono text-emerald-300"
                      >
                        {obj}
                      </span>
                    ))}
                  </div>
                )}

                {/* Quick Translate button for non-text scenes */}
                {!hasExtractedText && ocrDetails.simplifiedExplanation && (
                  <div className="pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() =>
                        onSendToTranslator(ocrDetails.simplifiedExplanation || '', 'en')
                      }
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 text-white font-medium text-xs flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Translate Image Explanation in Universal Translator (Tab 4)</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 2. Solution / Answer Card (Shown when Code Question or Math Problem detected) */}
              {ocrDetails.solutionOrAnswer && (
                <div className="glass-panel rounded-2xl p-5 space-y-4 border border-amber-500/25">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs uppercase tracking-wider font-mono text-amber-300 flex items-center gap-1.5 font-semibold">
                      {contentType === 'math_problem' ? (
                        <Calculator className="w-4 h-4" />
                      ) : (
                        <Code2 className="w-4 h-4" />
                      )}
                      <span>{ocrDetails.solutionOrAnswer.title || 'Step-by-Step Solution'}</span>
                    </span>
                    {ocrDetails.solutionOrAnswer.programmingLanguage && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-800/60">
                        {ocrDetails.solutionOrAnswer.programmingLanguage}
                      </span>
                    )}
                  </div>

                  {ocrDetails.solutionOrAnswer.steps.length > 0 && (
                    <ol className="space-y-2">
                      {ocrDetails.solutionOrAnswer.steps.map((step, idx) => (
                        <li
                          key={idx}
                          className="text-xs text-slate-200 flex items-start gap-2.5 leading-relaxed bg-slate-900/60 p-2.5 rounded-xl border border-slate-800/80"
                        >
                          <span className="w-5 h-5 rounded-md bg-amber-500/20 text-amber-300 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  )}

                  {ocrDetails.solutionOrAnswer.finalAnswerOrCode && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                          Final Answer / Code Solution
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              ocrDetails.solutionOrAnswer?.finalAnswerOrCode || '',
                              'solution'
                            )
                          }
                          className="px-2 py-0.5 text-[11px] font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-md border border-slate-700 flex items-center gap-1 cursor-pointer"
                        >
                          {copiedField === 'solution' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                        {ocrDetails.solutionOrAnswer.finalAnswerOrCode}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Extracted Text / Code Transcription Card */}
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs uppercase tracking-wider font-mono text-cyan-400 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>
                      {isCodeOrMath ? 'Extracted Code / Question Text' : 'Extracted Optical Text'}
                    </span>
                  </span>
                  {hasExtractedText && (
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        {extractedText.length} chars
                      </span>
                      {ocrDetails.wordCount !== undefined && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                          {ocrDetails.wordCount} words
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {hasExtractedText ? (
                  <>
                    <div className="relative">
                      <textarea
                        id="ocr-extracted-textarea"
                        rows={isCodeOrMath ? 8 : 6}
                        value={extractedText}
                        onChange={(e) => setExtractedText(e.target.value)}
                        className={`w-full glass-input rounded-xl p-4 pr-32 text-sm text-slate-100 placeholder-slate-500 leading-relaxed outline-none resize-y ${
                          isCodeOrMath ? 'font-mono text-xs' : 'font-sans'
                        }`}
                      />
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => speakText(extractedText)}
                          title="Listen to extracted text"
                          className="px-2 py-1 text-xs font-medium text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded-lg border border-slate-700/80 transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                        </button>
                        <button
                          id="ocr-copy-text-btn"
                          type="button"
                          onClick={() => handleCopy(extractedText, 'text')}
                          title="Copy extracted text"
                          className="px-2.5 py-1 text-xs font-medium text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded-lg border border-slate-700/80 transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          {copiedField === 'text' ? (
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

                    {/* Extracted Entities */}
                    {ocrDetails.entities && ocrDetails.entities.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1 mr-1">
                          <Tag className="w-3 h-3 text-cyan-400" />
                          <span>Key Terms:</span>
                        </span>
                        {ocrDetails.entities.map((ent, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300"
                          >
                            {ent}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Send to Tab 4 Translator */}
                    <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row gap-2">
                      <button
                        id="send-ocr-to-translator-btn"
                        type="button"
                        disabled={!extractedText || isProcessing}
                        onClick={() =>
                          onSendToTranslator(
                            extractedText,
                            ocrDetails.detectedLangCode ||
                              (sourceLangCode === 'auto' ? 'en' : activeLanguageOption.code)
                          )
                        }
                        className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 disabled:opacity-40 disabled:pointer-events-none text-white font-medium text-xs flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/40 transition-all cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Send Extracted Text to Translator (Tab 4)</span>
                      </button>
                      {ocrDetails.simplifiedExplanation && (
                        <button
                          type="button"
                          onClick={() =>
                            onSendToTranslator(ocrDetails.simplifiedExplanation || '', 'en')
                          }
                          className="py-2.5 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                          <span>Translate Explanation</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-400 font-mono bg-slate-900/50 border border-slate-800/80 rounded-xl p-3">
                    No standalone text detected in this visual picture — see the Simplified Explanation &amp; Detected Elements above.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
