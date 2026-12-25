import { PreprocessingInfo } from '../types';

// Reusable offscreen canvases to avoid DOM allocation overhead on every inference
let sharedTemp28Canvas: HTMLCanvasElement | null = null;
let sharedTemp28Ctx: CanvasRenderingContext2D | null = null;
let sharedCompactCanvas: HTMLCanvasElement | null = null;
let sharedCompactCtx: CanvasRenderingContext2D | null = null;
let sharedScanCanvas: HTMLCanvasElement | null = null;
let sharedScanCtx: CanvasRenderingContext2D | null = null;

function getTemp28() {
  if (!sharedTemp28Canvas) {
    sharedTemp28Canvas = document.createElement('canvas');
    sharedTemp28Canvas.width = 28;
    sharedTemp28Canvas.height = 28;
    sharedTemp28Ctx = sharedTemp28Canvas.getContext('2d');
  }
  return { canvas: sharedTemp28Canvas, ctx: sharedTemp28Ctx };
}

function getScanCanvas(w: number, h: number) {
  if (!sharedScanCanvas) {
    sharedScanCanvas = document.createElement('canvas');
    sharedScanCanvas.width = w;
    sharedScanCanvas.height = h;
    sharedScanCtx = sharedScanCanvas.getContext('2d', { willReadFrequently: true });
  } else if (sharedScanCanvas.width !== w || sharedScanCanvas.height !== h) {
    sharedScanCanvas.width = w;
    sharedScanCanvas.height = h;
  }
  return { canvas: sharedScanCanvas, ctx: sharedScanCtx };
}

function getCompactCanvas(size: number) {
  if (!sharedCompactCanvas) {
    sharedCompactCanvas = document.createElement('canvas');
    sharedCompactCanvas.width = size;
    sharedCompactCanvas.height = size;
    sharedCompactCtx = sharedCompactCanvas.getContext('2d');
  } else if (sharedCompactCanvas.width !== size || sharedCompactCanvas.height !== size) {
    sharedCompactCanvas.width = size;
    sharedCompactCanvas.height = size;
  }
  return { canvas: sharedCompactCanvas, ctx: sharedCompactCtx };
}

/**
 * Fast EMNIST canvas preprocessing using reusable offscreen canvases.
 * Scans on a 1/2-resolution staging buffer so main display canvas stays GPU-accelerated.
 */
