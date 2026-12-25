export interface VisualTelemetry {
  width: number;
  height: number;
  edgeDensity: number; // 0..100%
  colorfulness: number; // 0..100%
  darkRatio: number; // 0..100%
  preliminaryProfile: string;
}

/**
 * Lightweight Computer Vision feature extraction on HTML5 Canvas:
 * - Downsamples image to <=160px on longest edge
 * - Computes Sobel-like luminance gradient edge density
 * - Computes HSV saturation / RGB spread colorfulness
 * - Estimates dark background ratio (useful for IDE/code screenshots vs white paper vs nature)
 */
export async function extractVisualTelemetry(dataUrl: string): Promise<VisualTelemetry> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth || img.width || 600;
      const origH = img.naturalHeight || img.height || 400;

      const maxDim = 160;
      const scale = Math.min(1, maxDim / Math.max(origW, origH));
      const w = Math.max(16, Math.round(origW * scale));
      const h = Math.max(16, Math.round(origH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({
          width: origW,
          height: origH,
          edgeDensity: 0,
          colorfulness: 0,
          darkRatio: 0,
          preliminaryProfile: 'Standard Image',
        });
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      const totalPixels = w * h;

      const lum = new Float32Array(totalPixels);
      let darkCount = 0;
      let saturationSum = 0;

      for (let i = 0; i < totalPixels; i++) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        lum[i] = y;
        if (y < 60) darkCount++;

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (maxC > 0) {
          saturationSum += (maxC - minC) / maxC;
        }
      }

      // Compute edge density using horizontal + vertical luminance gradients
      let strongEdges = 0;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const gx = Math.abs(lum[i + 1] - lum[i - 1]);
          const gy = Math.abs(lum[i + w] - lum[i - w]);
          if (gx + gy > 45) strongEdges++;
        }
      }

      const edgeDensity = Math.min(100, Math.round((strongEdges / totalPixels) * 100));
      const colorfulness = Math.min(100, Math.round((saturationSum / totalPixels) * 100));
      const darkRatio = Math.min(100, Math.round((darkCount / totalPixels) * 100));

      let preliminaryProfile = 'Mixed Visual Content';
      if (colorfulness > 28 && edgeDensity < 35) {
        preliminaryProfile = 'Natural Scene / Photo';
      } else if (darkRatio > 60 && edgeDensity >= 10) {
        preliminaryProfile = 'Dark UI / Code / Chalkboard';
      } else if (edgeDensity >= 22 && colorfulness < 18) {
        preliminaryProfile = 'Dense Text / Document';
      } else if (edgeDensity >= 10 && colorfulness <= 30) {
        preliminaryProfile = 'Diagram / Structured Graphic';
      }

      resolve({
        width: origW,
        height: origH,
        edgeDensity,
        colorfulness,
        darkRatio,
        preliminaryProfile,
      });
    };

    img.onerror = () => {
      resolve({
        width: 0,
        height: 0,
        edgeDensity: 0,
        colorfulness: 0,
        darkRatio: 0,
        preliminaryProfile: 'Image Loaded',
      });
    };

    img.src = dataUrl;
  });
}

/**
 * Generates a scenic nature picture (mountains, pine trees, flowing river, sky) on canvas
 * for instant testing of non-text visual scene explanation.
 */
export function generateNatureSceneSample(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 400;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 230);
  sky.addColorStop(0, '#0ea5e9');
  sky.addColorStop(0.6, '#7dd3fc');
  sky.addColorStop(1, '#e0f2fe');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 680, 240);

  // Sun
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(560, 72, 34, 0, Math.PI * 2);
  ctx.fill();

  // Clouds
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  const drawCloud = (cx: number, cy: number, s: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, 20 * s, 0, Math.PI * 2);
    ctx.arc(cx + 22 * s, cy - 8 * s, 24 * s, 0, Math.PI * 2);
    ctx.arc(cx + 46 * s, cy, 18 * s, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCloud(110, 70, 1);
  drawCloud(320, 52, 0.85);

  // Distant Mountains
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(0, 230);
  ctx.lineTo(130, 105);
  ctx.lineTo(260, 230);
  ctx.lineTo(410, 82);
  ctx.lineTo(570, 230);
  ctx.lineTo(680, 130);
  ctx.lineTo(680, 230);
  ctx.closePath();
  ctx.fill();

  // Snow caps
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(130, 105);
  ctx.lineTo(94, 140);
  ctx.lineTo(122, 132);
  ctx.lineTo(140, 145);
  ctx.lineTo(166, 140);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(410, 82);
  ctx.lineTo(364, 130);
  ctx.lineTo(395, 118);
  ctx.lineTo(422, 134);
  ctx.lineTo(454, 128);
  ctx.closePath();
  ctx.fill();

  // Green rolling valley
  const grass = ctx.createLinearGradient(0, 225, 0, 400);
  grass.addColorStop(0, '#16a34a');
  grass.addColorStop(1, '#14532d');
  ctx.fillStyle = grass;
  ctx.fillRect(0, 225, 680, 175);

  // Winding River
  const river = ctx.createLinearGradient(280, 225, 420, 400);
  river.addColorStop(0, '#38bdf8');
  river.addColorStop(1, '#0284c7');
  ctx.fillStyle = river;
  ctx.beginPath();
  ctx.moveTo(310, 225);
  ctx.bezierCurveTo(250, 280, 420, 320, 340, 400);
  ctx.lineTo(450, 400);
  ctx.bezierCurveTo(490, 320, 320, 275, 345, 225);
  ctx.closePath();
  ctx.fill();

  // Pine Trees
  const drawPine = (x: number, y: number, scale: number) => {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x - 4 * scale, y, 8 * scale, 18 * scale);

    ctx.fillStyle = '#064e3b';
    for (let layer = 0; layer < 3; layer++) {
      const ly = y - layer * 18 * scale;
      const lw = (28 - layer * 5) * scale;
      ctx.beginPath();
      ctx.moveTo(x, ly - 32 * scale);
      ctx.lineTo(x - lw, ly);
      ctx.lineTo(x + lw, ly);
      ctx.closePath();
      ctx.fill();
    }
  };

  drawPine(75, 285, 1.1);
  drawPine(135, 305, 1.3);
  drawPine(195, 275, 0.9);
  drawPine(525, 285, 1.0);
  drawPine(585, 315, 1.35);
  drawPine(635, 275, 0.95);

  return canvas.toDataURL('image/png');
}

