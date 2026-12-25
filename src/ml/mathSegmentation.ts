import * as math from 'mathjs';
import { MathSolution, SegmentedSymbol } from '../types';
import { preprocessCanvas } from './preprocessing';
import { predictEMNIST } from './emnistModel';

/**
 * Segments an equation canvas into individual character bounding boxes along the horizontal axis,
 * classifies each using EMNIST + operator morphological rules, joins into expression,
 * and evaluates mathematically using mathjs.
 */

interface RawBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  pixelCount: number;
}

export async function segmentAndSolveMathCanvas(
  canvas: HTMLCanvasElement,
  customExpression?: string
): Promise<MathSolution> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      rawDetectedString: '',
      sanitizedExpression: '',
      result: 0,
      isSuccess: false,
      errorMessage: 'Could not access canvas context.',
      steps: [],
      symbols: [],
    };
  }

  // If user provided or edited expression manually
  if (customExpression !== undefined) {
    return solveExpressionString(customExpression, []);
  }

  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // 1. Column-wise projection to find separated character spans
  const colCounts = new Array(width).fill(0);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const idx = (y * width + x) * 4;
      const brightness = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      if (brightness > 40) {
        colCounts[x]++;
      }
    }
  }

  // Find character spans along X axis
  const spans: { start: number; end: number }[] = [];
  let inSpan = false;
  let spanStart = 0;
  const GAP_THRESHOLD = 5; // minimum blank columns to separate characters
  let blankCount = 0;

  for (let x = 0; x < width; x++) {
    if (colCounts[x] > 2) {
      if (!inSpan) {
        inSpan = true;
        spanStart = x;
      }
      blankCount = 0;
    } else {
      if (inSpan) {
        blankCount++;
        if (blankCount >= GAP_THRESHOLD || x === width - 1) {
          const end = x - blankCount;
          if (end - spanStart >= 3) {
            spans.push({ start: spanStart, end });
          }
          inSpan = false;
          blankCount = 0;
        }
      }
    }
  }

  if (spans.length === 0) {
    return {
      rawDetectedString: '',
      sanitizedExpression: '',
      result: 0,
      isSuccess: false,
      errorMessage: 'No drawn math expression detected. Draw numbers and operators (e.g., 12+5*2) on the canvas.',
      steps: [],
      symbols: [],
    };
  }

  // 2. Refine bounding boxes for each span
  const rawBoxes: RawBox[] = [];
  for (const span of spans) {
    let minY = height;
    let maxY = -1;
    let pCount = 0;

    for (let x = span.start; x <= span.end; x++) {
      for (let y = 0; y < height; y++) {
        const idx = (y * width + x) * 4;
        const brightness = Math.max(data[idx], data[idx + 1], data[idx + 2]);
        if (brightness > 40) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          pCount++;
        }
      }
    }

    if (maxY > minY && pCount > 15) {
      // Add padding
      const pad = 4;
      rawBoxes.push({
        minX: Math.max(0, span.start - pad),
        maxX: Math.min(width - 1, span.end + pad),
        minY: Math.max(0, minY - pad),
        maxY: Math.min(height - 1, maxY + pad),
        pixelCount: pCount,
      });
    }
  }

  // 3. Process each character crop and recognize
  const symbols: SegmentedSymbol[] = [];
  let detectedChars = '';

  for (let i = 0; i < rawBoxes.length; i++) {
    const box = rawBoxes[i];
    const bWidth = box.maxX - box.minX + 1;
    const bHeight = box.maxY - box.minY + 1;

    // Create sub-canvas for this symbol
    const subCanvas = document.createElement('canvas');
    subCanvas.width = bWidth;
    subCanvas.height = bHeight;
    const subCtx = subCanvas.getContext('2d');
    if (!subCtx) continue;

    subCtx.fillStyle = '#000000';
    subCtx.fillRect(0, 0, bWidth, bHeight);
    subCtx.drawImage(
      canvas,
      box.minX,
      box.minY,
      bWidth,
      bHeight,
      0,
      0,
      bWidth,
      bHeight
    );

    const dataUrl = subCanvas.toDataURL('image/png');

    // Check operator morphology
    const op = detectOperator(subCanvas, bWidth, bHeight, height);

    let recognizedChar = '';
    let category: 'Digit' | 'Operator' | 'Capital' | 'Small' = 'Digit';
    let confidence = 95;

    if (op) {
      recognizedChar = op.char;
      category = 'Operator';
      confidence = op.confidence;
    } else {
      // Use EMNIST preprocessing & model
      const { tensorData, info } = preprocessCanvas(subCanvas);
      if (info.hasStroke) {
        const preds = await predictEMNIST(tensorData, info.aspectRatio, bHeight, height);
        if (preds.length > 0) {
          const top = preds[0];
          // Filter math-friendly characters:
          // If predicted 'x' or 'X' in math context -> '*'
          if (top.char.toLowerCase() === 'x') {
            recognizedChar = '*';
            category = 'Operator';
          } else if (top.char === 't' || top.char === 'T') {
            // Check if '+'
            recognizedChar = '+';
            category = 'Operator';
          } else if (top.char === 'o' || top.char === 'O' || top.char === 'D') {
            recognizedChar = '0';
            category = 'Digit';
          } else if (top.char === 'I' || top.char === 'l') {
            recognizedChar = '1';
            category = 'Digit';
          } else if (top.char === 'S' || top.char === 's') {
            recognizedChar = '5';
            category = 'Digit';
          } else if (top.char === 'Z' || top.char === 'z') {
            recognizedChar = '2';
            category = 'Digit';
          } else {
            recognizedChar = top.char;
            category = top.category === 'Digit' ? 'Digit' : 'Operator';
          }
          confidence = top.confidence;
        }
      }
    }

    if (!recognizedChar) {
      recognizedChar = '?';
    }

    detectedChars += recognizedChar;
    symbols.push({
      id: `sym-${i}`,
      index: i,
      box: { x: box.minX, y: box.minY, width: bWidth, height: bHeight },
      dataUrl,
      recognizedChar,
      category,
      confidence,
    });
  }

  return solveExpressionString(detectedChars, symbols);
}