export function preprocessCanvas(canvas: HTMLCanvasElement): {
  tensorData: Float32Array;
  info: PreprocessingInfo;
} {
  const width = canvas.width;
  const height = canvas.height;

  const emptyResult = {
    tensorData: new Float32Array(28 * 28),
    info: {
      hasStroke: false,
      boundingBox: null,
      aspectRatio: 1,
      centerOfMass: { cx: 14, cy: 14 },
      pixelMatrix28: Array.from({ length: 28 }, () => Array(28).fill(0)),
    },
  };

  // Downscale to half resolution for 4× faster bounding-box scanning without touching GPU main canvas readback
  const scanW = Math.max(64, Math.round(width / 2));
  const scanH = Math.max(64, Math.round(height / 2));
  const { ctx: scanCtx } = getScanCanvas(scanW, scanH);
  if (!scanCtx) return emptyResult;

  scanCtx.fillStyle = '#000000';
  scanCtx.fillRect(0, 0, scanW, scanH);
  scanCtx.drawImage(canvas, 0, 0, scanW, scanH);

  const imgData = scanCtx.getImageData(0, 0, scanW, scanH);
  const data = imgData.data;

  let minX = scanW;
  let minY = scanH;
  let maxX = -1;
  let maxY = -1;
  let totalMass = 0;

  for (let y = 0; y < scanH; y++) {
    const rowOffset = y * scanW * 4;
    for (let x = 0; x < scanW; x++) {
      // Drawn stroke is white on black, so red channel equals brightness
      const brightness = data[rowOffset + x * 4];
      if (brightness > 35) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        totalMass += brightness;
      }
    }
  }

  if (maxX === -1 || maxY === -1 || totalMass < 250) {
    return emptyResult;
  }

  // Scale bounding box back to full canvas coordinates
  const sx = width / scanW;
  const sy = height / scanH;
  const fullMinX = Math.max(0, Math.floor(minX * sx));
  const fullMinY = Math.max(0, Math.floor(minY * sy));
  const fullMaxX = Math.min(width - 1, Math.ceil(maxX * sx));
  const fullMaxY = Math.min(height - 1, Math.ceil(maxY * sy));

  const boxWidth = fullMaxX - fullMinX + 1;
  const boxHeight = fullMaxY - fullMinY + 1;
  const aspectRatio = boxWidth / Math.max(1, boxHeight);

  const { ctx: tempCtx } = getTemp28();
  if (!tempCtx) return emptyResult;

  tempCtx.fillStyle = '#000000';
  tempCtx.fillRect(0, 0, 28, 28);

  // Fit directly from source canvas crop into 20×20 centered inside 28×28 (eliminates intermediate cropCanvas)
  const maxDim = Math.max(boxWidth, boxHeight);
  const scale = 20 / maxDim;
  const scaledW = Math.max(1, Math.round(boxWidth * scale));
  const scaledH = Math.max(1, Math.round(boxHeight * scale));
  const destX = Math.round((28 - scaledW) / 2);
  const destY = Math.round((28 - scaledH) / 2);

  tempCtx.drawImage(
    canvas,
    fullMinX,
    fullMinY,
    boxWidth,
    boxHeight,
    destX,
    destY,
    scaledW,
    scaledH
  );

  const finalData = tempCtx.getImageData(0, 0, 28, 28).data;

  let sumX = 0;
  let sumY = 0;
  let sumMass = 0;
  const rawPixels = new Float32Array(28 * 28);

  for (let y = 0; y < 28; y++) {
    const row = y * 28;
    for (let x = 0; x < 28; x++) {
      const v = finalData[(row + x) * 4] / 255;
      rawPixels[row + x] = v;
      sumX += x * v;
      sumY += y * v;
      sumMass += v;
    }
  }

  const cx = sumMass > 0 ? sumX / sumMass : 14;
  const cy = sumMass > 0 ? sumY / sumMass : 14;
  const shiftX = Math.round(14 - cx);
  const shiftY = Math.round(14 - cy);

  const tensorData = new Float32Array(28 * 28);
  const shiftedMatrix: number[][] = Array.from({ length: 28 }, () => Array(28).fill(0));

  for (let y = 0; y < 28; y++) {
    const row = y * 28;
    for (let x = 0; x < 28; x++) {
      const srcX = x - shiftX;
      const srcY = y - shiftY;
      const val =
        srcX >= 0 && srcX < 28 && srcY >= 0 && srcY < 28
          ? rawPixels[srcY * 28 + srcX]
          : 0;
      tensorData[row + x] = val;
      shiftedMatrix[y][x] = val;
    }
  }

  return {
    tensorData,
    info: {
      hasStroke: true,
      boundingBox: { x: fullMinX, y: fullMinY, width: boxWidth, height: boxHeight },
      aspectRatio,
      centerOfMass: { cx: Math.round(cx * 10) / 10, cy: Math.round(cy * 10) / 10 },
      pixelMatrix28: shiftedMatrix,
    },
  };
}

/**
 * Exports a compact 112x112 JPEG data URL preserving vertical baseline context for Vision AI.
 * Cuts payload size & vision tokenization time dramatically compared to full 340x340 PNG.
 */
export function createCompactCharacterDataUrl(
  canvas: HTMLCanvasElement,
  size: number = 112
): string {
  const { canvas: compact, ctx } = getCompactCanvas(size);
  if (!ctx) return canvas.toDataURL('image/jpeg', 0.8);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(canvas, 0, 0, size, size);
  return compact.toDataURL('image/jpeg', 0.8);
}
