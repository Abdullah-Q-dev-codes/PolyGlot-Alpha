export type CharacterCategory = 'Capital' | 'Small' | 'Digit' | 'Operator' | 'Script' | 'Punctuation';

export interface PredictionResult {
  char: string;
  category: CharacterCategory;
  displayName: string;
  confidence: number; // 0 to 100
  classIndex: number;
  script?: string;
  meaningOrName?: string;
  unicode?: string;
  phoneticGuide?: string;
  strokeCount?: number;
}

export interface PreprocessingInfo {
  hasStroke: boolean;
  boundingBox: { x: number; y: number; width: number; height: number } | null;
  aspectRatio: number;
  centerOfMass: { cx: number; cy: number };
  pixelMatrix28: number[][]; // 28x28 grayscale values [0, 1]
}

export interface SegmentedSymbol {
  id: string;
  index: number;
  box: { x: number; y: number; width: number; height: number };
  dataUrl: string;
  recognizedChar: string;
  category: CharacterCategory;
  confidence: number;
}

export interface MathSolution {
  rawDetectedString: string;
  sanitizedExpression: string;
  problemStatement?: string;
  topic?: string;
  syllabusTag?: string;
  givenData?: string[];
  formulasUsed?: string[];
  result: string | number;
  isSuccess: boolean;
  errorMessage?: string;
  latex?: string;
  isAlgebraic?: boolean;
  variable?: string;
  mathjsVerified?: boolean;
  examTip?: string;
  verificationNote?: string;
  steps: {
    stepNumber: number;
    title: string;
    expression: string;
    explanation: string;
  }[];
  symbols: SegmentedSymbol[];
}

export interface LanguageOption {
  code: string; // ISO 639-1 or standard code for API & Tesseract
  tesseractCode: string; // e.g. eng, hin, tam, ara, chi_sim, jpn, spa, fra, deu, kor
  name: string;
  nativeName: string;
  script: string;
  samplePhrase: string;
  samplePrompt: string;
}

export interface VocabularyItem {
  word: string;
  reading?: string;
  meaning: string;
}

export interface TranslationResult {
  originalText: string;
  translatedText: string;
  fromLang: string;
  toLang: string;
  pronunciation: string;
  pronunciationType: string; // e.g., 'Romaji (Hepburn)', 'Pinyin', 'IAST', 'Revised Romanization'
  matchQuality?: number;
  detectedSourceLang?: string;
  formality?: string;
  tone?: string;
  vocabulary?: VocabularyItem[];
  synonyms?: string[];
  contextualNotes?: string;
  grammarNote?: string;
  engineUsed?: string;
}

export type MultimodalContentType =
  | 'text_document'
  | 'diagram_chart'
  | 'nature_scene'
  | 'code_program'
  | 'math_problem'
  | 'mixed_media'
  | 'general_image';

export interface MultimodalSolution {
  title: string;
  steps: string[];
  finalAnswerOrCode: string;
  programmingLanguage?: string;
}

export interface OCRResult {
  extractedText: string;
  contentType?: MultimodalContentType;
  contentCategoryLabel?: string;
  simplifiedExplanation?: string;
  keyTakeaways?: string[];
  visualObjects?: string[];
  solutionOrAnswer?: MultimodalSolution | null;
  detectedLanguage?: string;
  detectedLangCode?: string;
  script?: string;
  confidence: number;
  paragraphCount?: number;
  wordCount?: number;
  keyPhrases?: string[];
  entities?: string[];
  engineUsed: string;
}