/**
 * Detects common math operators using geometry and stroke analysis
 */
function detectOperator(
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  canvasHeight: number
): { char: string; confidence: number } | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const aspect = w / Math.max(1, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Single horizontal line -> '-' (Minus)
  if (aspect > 1.8 && h < 24) {
    return { char: '-', confidence: 97.4 };
  }

  // Small dot -> '.' (Decimal point)
  if (w < 16 && h < 16) {
    return { char: '.', confidence: 96.0 };
  }

  // Check for two horizontal bars -> '=' (Equal sign)
  // Divide into upper half and lower half
  const halfH = Math.floor(h / 2);
  let upperCount = 0;
  let lowerCount = 0;
  let midGapCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const b = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      if (b > 40) {
        if (y < halfH - 3) upperCount++;
        else if (y > halfH + 3) lowerCount++;
        else midGapCount++;
      }
    }
  }

  if (upperCount > 15 && lowerCount > 15 && midGapCount < (upperCount + lowerCount) * 0.18 && aspect > 0.9) {
    return { char: '=', confidence: 96.5 };
  }

  // Slash '/' check: diagonal stroke
  if (aspect > 0.35 && aspect < 0.85 && h > 28) {
    let topHalfLeft = 0;
    let topHalfRight = 0;
    let botHalfLeft = 0;
    let botHalfRight = 0;
    const midX = Math.floor(w / 2);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (Math.max(data[idx], data[idx + 1], data[idx + 2]) > 40) {
          if (y < halfH) {
            if (x < midX) topHalfLeft++;
            else topHalfRight++;
          } else {
            if (x < midX) botHalfLeft++;
            else botHalfRight++;
          }
        }
      }
    }

    if (topHalfRight > topHalfLeft * 2 && botHalfLeft > botHalfRight * 2) {
      return { char: '/', confidence: 95.8 };
    }
  }

  // Plus '+' check: symmetry with high vertical and horizontal middle stroke
  if (aspect >= 0.7 && aspect <= 1.4 && w > 14 && h > 14) {
    const midX = Math.floor(w / 2);
    const midY = Math.floor(h / 2);
    let crossCoverage = 0;
    let totalBright = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (Math.max(data[idx], data[idx + 1], data[idx + 2]) > 40) {
          totalBright++;
          if (Math.abs(x - midX) <= 3 || Math.abs(y - midY) <= 3) {
            crossCoverage++;
          }
        }
      }
    }

    if (totalBright > 20 && crossCoverage / totalBright > 0.78) {
      return { char: '+', confidence: 98.1 };
    }
  }

  return null;
}

