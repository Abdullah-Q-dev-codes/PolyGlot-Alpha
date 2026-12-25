import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Eraser, RotateCcw, Download, Sparkles, PenTool } from 'lucide-react';

interface DrawingCanvasProps {
  id?: string;
  width?: number;
  height?: number;
  brushSize?: number;
  onStrokeEnd?: (canvas: HTMLCanvasElement) => void;
  onStrokeStart?: () => void;
  onClear?: () => void;
  presetTemplates?: { label: string; action: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }[];
}

export const DrawingCanvas: React.FC<DrawingCanvasProps> = ({
  id = 'drawing-canvas',
  width = 320,
  height = 320,
  brushSize: initialBrush = 20,
  onStrokeEnd,
  onStrokeStart,
  onClear,
  presetTemplates,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const rectRef = useRef<DOMRect | null>(null);

  const [brushSize, setBrushSize] = useState(initialBrush);
  const [canUndo, setCanUndo] = useState(false);

  // Performance refs to bypass React state re-renders during rapid drawing
  const isDrawingRef = useRef(false);
  const brushSizeRef = useRef(initialBrush);
  const brushStyleRef = useRef<'fluid' | 'marker' | 'fine'>('fluid');
  const canUndoRef = useRef(false);
  const [brushStyle, setBrushStyle] = useState<'fluid' | 'marker' | 'fine'>('fluid');
  const [showGrid, setShowGrid] = useState(true);
  const pointsRef = useRef<{ x: number; y: number }[]>([]);
  const lastMidRef = useRef<{ x: number; y: number } | null>(null);
  // GPU-backed offscreen canvas snapshots instead of slow CPU getImageData readbacks
  const historyRef = useRef<HTMLCanvasElement[]>([]);
  const activePointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    brushSizeRef.current = brushSize;
  }, [brushSize]);

  useEffect(() => {
    brushStyleRef.current = brushStyle;
  }, [brushStyle]);

  const getContext = useCallback(() => {
    if (ctxRef.current) return ctxRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    // Do NOT pass willReadFrequently: true — keeping GPU hardware acceleration enabled makes drawing buttery smooth
    const ctx = canvas.getContext('2d', { desynchronized: true }) || canvas.getContext('2d');
    ctxRef.current = ctx;
    return ctx;
  }, []);

  // Initialize canvas with pure black
  const initCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = getContext();
    if (!ctx) return;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    historyRef.current = [];
    if (canUndoRef.current) {
      canUndoRef.current = false;
      setCanUndo(false);
    }
  }, [getContext]);

  useEffect(() => {
    initCanvas();
  }, [initCanvas]);

  // Refresh cached bounding rect on resize/scroll so pointermove never forces layout reflow
  useEffect(() => {
    const invalidateRect = () => {
      rectRef.current = null;
    };
    window.addEventListener('resize', invalidateRect, { passive: true });
    window.addEventListener('scroll', invalidateRect, { passive: true });
    return () => {
      window.removeEventListener('resize', invalidateRect);
      window.removeEventListener('scroll', invalidateRect);
    };
  }, []);

  const saveHistorySnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let snapCanvas: HTMLCanvasElement;
    if (historyRef.current.length >= 20) {
      // Reuse oldest canvas element to avoid allocations
      snapCanvas = historyRef.current.shift()!;
    } else {
      snapCanvas = document.createElement('canvas');
      snapCanvas.width = canvas.width;
      snapCanvas.height = canvas.height;
    }

    const snapCtx = snapCanvas.getContext('2d');
    if (snapCtx) {
      snapCtx.drawImage(canvas, 0, 0);
      historyRef.current.push(snapCanvas);
    }

    // Only trigger React re-render on transition from false -> true
    if (!canUndoRef.current) {
      canUndoRef.current = true;
      setCanUndo(true);
    }
  }, []);

  // Setup 2D drawing context styles once per stroke (not every move event)
  const setupContext = (ctx: CanvasRenderingContext2D) => {
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    const style = brushStyleRef.current;
    if (style === 'fine') {
      ctx.lineWidth = Math.max(6, Math.round(brushSizeRef.current * 0.5));
    } else if (style === 'marker') {
      ctx.lineWidth = Math.round(brushSizeRef.current * 1.3);
    } else {
      ctx.lineWidth = brushSizeRef.current;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  // Pointer Down - Instant start with zero layout thrash or React re-render
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = getContext();
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    rectRef.current = rect;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
    } catch {
      // Ignored
    }

    if (onStrokeStart) onStrokeStart();
    saveHistorySnapshot();

    isDrawingRef.current = true;
    pointsRef.current = [{ x, y }];
    lastMidRef.current = { x, y };

    setupContext(ctx);
    ctx.beginPath();
    ctx.arc(x, y, ctx.lineWidth * 0.5, 0, Math.PI * 2);
    ctx.fill();
  };

  // Pointer Move - Single batched quadratic Bezier path per event, cached rect & ctx
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;

    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx) return;

    let rect = rectRef.current;
    if (!rect) {
      rect = canvas.getBoundingClientRect();
      rectRef.current = rect;
    }
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const left = rect.left;
    const top = rect.top;

    const native = e.nativeEvent as PointerEvent;
    const events =
      typeof native.getCoalescedEvents === 'function'
        ? native.getCoalescedEvents()
        : [native];

    if (events.length === 0) return;

    const pts = pointsRef.current;
    let lastMid = lastMidRef.current;
    let startedPath = false;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const x = (ev.clientX - left) * scaleX;
      const y = (ev.clientY - top) * scaleY;

      const prev = pts[pts.length - 1];
      // Skip sub-pixel duplicate events to keep curve smooth & fast
      if (prev && Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5) {
        continue;
      }

      pts.push({ x, y });

      if (pts.length >= 3) {
        const p1 = pts[pts.length - 2];
        const p2 = pts[pts.length - 1];
        const midX = (p1.x + p2.x) * 0.5;
        const midY = (p1.y + p2.y) * 0.5;

        if (!startedPath) {
          ctx.beginPath();
          if (lastMid) {
            ctx.moveTo(lastMid.x, lastMid.y);
          } else {
            ctx.moveTo(p1.x, p1.y);
          }
          startedPath = true;
        }

        ctx.quadraticCurveTo(p1.x, p1.y, midX, midY);
        lastMid = { x: midX, y: midY };
      } else if (pts.length === 2) {
        const p0 = pts[0];
        const p1 = pts[1];
        const midX = (p0.x + p1.x) * 0.5;
        const midY = (p0.y + p1.y) * 0.5;
        if (!startedPath) {
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          startedPath = true;
        }
        ctx.lineTo(midX, midY);
        lastMid = { x: midX, y: midY };
      }
    }

    if (startedPath) {
      ctx.stroke();
      lastMidRef.current = lastMid;
    }

    // Keep points buffer tiny to avoid memory growth on long strokes
    if (pts.length > 4) {
      pointsRef.current = pts.slice(-2);
    }
  };

  // Pointer Up / Cancel - Complete final tail segment and trigger recognition
  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    const ctx = ctxRef.current;
    const pts = pointsRef.current;
    const lastMid = lastMidRef.current;
    if (ctx && pts.length >= 2 && lastMid) {
      const endPt = pts[pts.length - 1];
      ctx.beginPath();
      ctx.moveTo(lastMid.x, lastMid.y);
      ctx.lineTo(endPt.x, endPt.y);
      ctx.stroke();
    }

    pointsRef.current = [];
    lastMidRef.current = null;

    if (activePointerIdRef.current !== null) {
      try {
        e.currentTarget.releasePointerCapture(activePointerIdRef.current);
      } catch {
        // Safe ignore
      }
      activePointerIdRef.current = null;
    }

    if (canvasRef.current && onStrokeEnd) {
      onStrokeEnd(canvasRef.current);
    }
  };

  const handleClear = () => {
    initCanvas();
    if (onClear) onClear();
  };

  const handleUndo = () => {
    if (historyRef.current.length === 0) return;
    const canvas = canvasRef.current;
    const ctx = getContext();
    if (!canvas || !ctx) return;

    const previous = historyRef.current.pop();
    const nextCanUndo = historyRef.current.length > 0;
    if (canUndoRef.current !== nextCanUndo) {
      canUndoRef.current = nextCanUndo;
      setCanUndo(nextCanUndo);
    }

    if (previous) {
      ctx.drawImage(previous, 0, 0);
      if (onStrokeEnd) onStrokeEnd(canvas);
    }
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `polyglot-vision-drawing-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const applyPreset = (action: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const canvas = canvasRef.current;
    const ctx = getContext();
    if (!canvas || !ctx) return;

    saveHistorySnapshot();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setupContext(ctx);

    action(ctx, canvas.width, canvas.height);

    if (onStrokeEnd) {
      onStrokeEnd(canvas);
    }
  };

  return (
    <div id={`${id}-container`} className="flex flex-col items-center gap-3 select-none">
      {/* Canvas container with neon border and dark backdrop */}
      <div className="relative p-1.5 rounded-2xl bg-gradient-to-b from-cyan-500/30 via-slate-800 to-indigo-500/20 shadow-xl">
        <canvas
          id={id}
          ref={canvasRef}
          width={width}
          height={height}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ touchAction: 'none' }}
          className="rounded-xl cursor-crosshair bg-black block border border-slate-700/60"
        />

        {/* Ambient Grid overlay helper indicator if enabled */}
        {showGrid && (
          <div className="absolute inset-2 pointer-events-none rounded-xl flex items-center justify-center">
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-b border-dashed border-cyan-500/15" />
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 border-r border-dashed border-cyan-500/15" />
            <div className="w-2 h-2 rounded-full bg-cyan-400/30 ring-4 ring-cyan-500/10" />
          </div>
        )}
      </div>

      {/* Canvas Toolbar Controls */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2 px-1">
        {/* Left: Brush styles & slider */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-slate-900/90 p-0.5 rounded-lg border border-slate-700/50 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setBrushStyle('fluid')}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                brushStyle === 'fluid'
                  ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Fluid Ink (Smooth curves)"
            >
              Fluid
            </button>
            <button
              type="button"
              onClick={() => setBrushStyle('marker')}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                brushStyle === 'marker'
                  ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Marker (Bold uniform stroke)"
            >
              Marker
            </button>
            <button
              type="button"
              onClick={() => setBrushStyle('fine')}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                brushStyle === 'fine'
                  ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Fine Pen (Thin crisp stroke)"
            >
              Fine
            </button>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-900/80 px-2 py-1 rounded-lg border border-slate-700/50">
            <PenTool className="w-3 h-3 text-cyan-400" />
            <input
              id={`${id}-brush-slider`}
              type="range"
              min={10}
              max={32}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-14 accent-cyan-400 cursor-pointer h-1 bg-slate-700 rounded-lg"
            />
            <span className="text-[11px] font-mono text-cyan-300 w-4 text-right">{brushSize}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowGrid(!showGrid)}
            className={`px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
              showGrid
                ? 'bg-cyan-950/60 border-cyan-700 text-cyan-300'
                : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-400'
            }`}
            title="Toggle crosshair guidelines"
          >
            Grid
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            id={`${id}-undo-btn`}
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Undo stroke"
            className="px-2.5 py-1 text-xs font-medium text-slate-300 bg-slate-800/90 hover:bg-slate-700 disabled:opacity-30 disabled:pointer-events-none rounded-lg border border-slate-700/80 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Undo</span>
          </button>

          <button
            id={`${id}-clear-btn`}
            type="button"
            onClick={handleClear}
            title="Clear canvas"
            className="px-2.5 py-1 text-xs font-medium text-rose-300 bg-rose-950/40 hover:bg-rose-900/60 rounded-lg border border-rose-800/40 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <Eraser className="w-3 h-3" />
            <span>Clear</span>
          </button>

          <button
            id={`${id}-save-btn`}
            type="button"
            onClick={handleSave}
            title="Save PNG image"
            className="px-2.5 py-1 text-xs font-medium text-cyan-300 bg-cyan-950/40 hover:bg-cyan-900/60 rounded-lg border border-cyan-800/50 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>Save</span>
          </button>
        </div>
      </div>

      {/* Preset handwriting test badges if provided */}
      {presetTemplates && presetTemplates.length > 0 && (
        <div className="w-full flex items-center gap-1.5 flex-wrap pt-1 text-xs text-slate-400">
          <span className="flex items-center gap-1 font-mono text-[11px] text-slate-500">
            <Sparkles className="w-3 h-3 text-amber-400" /> Presets:
          </span>
          {presetTemplates.map((preset, idx) => (
            <button
              key={idx}
              id={`${id}-preset-${idx}`}
              type="button"
              onClick={() => applyPreset(preset.action)}
              className="px-2 py-0.5 text-[11px] font-mono bg-slate-800/90 hover:bg-cyan-950/80 hover:text-cyan-300 hover:border-cyan-700/60 rounded-md border border-slate-700/60 transition-colors text-slate-300 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
