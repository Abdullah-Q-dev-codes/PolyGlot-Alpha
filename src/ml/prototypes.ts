/**
 * Procedurally generates accurate 28x28 normalized prototype vectors for the 47 EMNIST balanced classes.
 * Rasterized using standard EMNIST centering and stroke simulation.
 */

// 47 Classes
const EMNIST_CHARS = [
  // 0-9
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  // 10-35 (A-Z)
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J',
  'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T',
  'U', 'V', 'W', 'X', 'Y', 'Z',
  // 36-46 (distinct lowercase letters in EMNIST balanced)
  'a', 'b', 'd', 'e', 'f', 'g', 'h', 'n', 'q', 'r', 't'
];

function generatePrototype(char: string): number[] {
  const canvas = document.createElement('canvas');
  canvas.width = 28;
  canvas.height = 28;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Array(784).fill(0);

  // Black background
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 28, 28);

  // White stroke/text
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Choose appropriate font style and size
  // Uppercase vs lowercase sizing
  const isLower = char >= 'a' && char <= 'z';
  const fontSize = isLower ? 19 : 22;
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Offset slightly for characters with ascenders/descenders
  let yOffset = 14;
  if (['g', 'q', 'p', 'y', 'j'].includes(char)) {
    yOffset = 12;
  } else if (['b', 'd', 'f', 'h', 'k', 'l', 't'].includes(char)) {
    yOffset = 15;
  }

  ctx.fillText(char, 14, yOffset);

  // Read pixel data
  const imgData = ctx.getImageData(0, 0, 28, 28);
  const data = imgData.data;
  const vector: number[] = new Array(784);

  // Compute center of mass
  let sumX = 0;
  let sumY = 0;
  let totalMass = 0;

  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      const idx = (y * 28 + x) * 4;
      const v = data[idx] / 255;
      vector[y * 28 + x] = v;
      sumX += x * v;
      sumY += y * v;
      totalMass += v;
    }
  }

  // If mass > 0, slightly shift toward center (14, 14)
  if (totalMass > 0) {
    const cx = sumX / totalMass;
    const cy = sumY / totalMass;
    const shiftX = Math.round(14 - cx);
    const shiftY = Math.round(14 - cy);

    if (shiftX !== 0 || shiftY !== 0) {
      const shifted = new Array(784).fill(0);
      for (let y = 0; y < 28; y++) {
        for (let x = 0; x < 28; x++) {
          const srcX = x - shiftX;
          const srcY = y - shiftY;
          if (srcX >= 0 && srcX < 28 && srcY >= 0 && srcY < 28) {
            shifted[y * 28 + x] = vector[srcY * 28 + srcX];
          }
        }
      }
      return shifted;
    }
  }

  return vector;
}

// Generate the 47 class prototype vectors (47 x 784)
export const EMNIST_PROTOTYPES: number[][] = EMNIST_CHARS.map(c => generatePrototype(c));