/**
 * Solves a mathematical expression string using mathjs and builds PEMDAS breakdown steps
 */
export function solveExpressionString(
  rawStr: string,
  symbols: SegmentedSymbol[] = []
): MathSolution {
  // Clean up string: remove '=' if at end, replace unicode operators
  let cleaned = rawStr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .trim();

  // If ends with '=', remove it for evaluation
  if (cleaned.endsWith('=')) {
    cleaned = cleaned.slice(0, -1).trim();
  }

  if (!cleaned) {
    return {
      rawDetectedString: rawStr,
      sanitizedExpression: '',
      result: '',
      isSuccess: false,
      errorMessage: 'Expression is empty.',
      steps: [],
      symbols,
    };
  }

  // Generate PEMDAS step-by-step breakdown
  const steps: {
    stepNumber: number;
    title: string;
    expression: string;
    explanation: string;
  }[] = [];

  try {
    // Validate character set: allow digits, +, -, *, /, (, ), ., spaces
    const safeRegex = /^[\d+\-*/().\s^%]+$/;
    if (!safeRegex.test(cleaned)) {
      throw new Error(`Expression contains unsupported characters: "${cleaned}"`);
    }

    // Step 1: Initial detected expression
    steps.push({
      stepNumber: 1,
      title: 'Parsed Equation',
      expression: cleaned,
      explanation: 'Extracted mathematical tokens from handwriting segmentation.',
    });

    // Parentheses check
    let currExpr = cleaned;
    let stepNum = 2;

    // Check parentheses evaluation
    const parenMatch = currExpr.match(/\(([^()]+)\)/);
    if (parenMatch) {
      const inside = parenMatch[1];
      const parenVal = math.evaluate(inside);
      currExpr = currExpr.replace(parenMatch[0], parenVal.toString());
      steps.push({
        stepNumber: stepNum++,
        title: 'Parentheses Evaluation',
        expression: currExpr,
        explanation: `Evaluated group (${inside}) = ${parenVal}.`,
      });
    }

    // Check multiplication & division
    const mulDivMatch = currExpr.match(/(\d+(?:\.\d+)?)\s*([*/])\s*(\d+(?:\.\d+)?)/);
    if (mulDivMatch) {
      const num1 = parseFloat(mulDivMatch[1]);
      const op = mulDivMatch[2];
      const num2 = parseFloat(mulDivMatch[3]);
      const intermediate = op === '*' ? num1 * num2 : num1 / num2;

      const nextExpr = currExpr.replace(mulDivMatch[0], intermediate.toString());
      if (nextExpr !== currExpr) {
        steps.push({
          stepNumber: stepNum++,
          title: `Operator Precedence (${op === '*' ? 'Multiplication' : 'Division'})`,
          expression: nextExpr,
          explanation: `Computed ${mulDivMatch[1]} ${op} ${mulDivMatch[3]} = ${intermediate}.`,
        });
        currExpr = nextExpr;
      }
    }

    // Final evaluation using mathjs
    const evaluated = math.evaluate(cleaned);
    const finalRounded = typeof evaluated === 'number'
      ? Math.round(evaluated * 10000) / 10000
      : String(evaluated);

    steps.push({
      stepNumber: stepNum,
      title: 'Final Solution',
      expression: `${cleaned} = ${finalRounded}`,
      explanation: `Complete evaluated numerical solution.`,
    });

    return {
      rawDetectedString: rawStr,
      sanitizedExpression: cleaned,
      result: finalRounded,
      isSuccess: true,
      steps,
      symbols,
    };
  } catch (err: any) {
    return {
      rawDetectedString: rawStr,
      sanitizedExpression: cleaned,
      result: 'Error',
      isSuccess: false,
      errorMessage: err.message || 'Invalid mathematical expression syntax.',
      steps,
      symbols,
    };
  }
}
