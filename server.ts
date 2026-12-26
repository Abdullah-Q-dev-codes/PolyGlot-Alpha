import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import * as math from 'mathjs';

dotenv.config();

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email?: string;
  };
}

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
      return parsed.projectId.trim();
    }
  } catch {
    // Handled by fail-closed auth middleware
  }
  return '';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let certCache: { certs: Record<string, string>; expiresAt: number; fetchedAt: number } = {
  certs: {},
  expiresAt: 0,
  fetchedAt: 0,
};

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(certCache.certs).length > 0 && now < certCache.expiresAt) {
    return certCache.certs;
  }

  const response = await withTimeout(8000, (signal) =>
    fetch(FIREBASE_CERTS_URL, { signal })
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase signing certificates (${response.status})`);
  }

  const data = await response.json();
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid Firebase certificate payload');
  }

  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;

  certCache = {
    certs: data as Record<string, string>,
    expiresAt: now + maxAgeMs,
    fetchedAt: now,
  };
  return certCache.certs;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(
  token: string
): Promise<{ uid: string; email?: string } | null> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is not configured on the server.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem && Date.now() - certCache.fetchedAt > 60_000) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) return null;

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64Url(signatureB64);
  const signatureValid = crypto.verify('RSA-SHA256', signingInput, certPem, signature);
  if (!signatureValid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  const aud = payload.aud;
  const iss = payload.iss;
  const sub = payload.sub;
  const exp = payload.exp;
  const iat = payload.iat;
  const authTime = payload.auth_time;

  if (aud !== FIREBASE_PROJECT_ID || iss !== expectedIss) return null;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) return null;
  if (typeof exp !== 'number' || exp <= nowSec) return null;
  if (typeof iat !== 'number' || iat > nowSec + 60) return null;
  if (authTime !== undefined && (typeof authTime !== 'number' || authTime > nowSec + 60)) {
    return null;
  }

  return {
    uid: sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
  };
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!FIREBASE_PROJECT_ID) {
    res.status(503).json({
      success: false,
      error: 'Authentication verification is unavailable on the server.',
    });
    return;
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'Please sign in with Google to use this feature.',
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) {
    res.status(401).json({
      success: false,
      error: 'Invalid sign-in token. Please sign in again.',
    });
    return;
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({
        success: false,
        error: 'Session expired or invalid. Please sign in again.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Auth verification error:', formatSafeError(err, 'Token verification failed'));
    res.status(401).json({
      success: false,
      error: 'Unable to verify sign-in session. Please try again.',
    });
  }
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;
const userRateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitPerUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const uid = req.authUser?.uid;
  if (!uid) {
    res.status(401).json({ success: false, error: 'Authentication required.' });
    return;
  }

  const now = Date.now();
  if (userRateBuckets.size > 500) {
    for (const [key, bucket] of userRateBuckets.entries()) {
      if (now >= bucket.resetAt) {
        userRateBuckets.delete(key);
      }
    }
  }

  const existing = userRateBuckets.get(uid);
  if (!existing || now >= existing.resetAt) {
    userRateBuckets.set(uid, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    next();
    return;
  }

  if (existing.count >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      success: false,
      error: 'Too many requests. Please wait a moment and try again.',
    });
    return;
  }

  existing.count += 1;
  next();
}

const ALLOWED_OUTPUT_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/webm',
]);

const app = express();
const PORT = 3000;

app.disable('x-powered-by');

// Security headers (uses same-origin-allow-popups and omits X-Frame-Options to preserve iframe preview & Google sign-in)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
});

// Body parser with 25MB limit for base64 canvas images and voice notes
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Lazy initialize GoogleGenAI with telemetry headers
let aiClient: GoogleGenAI | null = null;
function getAIClient(): GoogleGenAI | null {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return null;
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

// Dedicated v1beta client for gemini-3.5-transcribe and gemini-3.8-flash-lite-tts
let audioAiClient: GoogleGenAI | null = null;
function getAudioAIClient(): GoogleGenAI | null {
  if (!audioAiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return null;
    }
    audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return audioAiClient;
}

// Valid model lists aligned with @google/genai Interactions API
const FAST_INTERACTION_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'];
const MATH_SOLVER_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
const MULTIMODAL_INTERACTION_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

const BCP47_MAP: Record<string, string> = {
  en: 'en-US',
  hi: 'hi-IN',
  tam: 'ta-IN',
  ta: 'ta-IN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  'zh-CN': 'cmn-CN',
  zh: 'cmn-CN',
  ar: 'ar-XA',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
};

const MAX_TEXT_CHARS = 12000;
const MAX_MEDIA_BASE64_CHARS = 22_000_000; // ~16 MB decoded

// Track temporary cooldowns for quota-exhausted or busy models
const modelCooldownMap = new Map<string, number>();

/**
 * Safely parse a JSON object returned by a model, stripping optional markdown code fences.
 */
function safeParseJsonObject(raw: string | undefined): Record<string, any> | null {
  const text = (raw || '').trim();
  if (!text) return null;

  try {
    const direct = JSON.parse(text);
    return direct && typeof direct === 'object' ? direct : null;
  } catch {
    const unfenced = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      const parsed = JSON.parse(unfenced);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      const start = unfenced.indexOf('{');
      const end = unfenced.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try {
          const sliced = JSON.parse(unfenced.slice(start, end + 1));
          return sliced && typeof sliced === 'object' ? sliced : null;
        } catch {
          return null;
        }
      }
      return null;
    }
  }
}

/**
 * Map upstream API errors to accurate HTTP status codes without leaking internal stack traces.
 */
function getErrorHttpStatus(error: unknown): number {
  const msg = String((error as any)?.message || error || '');
  const status = Number((error as any)?.status || (error as any)?.statusCode);
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 429) {
    return status;
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('quota')) {
    return 429;
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return 403;
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) {
    return 400;
  }
  if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    return 404;
  }
  if (msg.includes('abort') || msg.includes('timeout')) {
    return 504;
  }
  return 503;
}

/**
 * Produce a clean, user-friendly error message from an upstream failure.
 */
function formatSafeError(error: unknown, fallback: string): string {
  const raw = String((error as any)?.message || fallback).trim();
  if (!raw) return fallback;
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return 'API key configuration issue. Please check Settings > Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('quota') || raw.includes('429')) {
    return 'Rate limit reached. Please wait a moment and try again.';
  }
  if (raw.includes('abort') || raw.includes('timeout')) {
    return 'The request timed out. Please try again.';
  }
  return raw.slice(0, 240);
}

/**
 * Run an AbortController-guarded async operation cleanly with guaranteed timer cleanup.
 */
async function withTimeout<T>(timeoutMs: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shared Interactions API failover helper with AbortController timeout and minimal thinking option.
 */
async function createInteractionWithFailover(
  ai: GoogleGenAI,
  params: {
    input: any;
    system_instruction?: string;
    response_format?: any;
    models?: string[];
    thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
    timeoutMs?: number;
  }
) {
  let lastError: unknown = null;
  const now = Date.now();
  const candidates = params.models || FAST_INTERACTION_MODELS;
  const timeoutMs = params.timeoutMs || 15000;

  for (const model of candidates) {
    const cooldownUntil = modelCooldownMap.get(model) || 0;
    if (now < cooldownUntil) {
      continue;
    }

    try {
      const interaction = await withTimeout(timeoutMs, (signal) =>
        ai.interactions.create(
          {
            model,
            input: params.input,
            system_instruction: params.system_instruction,
            response_format: params.response_format,
            ...(params.thinkingLevel
              ? { generation_config: { thinking_level: params.thinkingLevel } }
              : {}),
            store: false,
          },
          { signal }
        )
      );
      return { interaction, modelUsed: model };
    } catch (err: unknown) {
      lastError = err;
      const errMsg = String((err as any)?.message || err);
      const isQuotaExceeded =
        errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('RESOURCE_EXHAUSTED');
      const isHighDemand =
        errMsg.includes('503') ||
        errMsg.includes('high demand') ||
        errMsg.includes('UNAVAILABLE') ||
        errMsg.includes('abort');

      if (isQuotaExceeded) {
        modelCooldownMap.set(model, Date.now() + 5 * 60 * 1000);
      } else if (isHighDemand) {
        modelCooldownMap.set(model, Date.now() + 30 * 1000);
      }
    }
  }

  throw lastError || new Error('All AI models are temporarily unavailable.');
}

/**
 * Extract and validate MIME type and clean base64 payload from an image data URL.
 */
function parseImageDataUrl(imageBase64: string): { mimeType: string; data: string } | null {
  if (typeof imageBase64 !== 'string' || !imageBase64.trim() || imageBase64.length > MAX_MEDIA_BASE64_CHARS) {
    return null;
  }
  const mimeMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
  const rawMime = (mimeMatch ? mimeMatch[1] : 'image/png').toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return null;
  }
  const data = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!data) return null;
  return { mimeType, data };
}

/**
 * Normalize audio MIME types for Gemini transcription API.
 */
function normalizeAudioMimeType(rawMime: string): string {
  const lower = (rawMime || '').toLowerCase().split(';')[0].trim();
  const map: Record<string, string> = {
    'audio/x-m4a': 'audio/mp4',
    'audio/m4a': 'audio/mp4',
    'audio/x-wav': 'audio/wav',
    'audio/wave': 'audio/wav',
    'audio/mpeg3': 'audio/mp3',
    'audio/mpeg': 'audio/mp3',
    'audio/x-mp3': 'audio/mp3',
    'video/webm': 'audio/webm',
    'video/mp4': 'audio/mp4',
  };
  return map[lower] || (lower.startsWith('audio/') ? lower : 'audio/webm');
}

// Health check endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

/**
 * TAB 1 Vision Endpoint: Ultra-Fast Character Recognition
 */
app.post(
  '/api/vision/recognize-character',
  requireFirebaseAuth,
  rateLimitPerUser,
  async (req: Request, res: Response) => {
  try {
    const rawImage = req.body?.imageBase64 || req.body?.dataUrl || req.body?.image;
    const scriptHint = typeof req.body?.scriptHint === 'string' ? req.body.scriptHint.slice(0, 64) : 'auto';

    if (typeof rawImage !== 'string' || !rawImage.trim()) {
      return res.status(400).json({ success: false, error: 'Missing imageBase64 in request body.' });
    }

    const parsedImage = parseImageDataUrl(rawImage);
    if (!parsedImage) {
      return res.status(400).json({ success: false, error: 'Invalid or unsupported image format.' });
    }

    const ai = getAIClient();
    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'AI service unavailable (missing GEMINI_API_KEY in Secrets).',
      });
    }

    const systemInstruction = `Fast OCR handwriting classifier for white strokes on black background.
Resolve ambiguities using shape & proportion: O vs o (size), 0 vs O (oval vs circle), I vs l vs 1 (serifs), 2 vs Z (curve vs sharp), 5 vs S (corner vs curve).
Scripts: Latin (A-Z, a-z, 0-9), Japanese, Chinese, Korean, Hindi, Tamil, Arabic, Spanish (ñ/accents), French (diacritics), German (ä/ö/ü/ß).
If blank/dot only, return predictedClass="None", caseType="None", confidence=0, top3=[].`;

    const promptText = `Classify drawn character.${scriptHint && scriptHint !== 'auto' ? ` Script hint: ${scriptHint}.` : ''}`;

    const { interaction, modelUsed } = await createInteractionWithFailover(ai, {
      input: [
        { type: 'image', mime_type: parsedImage.mimeType, data: parsedImage.data },
        { type: 'text', text: promptText },
      ],
      system_instruction: systemInstruction,
      models: FAST_INTERACTION_MODELS,
      thinkingLevel: 'minimal',
      timeoutMs: 8000,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            predictedClass: { type: 'string' },
            caseType: { type: 'string', enum: ['Capital', 'Small', 'Digit', 'Script', 'Punctuation', 'None'] },
            confidence: { type: 'number' },
            script: { type: 'string' },
            unicode: { type: 'string' },
            meaningOrName: { type: 'string' },
            phoneticGuide: { type: 'string' },
            strokeCount: { type: 'integer' },
            top3: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  case: { type: 'string' },
                  confidence: { type: 'number' },
                  script: { type: 'string' },
                  unicode: { type: 'string' },
                },
                required: ['label', 'case', 'confidence'],
              },
            },
          },
          required: [
            'predictedClass',
            'caseType',
            'confidence',
            'script',
            'unicode',
            'meaningOrName',
            'phoneticGuide',
            'strokeCount',
            'top3',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(interaction.output_text);
    if (!parsed) {
      return res.status(502).json({
        success: false,
        error: 'Received an unexpected response format from character recognizer.',
      });
    }

    return res.json({ success: true, data: parsed, modelUsed });
  } catch (error: unknown) {
    return res.status(getErrorHttpStatus(error)).json({
      success: false,
      error: formatSafeError(error, 'Vision character recognition temporarily unavailable.'),
    });
  }
});

/**
 * TAB 2 Vision & Text Endpoint: Step-by-Step Math Solver (Arithmetic through TN 10th & 12th State Board)
 */
app.post(
  '/api/vision/solve-math',
  requireFirebaseAuth,
  rateLimitPerUser,
  async (req: Request, res: Response) => {
  try {
    const rawImage = req.body?.imageBase64;
    const problemText =
      typeof req.body?.problemText === 'string'
        ? req.body.problemText.trim().slice(0, MAX_TEXT_CHARS)
        : '';
    const syllabusLevel =
      typeof req.body?.syllabusLevel === 'string' ? req.body.syllabusLevel : 'auto';
    const explanationLang =
      typeof req.body?.explanationLang === 'string'
        ? req.body.explanationLang.trim().slice(0, 64)
        : 'English';

    const hasImage = typeof rawImage === 'string' && rawImage.trim().length > 0;
    if (!hasImage && !problemText) {
      return res.status(400).json({
        success: false,
        error: 'Provide either an equation image or problem text.',
      });
    }

    const ai = getAIClient();
    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'AI service unavailable (missing GEMINI_API_KEY in Secrets).',
      });
    }

    const syllabusLabel =
      syllabusLevel === 'tn_10'
        ? 'Tamil Nadu 10th Standard (SSLC Samacheer Kalvi) Mathematics'
        : syllabusLevel === 'tn_12'
        ? 'Tamil Nadu 12th Standard (HSC Samacheer Kalvi) Mathematics'
        : syllabusLevel === 'general'
        ? 'General School & College Mathematics'
        : 'Auto-detect level (optimize clearly for Tamil Nadu 10th/12th Samacheer Kalvi board-exam style when applicable)';

    const systemInstruction = `You are an expert Tamil Nadu State Board (Samacheer Kalvi) 10th & 12th standard Mathematics teacher and symbolic solver.
Target syllabus context: ${syllabusLabel}.
Write ALL explanations, givenData descriptions, examTip, and verificationNote in ${explanationLang}.
Keep mathematical expressions, symbols, and LaTeX in standard mathematical notation.

Strict teaching rules:
1. Never skip intermediate algebraic, trigonometric, matrix, calculus, vector, coordinate geometry, or arithmetic steps. Show every substitution, factorization, identity, derivative/integral rule, row operation, or simplification clearly.
2. Cover all TN 10th & 12th chapters accurately:
   - 10th Std: Relations & Functions, Numbers & Sequences (AP/GP), Algebra (GCD/LCM, quadratic equations, matrices), Geometry (similar triangles, Pythagoras, tangents), Coordinate Geometry, Trigonometry (identities, heights & distances), Mensuration, Statistics & Probability.
   - 12th Std: Applications of Matrices & Determinants, Complex Numbers, Theory of Equations, Inverse Trigonometric Functions, Two-Dimensional Analytical Geometry, Vector Algebra, Differential Calculus, Differentials & Partial Derivatives, Integral Calculus, Ordinary Differential Equations, Probability Distributions, Discrete Mathematics.
3. For arithmetic expressions without '=', format multiplication as '*' in "expression" and omit trailing '='.
4. Provide textbook-style numbered steps where each step has:
   - "title": short step heading
   - "expression": exact math line for that step
   - "explanation": clear plain-language reason why we do that step in ${explanationLang}.
5. Include "formulasUsed", "givenData", "examTip", and "verificationNote".
6. Double-check all arithmetic and signs before outputting the final answer.`;

    const inputParts: any[] = [];
    if (hasImage) {
      const parsedImage = parseImageDataUrl(rawImage);
      if (!parsedImage) {
        return res.status(400).json({ success: false, error: 'Invalid or unsupported image format.' });
      }
      inputParts.push({ type: 'image', mime_type: parsedImage.mimeType, data: parsedImage.data });
      inputParts.push({
        type: 'text',
        text: problemText
          ? `Read the math problem from this image (additional user note: "${problemText}") and solve it step-by-step in full board-exam detail.`
          : 'Carefully transcribe this math problem or handwritten equation from the image and solve it step-by-step in full board-exam detail.',
      });
    } else {
      inputParts.push({
        type: 'text',
        text: `Solve this math problem step-by-step in full board-exam detail:\n\n${problemText}`,
      });
    }

    const { interaction, modelUsed } = await createInteractionWithFailover(ai, {
      input: inputParts,
      system_instruction: systemInstruction,
      models: MATH_SOLVER_MODELS,
      thinkingLevel: 'medium',
      timeoutMs: 30000,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            expression: { type: 'string' },
            problemStatement: { type: 'string' },
            topic: { type: 'string' },
            syllabusTag: { type: 'string' },
            givenData: { type: 'array', items: { type: 'string' } },
            formulasUsed: { type: 'array', items: { type: 'string' } },
            result: { type: 'string' },
            formattedEquation: { type: 'string' },
            latex: { type: 'string' },
            isAlgebraic: { type: 'boolean' },
            variable: { type: 'string' },
            detailedSteps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  expression: { type: 'string' },
                  explanation: { type: 'string' },
                },
                required: ['title', 'expression', 'explanation'],
              },
            },
            examTip: { type: 'string' },
            verificationNote: { type: 'string' },
            detectedSymbols: { type: 'array', items: { type: 'string' } },
            confidence: { type: 'number' },
          },
          required: [
            'expression',
            'problemStatement',
            'topic',
            'syllabusTag',
            'givenData',
            'formulasUsed',
            'result',
            'formattedEquation',
            'latex',
            'isAlgebraic',
            'variable',
            'detailedSteps',
            'examTip',
            'verificationNote',
            'detectedSymbols',
            'confidence',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(interaction.output_text);
    if (!parsed) {
      return res.status(502).json({
        success: false,
        error: 'Received an unexpected response format from the math solver.',
      });
    }

    // Backwards-compatible numeric check via mathjs for simple arithmetic expressions
    if (
      typeof parsed.expression === 'string' &&
      parsed.expression &&
      !parsed.isAlgebraic &&
      !parsed.expression.includes('=') &&
      !/[a-zA-Z]{2,}/.test(parsed.expression)
    ) {
      try {
        const sanitized = parsed.expression
          .replace(/×/g, '*')
          .replace(/÷/g, '/')
          .replace(/√(\d+)/g, 'sqrt($1)')
          .replace(/(\d+)%/g, '($1/100)');
        const evaluated = math.evaluate(sanitized);
        if (evaluated !== undefined && evaluated !== null && !isNaN(Number(evaluated))) {
          parsed.mathjsVerified = true;
          if (String(parsed.result ?? '').trim() === '' || isNaN(Number(parsed.result))) {
            parsed.result = String(evaluated);
          }
        }
      } catch {
        // Keep AI result
      }
    }

    return res.json({ success: true, data: parsed, modelUsed });
  } catch (error: unknown) {
    console.error('Math solver error:', formatSafeError(error, 'Math solver error'));
    return res.status(getErrorHttpStatus(error)).json({
      success: false,
      error: formatSafeError(error, 'Math solver temporarily unavailable.'),
    });
  }
});

/**
 * TAB 3 Vision Endpoint: Multimodal Vision OCR, Scene/Diagram Explainer & Code/Math Solver
 */
app.post(
  '/api/vision/ocr-image',
  requireFirebaseAuth,
  rateLimitPerUser,
  async (req: Request, res: Response) => {
  try {
    const rawImage = req.body?.imageBase64;
    const languageHint =
      typeof req.body?.languageHint === 'string' ? req.body.languageHint.slice(0, 64) : 'auto';
    const explanationLang =
      typeof req.body?.explanationLang === 'string'
        ? req.body.explanationLang.slice(0, 64)
        : 'English';
    const visualTelemetryHint =
      typeof req.body?.visualTelemetryHint === 'string'
        ? req.body.visualTelemetryHint.slice(0, 300)
        : '';

    if (typeof rawImage !== 'string' || !rawImage.trim()) {
      return res.status(400).json({ success: false, error: 'Missing imageBase64 in request body.' });
    }

    const parsedImage = parseImageDataUrl(rawImage);
    if (!parsedImage) {
      return res.status(400).json({ success: false, error: 'Invalid or unsupported image format.' });
    }

    const ai = getAIClient();
    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'AI service unavailable (missing GEMINI_API_KEY in Secrets).',
      });
    }

    const systemInstruction = `You are a Multimodal Computer Vision, OCR, STEM, and Simplified Explanation engine.
Analyze ANY uploaded image thoroughly and accurately:
1. Classify the image into one of:
   - "text_document": pages, articles, screenshots, receipts, handwritten notes, signs, or multi-language text.
   - "diagram_chart": flowcharts, system architectures, UML, biology/physics diagrams, mind maps, charts, or tables.
   - "nature_scene": outdoor photos, trees, mountains, rivers, landscapes, animals, or everyday photographs.
   - "code_program": source code snippets, IDE screenshots, terminal logs, or programming/algorithm questions.
   - "math_problem": arithmetic, algebra, calculus, geometry figures, or math word problems.
   - "mixed_media": infographics or slides combining significant visuals and text.
   - "general_image": any other visual picture or artwork.
2. Text Extraction ("extractedText"):
   - Extract ALL visible text, code (preserving indentation/newlines), math expressions, or diagram labels accurately across English, Japanese, Chinese, Korean, Hindi, Tamil, Arabic, Spanish, French, German, and other scripts.
   - If the image is a pure photo or scenic picture with NO text (e.g., tree, mountain, river), set "extractedText" to "".
3. Simplified Explanation ("simplifiedExplanation"):
   - ALWAYS write a clear, easy-to-understand explanation in ${explanationLang}.
4. Key Takeaways ("keyTakeaways"): 3 to 5 concise bullet-point highlights in ${explanationLang}.
5. Visual Objects ("visualObjects"): List key objects, components, or visual elements seen.
6. Solution / Answer ("solutionOrAnswer"):
   - Set "hasSolution": true ONLY when the image contains a math question, a programming/coding question, or code that benefits from an example fix/output/solution.
   - Provide clear step-by-step reasoning in "steps" and the clean final answer or solved code in "finalAnswerOrCode".
   - Otherwise set "hasSolution": false with empty strings and empty array.`;

    const promptText = `Analyze this image completely.
${languageHint && languageHint !== 'auto' ? `Expected OCR text language hint: ${languageHint}.` : 'Auto-detect any text language.'}
${visualTelemetryHint ? `Client CV pre-analysis telemetry: ${visualTelemetryHint}.` : ''}
Write "simplifiedExplanation", "keyTakeaways", and "solutionOrAnswer.steps" in ${explanationLang}.`;

    const { interaction, modelUsed } = await createInteractionWithFailover(ai, {
      input: [
        { type: 'image', mime_type: parsedImage.mimeType, data: parsedImage.data },
        { type: 'text', text: promptText },
      ],
      system_instruction: systemInstruction,
      models: MULTIMODAL_INTERACTION_MODELS,
      timeoutMs: 25000,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            contentType: {
              type: 'string',
              enum: [
                'text_document',
                'diagram_chart',
                'nature_scene',
                'code_program',
                'math_problem',
                'mixed_media',
                'general_image',
              ],
            },
            contentCategoryLabel: { type: 'string' },
            extractedText: { type: 'string' },
            simplifiedExplanation: { type: 'string' },
            keyTakeaways: { type: 'array', items: { type: 'string' } },
            visualObjects: { type: 'array', items: { type: 'string' } },
            solutionOrAnswer: {
              type: 'object',
              properties: {
                hasSolution: { type: 'boolean' },
                title: { type: 'string' },
                steps: { type: 'array', items: { type: 'string' } },
                finalAnswerOrCode: { type: 'string' },
                programmingLanguage: { type: 'string' },
              },
              required: ['hasSolution', 'title', 'steps', 'finalAnswerOrCode', 'programmingLanguage'],
            },
            detectedLanguage: { type: 'string' },
            detectedLangCode: { type: 'string' },
            script: { type: 'string' },
            confidence: { type: 'number' },
            paragraphCount: { type: 'integer' },
            wordCount: { type: 'integer' },
            keyPhrases: { type: 'array', items: { type: 'string' } },
            entities: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'contentType',
            'contentCategoryLabel',
            'extractedText',
            'simplifiedExplanation',
            'keyTakeaways',
            'visualObjects',
            'solutionOrAnswer',
            'detectedLanguage',
            'detectedLangCode',
            'script',
            'confidence',
            'wordCount',
            'entities',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(interaction.output_text);
    if (!parsed) {
      return res.status(502).json({
        success: false,
        error: 'Received an unexpected response format from image analyzer.',
      });
    }

    const normalizedSolution =
      parsed.solutionOrAnswer && parsed.solutionOrAnswer.hasSolution
        ? {
            title: parsed.solutionOrAnswer.title || 'Solution & Breakdown',
            steps: Array.isArray(parsed.solutionOrAnswer.steps) ? parsed.solutionOrAnswer.steps : [],
            finalAnswerOrCode: parsed.solutionOrAnswer.finalAnswerOrCode || '',
            programmingLanguage: parsed.solutionOrAnswer.programmingLanguage || '',
          }
        : null;

    return res.json({
      success: true,
      data: {
        ...parsed,
        solutionOrAnswer: normalizedSolution,
        engineUsed: `Multimodal Vision AI (${modelUsed})`,
      },
      modelUsed,
    });
  } catch (error: unknown) {
    console.error('Multimodal Vision OCR error:', formatSafeError(error, 'Vision OCR error'));
    return res.status(getErrorHttpStatus(error)).json({
      success: false,
      error: formatSafeError(error, 'Vision multimodal image analysis temporarily unavailable.'),
    });
  }
});

/**
 * TAB 4 Endpoint: Context-Aware Advanced Neural Translation (Interactions API)
 */
app.post(
  '/api/translate-advanced',
  requireFirebaseAuth,
  rateLimitPerUser,
  async (req: Request, res: Response) => {
  try {
    const text =
      typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, MAX_TEXT_CHARS) : '';
    const fromLang =
      typeof req.body?.fromLang === 'string' ? req.body.fromLang.trim().slice(0, 32) : 'en';
    const toLang =
      typeof req.body?.toLang === 'string' ? req.body.toLang.trim().slice(0, 32) : 'ja';
    const tone =
      typeof req.body?.tone === 'string' ? req.body.tone.trim().slice(0, 32) : 'standard';

    if (!text) {
      return res.status(400).json({ success: false, error: 'Missing text in request body.' });
    }

    const ai = getAIClient();
    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'AI service unavailable (missing GEMINI_API_KEY in Secrets).',
      });
    }

    const systemInstruction = `You are a master linguistic polyglot and neural machine translator.
Translate accurately respecting cultural context, idioms, and requested tone.
Provide phonetic romanization:
- Japanese: Romaji (Hepburn)
- Chinese: Hanyu Pinyin with tone marks
- Korean: Revised Romanization
- Hindi: Natural Romanized Hindi
- Tamil: Natural Romanized Tamil
- Arabic: ALA-LC Romanized Arabic
- French/Spanish/German: English phonetic guide
Extract 2-4 key vocabulary words with meanings in English and a brief grammar/politeness note.`;

    const { interaction, modelUsed } = await createInteractionWithFailover(ai, {
      input: `Source Language: ${fromLang}\nTarget Language: ${toLang}\nDesired Tone: ${tone}\n\nText to translate:\n"""\n${text}\n"""`,
      system_instruction: systemInstruction,
      models: FAST_INTERACTION_MODELS,
      thinkingLevel: 'minimal',
      timeoutMs: 15000,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            originalText: { type: 'string' },
            translatedText: { type: 'string' },
            fromLang: { type: 'string' },
            toLang: { type: 'string' },
            pronunciation: { type: 'string' },
            pronunciationType: { type: 'string' },
            matchQuality: { type: 'number' },
            formality: { type: 'string' },
            vocabulary: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string' },
                  reading: { type: 'string' },
                  meaning: { type: 'string' },
                },
                required: ['word', 'reading', 'meaning'],
              },
            },
            grammarNote: { type: 'string' },
          },
          required: [
            'originalText',
            'translatedText',
            'fromLang',
            'toLang',
            'pronunciation',
            'pronunciationType',
            'matchQuality',
            'formality',
            'vocabulary',
            'grammarNote',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(interaction.output_text);
    if (!parsed) {
      return res.status(502).json({
        success: false,
        error: 'Received an unexpected response format from translator.',
      });
    }

    return res.json({ success: true, data: parsed, modelUsed });
  } catch (error: unknown) {
    console.error('Advanced translation error:', formatSafeError(error, 'Translation error'));
    return res.status(getErrorHttpStatus(error)).json({
      success: false,
      error: formatSafeError(error, 'Advanced translation temporarily unavailable.'),
    });
  }
});

/**
 * VOICE STUDIO Endpoint 1: Transcribe Voice Note / Audio to Readable & Copyable Text
 */
app.post(
  '/api/voice/transcribe',
  requireFirebaseAuth,
  rateLimitPerUser,
  async (req: Request, res: Response) => {
  try {
    const rawAudio = req.body?.audioBase64;
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    const languageHint =
      typeof req.body?.languageHint === 'string' ? req.body.languageHint.slice(0, 64) : 'auto';
    const translateTo =
      typeof req.body?.translateTo === 'string' ? req.body.translateTo.slice(0, 32) : 'none';
    const translateToName =
      typeof req.body?.translateToName === 'string' ? req.body.translateToName.slice(0, 64) : '';

    if (typeof rawAudio !== 'string' || !rawAudio.trim()) {
      return res.status(400).json({ success: false, error: 'Missing audioBase64 in request body.' });
    }
    if (rawAudio.length > MAX_MEDIA_BASE64_CHARS) {
      return res.status(413).json({
        success: false,
        error: 'Audio file is too large. Please keep voice notes under 16 MB.',
      });
    }

    const audioAi = getAudioAIClient();
    const ai = getAIClient();
    if (!audioAi || !ai) {
      return res.status(503).json({
        success: false,
        error: 'AI service unavailable (missing GEMINI_API_KEY in Secrets).',
      });
    }

    const cleanBase64 = rawAudio.replace(/^data:[^;]+;base64,/, '').trim();
    const normalizedMime = normalizeAudioMimeType(rawMime);

    const promptHint =
      languageHint && languageHint !== 'auto'
        ? `Transcribe this voice note accurately in ${languageHint}. Format with clean punctuation and paragraph breaks so it is easy to read and copy. Preserve numbers, names, and technical terms.`
        : 'Transcribe this voice note accurately in its spoken language. Format with clean punctuation and paragraph breaks so it is easy to read and copy. Preserve numbers, names, and technical terms.';

    let transcript = '';
    let modelUsed = 'gemini-3.5-transcribe';

    try {
      const interaction = await withTimeout(30000, (signal) =>
        audioAi.interactions.create(
          {
            model: 'gemini-3.5-transcribe',
            input: [
              {
                type: 'audio',
                data: cleanBase64,
                mime_type: normalizedMime,
              },
              {
                type: 'text',
                text: promptHint,
              },
            ],
            store: false,
          },
          { signal }
        )
      );
      transcript = (interaction.output_text || '').trim();
    } catch (transcribeErr: unknown) {
      const msg = String((transcribeErr as any)?.message || '');
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        throw transcribeErr;
      }
      const { interaction, modelUsed: fallbackModel } = await createInteractionWithFailover(ai, {
        input: [
          { type: 'audio', data: cleanBase64, mime_type: normalizedMime },
          { type: 'text', text: promptHint },
        ],
        models: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
        thinkingLevel: 'minimal',
        timeoutMs: 30000,
      });
      transcript = (interaction.output_text || '').trim();
      modelUsed = fallbackModel;
    }

    if (!transcript) {
      return res.status(422).json({
        success: false,
        error: 'No clear speech was detected in the audio. Please try recording louder or closer to the mic.',
      });
    }

    let translatedText = '';
    let pronunciation = '';
    let pronunciationType = '';

    if (translateTo && translateTo !== 'none') {
      try {
        const targetLabel = translateToName || translateTo;
        const { interaction: trInteraction } = await createInteractionWithFailover(ai, {
          input: `Translate this transcribed voice note into ${targetLabel} (${translateTo}) and provide a simple English romanized pronunciation guide.\n\nText:\n"""${transcript.slice(0, MAX_TEXT_CHARS)}"""`,
          system_instruction: 'Return ONLY valid JSON with translatedText, pronunciation, and pronunciationType.',
          models: FAST_INTERACTION_MODELS,
          thinkingLevel: 'minimal',
          timeoutMs: 12000,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                translatedText: { type: 'string' },
                pronunciation: { type: 'string' },
                pronunciationType: { type: 'string' },
              },
              required: ['translatedText', 'pronunciation', 'pronunciationType'],
            },
          },
        });
        const trParsed = safeParseJsonObject(trInteraction.output_text);
        if (trParsed) {
          translatedText = String(trParsed.translatedText || '');
          pronunciation = String(trParsed.pronunciation || '');
          pronunciationType = String(trParsed.pronunciationType || 'Romanized Pronunciation');
        }
      } catch (trErr) {
        console.warn('Optional voice transcript translation skipped:', formatSafeError(trErr, 'translation failed'));
      }
    }

    return res.json({
      success: true,
      data: {
        transcript,
        translatedText,
        pronunciation,
        pronunciationType,
        wordCount: transcript.split(/\s+/).filter(Boolean).length,
        mimeType: normalizedMime,
        modelUsed,
      },
    });
  } catch (error: unknown) {
    console.error('Voice transcription error:', formatSafeError(error, 'Transcription error'));
    return res.status(getErrorHttpStatus(error)).json({
      success: false,
      error: formatSafeError(error, 'Voice transcription service temporarily unavailable.'),
    });
  }
});

/**
 * VOICE STUDIO Endpoint 2: Text -> Translated Pronunciation Text + Natural AI Voice (WAV)
 */
app.post(
  '/api/voice/text-to-speech',
  requireFirebaseAuth,
  rateLimitPerUser,
  async (req: Request, res: Response) => {
  try {
    const cleanInput =
      typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, MAX_TEXT_CHARS) : '';
    const targetLang =
      typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim().slice(0, 32) : 'hi';
    const targetLangName =
      typeof req.body?.targetLangName === 'string'
        ? req.body.targetLangName.trim().slice(0, 64)
        : 'Hindi';
    const tone = req.body?.tone === 'formal' ? 'formal' : 'casual';
    const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Kore';
    const speakMode = req.body?.speakMode === 'original' ? 'original' : 'translated';

    if (!cleanInput) {
      return res.status(400).json({
        success: false,
        error: 'Please enter some text to convert to voice.',
      });
    }

    const ai = getAIClient();
    const audioAi = getAudioAIClient();
    if (!ai || !audioAi) {
      return res.status(503).json({
        success: false,
        error: 'AI service unavailable (missing GEMINI_API_KEY in Secrets).',
      });
    }

    const selectedVoice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';
    const bcp47 = BCP47_MAP[targetLang] || 'en-US';

    let translatedText = cleanInput;
    let pronunciation = cleanInput;
    let pronunciationType = 'English Phonics';
    let literalNote = '';

    if (speakMode === 'translated') {
      const { interaction: textInteraction } = await createInteractionWithFailover(ai, {
        input: `User message: "${cleanInput}"\nTarget Language: ${targetLangName} (${targetLang})\nSpeaking Tone: ${tone === 'formal' ? 'Formal / Polite / Respectful' : 'Casual / Everyday Spoken (natural chat style like friends)'}`,
        system_instruction: `You are a friendly polyglot speaking coach.
Translate the user's message naturally into spoken ${targetLangName} (${targetLang}) matching the requested tone.
Understand chat shorthand like "how r u", "wru", "tq", "gm", "brb".
Provide:
- "translatedText": natural spoken sentence in the target language's native script (for Hindi e.g. "कैसे हो?", for Tamil e.g. "எப்படி இருக்க?", for Japanese e.g. "元気？").
- "pronunciation": clear, easy-to-read English-letter pronunciation (e.g., for Hindi "kaise ho", for Tamil "eppadi irukka", for Japanese "genki desu ka").
- "pronunciationType": short label like "Hinglish / Romanized Hindi", "Tanglish / Romanized Tamil", "Romaji", "Pinyin", "Romanized Korean", or "Phonetic Guide".
- "literalNote": very short 1-sentence tip about when to say this phrase.`,
        models: FAST_INTERACTION_MODELS,
        thinkingLevel: 'minimal',
        timeoutMs: 12000,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              translatedText: { type: 'string' },
              pronunciation: { type: 'string' },
              pronunciationType: { type: 'string' },
              literalNote: { type: 'string' },
            },
            required: ['translatedText', 'pronunciation', 'pronunciationType', 'literalNote'],
          },
        },
      });

      const parsedText = safeParseJsonObject(textInteraction.output_text);
      if (parsedText) {
        translatedText = String(parsedText.translatedText || cleanInput).trim();
        pronunciation = String(parsedText.pronunciation || translatedText).trim();
        pronunciationType = String(parsedText.pronunciationType || 'Romanized Pronunciation');
        literalNote = String(parsedText.literalNote || '');
      }
    } else {
      translatedText = cleanInput;
      pronunciation = cleanInput;
      pronunciationType = 'Direct Speech';
    }

    const textToSpeak = speakMode === 'original' ? cleanInput : translatedText;
    let audioBase64 = '';
    let audioMimeType = 'audio/wav';
    let ttsError = '';

    try {
      const ttsInteraction = await withTimeout(25000, (signal) =>
        audioAi.interactions.create(
          {
            model: 'gemini-3.8-flash-lite-tts',
            input: [
              {
                type: 'text',
                text: textToSpeak,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style:
                      tone === 'formal'
                        ? 'Clear, polite, well-paced native speaker'
                        : 'Natural, warm, friendly conversational speaker',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: speakMode === 'original' ? 'en-US' : bcp47,
                  voice: selectedVoice,
                },
              ],
            },
            store: false,
          } as any,
          { signal }
        )
      );

      const audio = ttsInteraction.output_audio;
      if (audio?.data) {
        audioBase64 = audio.data;
        const candidateMime = String(audio.mime_type || 'audio/wav')
          .split(';')[0]
          .trim()
          .toLowerCase();
        audioMimeType = ALLOWED_OUTPUT_AUDIO_MIMES.has(candidateMime)
          ? candidateMime
          : 'audio/wav';
      } else {
        ttsError = 'Audio generator returned no audio bytes.';
      }
    } catch (err: unknown) {
      ttsError = formatSafeError(err, 'AI voice generation temporarily unavailable.');
      console.warn('TTS generation skipped:', ttsError);
    }

    return res.json({
      success: true,
      data: {
        originalText: cleanInput,
        translatedText,
        pronunciation,
        pronunciationType,
        literalNote,
        targetLang,
        targetLangName,
        tone,
        voiceUsed: selectedVoice,
        bcp47: speakMode === 'original' ? 'en-US' : bcp47,
        audioBase64,
        audioMimeType,
        ttsError,
      },
    });
  } catch (error: unknown) {
    console.error('Text-to-speech endpoint error:', formatSafeError(error, 'TTS error'));
    return res.status(getErrorHttpStatus(error)).json({
      success: false,
      error: formatSafeError(error, 'Text-to-voice service temporarily unavailable.'),
    });
  }
});

// Return JSON errors for malformed request bodies or payloads exceeding the size limit
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({
      success: false,
      error: 'Uploaded file or request body is too large.',
    });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      success: false,
      error: 'Invalid JSON request payload.',
    });
    return;
  }
  console.error('Unhandled server error:', formatSafeError(err, 'Internal server error'));
  res.status(500).json({
    success: false,
    error: 'Internal server error.',
  });
});

// Start server with Vite middleware in dev or static files in production
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PolyGlot Alpha Server listening on port ${PORT}`);
  });

  server.on('error', (err) => {
    console.error('Server listen error:', err.message);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err?.message || err);
  process.exit(1);
});