/**
 * Generates a clean architecture / flowchart diagram sample on canvas
 */
export function generateDiagramSample(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 700;
  canvas.height = 380;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 700, 380);

  // Grid dots
  ctx.fillStyle = '#e2e8f0';
  for (let x = 20; x < 700; x += 24) {
    for (let y = 20; y < 380; y += 24) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Title
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Web Request & Caching Architecture Diagram', 34, 42);

  const drawBox = (x: number, y: number, w: number, h: number, title: string, sub: string, fill: string, stroke: string) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, x + w / 2, y + 30);
    ctx.fillStyle = '#475569';
    ctx.font = '12px sans-serif';
    ctx.fillText(sub, x + w / 2, y + 52);
  };

  const drawArrow = (x1: number, y1: number, x2: number, y2: number, label?: string) => {
    ctx.strokeStyle = '#334155';
    ctx.fillStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 10 * Math.cos(angle - 0.4), y2 - 10 * Math.sin(angle - 0.4));
    ctx.lineTo(x2 - 10 * Math.cos(angle + 0.4), y2 - 10 * Math.sin(angle + 0.4));
    ctx.closePath();
    ctx.fill();

    if (label) {
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0369a1';
      ctx.fillText(label, (x1 + x2) / 2, (y1 + y2) / 2 - 8);
    }
  };

  drawBox(35, 145, 130, 72, 'User Browser', 'HTTPS Request', '#e0f2fe', '#0284c7');
  drawBox(225, 145, 145, 72, 'API Gateway', 'Auth & Rate Limit', '#ede9fe', '#7c3aed');
  drawBox(445, 78, 175, 72, 'Redis Cache', 'Fast Memory Lookup', '#fef3c7', '#d97706');
  drawBox(445, 225, 175, 72, 'PostgreSQL DB', 'Persistent Storage', '#dcfce7', '#16a34a');

  drawArrow(165, 181, 225, 181, 'GET');
  drawArrow(370, 165, 445, 118, '1. Check Hit');
  drawArrow(370, 198, 445, 255, '2. On Miss');
  drawArrow(532, 225, 532, 150, 'Sync');

  ctx.textAlign = 'left';
  return canvas.toDataURL('image/png');
}

/**
 * Generates a programming question / code snippet sample on canvas
 */
export function generateCodeSample(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 700;
  canvas.height = 380;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 700, 380);

  // Window header bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 700, 40);
  ['#ef4444', '#f59e0b', '#22c55e'].forEach((c, idx) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(24 + idx * 20, 20, 6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px monospace';
  ctx.fillText('two_sum_problem.py', 95, 25);

  const lines = [
    { text: '# Coding Question: Given nums = [2, 7, 11, 15], target = 9', color: '#94a3b8' },
    { text: '# Return indices of the two numbers that add up to target.', color: '#94a3b8' },
    { text: '', color: '#fff' },
    { text: 'def two_sum(nums, target):', color: '#38bdf8' },
    { text: '    seen = {}', color: '#e2e8f0' },
    { text: '    for i, num in enumerate(nums):', color: '#c084fc' },
    { text: '        diff = target - num', color: '#e2e8f0' },
    { text: '        if diff in seen:', color: '#fbbf24' },
    { text: '            return [seen[diff], i]', color: '#34d399' },
    { text: '        seen[num] = i', color: '#e2e8f0' },
    { text: '    return []', color: '#34d399' },
    { text: '', color: '#fff' },
    { text: 'print(two_sum([2, 7, 11, 15], 9))  # Expected Output?', color: '#f472b6' },
  ];

  ctx.font = '16px monospace';
  lines.forEach((line, idx) => {
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, 28, 76 + idx * 23);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Generates a math question sample on canvas
 */
export function generateMathSample(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#0c1914';
  ctx.fillRect(0, 0, 680, 360);

  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, 648, 328);

  ctx.fillStyle = '#6ee7b7';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('Math Problem: Quadratic Equation & Right Triangle', 38, 56);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('Q1. Solve for x:   2x^2 - 8x + 6 = 0', 38, 118);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '19px monospace';
  ctx.fillText('Q2. Find hypotenuse c if a = 6 cm, b = 8 cm', 38, 175);

  // Draw small right triangle on bottom right
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(470, 305);
  ctx.lineTo(610, 305);
  ctx.lineTo(470, 215);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '14px monospace';
  ctx.fillText('a = 6', 415, 265);
  ctx.fillText('b = 8', 525, 325);
  ctx.fillText('c = ?', 550, 250);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px sans-serif';
  ctx.fillText('Show step-by-step factorization and final answers.', 38, 300);

  return canvas.toDataURL('image/png');
}
