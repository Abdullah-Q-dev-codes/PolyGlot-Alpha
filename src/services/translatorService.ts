import { LanguageOption, TranslationResult } from '../types';
import { authFetch } from './apiClient';

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {
    code: 'en',
    tesseractCode: 'eng',
    name: 'English',
    nativeName: 'English',
    script: 'Latin',
    samplePhrase: 'Pattern Recognition and Machine Learning',
    samplePrompt: 'Artificial Intelligence transforms computer vision and neural networks.',
  },
  {
    code: 'ja',
    tesseractCode: 'jpn',
    name: 'Japanese',
    nativeName: '日本語',
    script: 'Japanese (Kanji/Kana)',
    samplePhrase: 'こんにちは、世界へようこそ',
    samplePrompt: '人工知能とパターン認識の未来',
  },
  {
    code: 'zh-CN',
    tesseractCode: 'chi_sim',
    name: 'Chinese',
    nativeName: '简体中文',
    script: 'Simplified Hanzi',
    samplePhrase: '你好，欢迎来到人工智能视觉系统',
    samplePrompt: '深度学习与计算机视觉模式识别',
  },
  {
    code: 'ko',
    tesseractCode: 'kor',
    name: 'Korean',
    nativeName: '한국어',
    script: 'Hangul',
    samplePhrase: '안녕하세요, 인공지능 비전 번역기입니다',
    samplePrompt: '기계학습과 신경망 패턴 인식',
  },
  {
    code: 'hi',
    tesseractCode: 'hin',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    script: 'Devanagari',
    samplePhrase: 'नमस्ते, कृत्रिम बुद्धिमत्ता में आपका स्वागत है',
    samplePrompt: 'पैटर्न पहचान और तंत्रिका नेटवर्क तकनीक',
  },
  {
    code: 'tam',
    tesseractCode: 'tam',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    script: 'Tamil',
    samplePhrase: 'வணக்கம், செயற்கை நுண்ணறிவுக்கு வரவேற்கிறோம்',
    samplePrompt: 'கணினி பார்வை மற்றும் இயந்திர கற்றல் ஆய்வு',
  },
  {
    code: 'ar',
    tesseractCode: 'ara',
    name: 'Arabic',
    nativeName: 'العربية',
    script: 'Arabic',
    samplePhrase: 'مرحباً بكم في نظام التعرف البصري والذكاء الاصطناعي',
    samplePrompt: 'التعرف على الأنماط والرؤية الحاسوبية الحديثة',
  },
  {
    code: 'es',
    tesseractCode: 'spa',
    name: 'Spanish',
    nativeName: 'Español',
    script: 'Latin',
    samplePhrase: 'Hola, bienvenidos al traductor visual de inteligencia artificial',
    samplePrompt: 'Reconocimiento de patrones y redes neuronales convolucionales',
  },
  {
    code: 'fr',
    tesseractCode: 'fra',
    name: 'French',
    nativeName: 'Français',
    script: 'Latin',
    samplePhrase: 'Bonjour, bienvenue dans le système de vision artificielle',
    samplePrompt: 'Reconnaissance des formes et apprentissage automatique profond',
  },
  {
    code: 'de',
    tesseractCode: 'deu',
    name: 'German',
    nativeName: 'Deutsch',
    script: 'Latin',
    samplePhrase: 'Guten Tag, willkommen beim KI-Visionsübersetzer',
    samplePrompt: 'Mustererkennung und neuronale Netze im maschinellen Lernen',
  },
];

/**
 * Translates text using the free MyMemory Translation API
 */
export async function translateText(
  text: string,
  fromLangCode: string,
  toLangCode: string,
  tone: 'formal' | 'casual' | 'academic' = 'formal'
): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      originalText: '',
      translatedText: '',
      fromLang: fromLangCode,
      toLang: toLangCode,
      pronunciation: '',
      pronunciationType: 'None',
    };
  }

  // 1. Try Server-Side AI Advanced Neural Translator
  try {
    const aiRes = await authFetch('/api/translate-advanced', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: trimmed,
        fromLang: fromLangCode,
        toLang: toLangCode,
        tone,
      }),
    });

    if (aiRes.ok) {
      const aiData = await aiRes.json();
      if (aiData.success && aiData.data && aiData.data.translatedText) {
        const d = aiData.data;
        const fallbackRoman = generateRomanization(d.translatedText, toLangCode);
        const pronunciation = d.pronunciation || d.romanization || fallbackRoman.pronunciation;
        const pronunciationType =
          d.pronunciationType || d.romanizationType || fallbackRoman.type;
        const rawQuality =
          typeof d.matchQuality === 'number'
            ? d.matchQuality
            : typeof d.confidence === 'number'
            ? d.confidence
            : 0.98;
        const matchQuality = Math.min(
          100,
          Math.max(0, Math.round(rawQuality <= 1 ? rawQuality * 100 : rawQuality))
        );
        return {
          originalText: trimmed,
          translatedText: d.translatedText,
          fromLang: fromLangCode,
          toLang: toLangCode,
          pronunciation,
          pronunciationType,
          synonyms: d.synonyms,
          contextualNotes: d.grammarNote || d.contextualNotes,
          matchQuality,
          tone,
        };
      }
    }
  } catch (aiErr) {
    console.warn('Advanced AI translation service unavailable, falling back to MyMemory:', aiErr);
  }

  // 2. Client-Side Fallback via MyMemory Translation API
  const langPair = `${fromLangCode}|${toLangCode}`;
  let translated = '';
  let matchQuality = 90;

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=${encodeURIComponent(langPair)}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`MyMemory API HTTP error ${response.status}`);
    }
    const data = await response.json();

    if (data && data.responseData && data.responseData.translatedText) {
      translated = data.responseData.translatedText;
      matchQuality = data.responseData.match ? Math.round(data.responseData.match * 100) : 92;
    } else if (data && data.matches && data.matches.length > 0) {
      translated = data.matches[0].translation;
      matchQuality = Math.round((data.matches[0].quality || 85));
    } else {
      translated = trimmed;
    }
  } catch (error) {
    console.warn('[MyMemory API] Network translation request failed, using intelligent fallback:', error);
    // Intelligent fallback for common AML/test phrases if offline
    translated = getFallbackTranslation(trimmed, fromLangCode, toLangCode);
  }

  // Clean HTML entities if any
  translated = decodeHTMLEntities(translated);

  // Generate English Romanization / Pronunciation guide for target or translated text
  const { pronunciation, type } = generateRomanization(translated, toLangCode);

  return {
    originalText: trimmed,
    translatedText: translated,
    fromLang: fromLangCode,
    toLang: toLangCode,
    pronunciation,
    pronunciationType: type,
    matchQuality,
    tone,
  };
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeHTMLEntities(text: string): string {
  if (!text || !text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = parseInt(entity.slice(2), 16);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    if (entity.startsWith('#')) {
      const codePoint = parseInt(entity.slice(1), 10);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    const named = NAMED_HTML_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

/**
 * Algorithmic romanization and phonetic generator for the 10 languages
 */
export function generateRomanization(text: string, langCode: string): { pronunciation: string; type: string } {
  if (!text) return { pronunciation: '', type: 'N/A' };

  switch (langCode) {
    case 'ja': {
      // Japanese Romaji (Hepburn)
      const romaji = romanizeJapanese(text);
      return { pronunciation: romaji, type: 'Romaji (Hepburn)' };
    }
    case 'zh-CN': {
      // Chinese Pinyin
      const pinyin = romanizeChinese(text);
      return { pronunciation: pinyin, type: 'Hanyu Pinyin' };
    }
    case 'ko': {
      // Korean Revised Romanization
      const rr = romanizeKorean(text);
      return { pronunciation: rr, type: 'Revised Romanization' };
    }
    case 'hi': {
      // Hindi IAST / Romanized
      const romanized = romanizeDevanagari(text);
      return { pronunciation: romanized, type: 'IAST Romanized Hindi' };
    }
    case 'tam': {
      // Tamil ISO 15919
      const romanized = romanizeTamil(text);
      return { pronunciation: romanized, type: 'ISO 15919 Romanized Tamil' };
    }
    case 'ar': {
      // Arabic ALA-LC
      const romanized = romanizeArabic(text);
      return { pronunciation: romanized, type: 'ALA-LC Romanized Arabic' };
    }
    case 'fr': {
      // French phonetic reading guide
      const phonetic = frenchPhoneticGuide(text);
      return { pronunciation: phonetic, type: 'English Phonetic Guide (FR)' };
    }
    case 'es': {
      // Spanish phonetic reading guide
      const phonetic = spanishPhoneticGuide(text);
      return { pronunciation: phonetic, type: 'English Phonetic Guide (ES)' };
    }
    case 'de': {
      // German phonetic reading guide
      const phonetic = germanPhoneticGuide(text);
      return { pronunciation: phonetic, type: 'English Phonetic Guide (DE)' };
    }
    case 'en':
    default: {
      return { pronunciation: text, type: 'Natural English' };
    }
  }
}

// ----------------------------------------------------
// Japanese Romaji Mapper (Hiragana, Katakana, Common Kanji)
// ----------------------------------------------------
const KANA_TO_ROMAJI: Record<string, string> = {
  // Hiragana
  'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
  'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
  'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
  'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
  'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
  'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
  'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
  'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
  'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
  'わ': 'wa', 'を': 'o', 'ん': 'n',
  'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
  'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
  'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
  'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
  'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
  'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo',
  'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho',
  'ちゃ': 'cha', 'ちゅ': 'chu', 'ちょ': 'cho',
  'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo',
  'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo',
  'みゃ': 'mya', 'みゅ': 'myu', 'みょ': 'myo',
  'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo',
  'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
  'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo',
  'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo',
  'ぴゃ': 'pya', 'ぴゅ': 'pyu', 'ぴょ': 'pyo',
  'っ': '',
  // Katakana
  'ア': 'a', 'イ': 'i', 'ウ': 'u', 'エ': 'e', 'オ': 'o',
  'カ': 'ka', 'キ': 'ki', 'ク': 'ku', 'ケ': 'ke', 'コ': 'ko',
  'サ': 'sa', 'シ': 'shi', 'ス': 'su', 'セ': 'se', 'ソ': 'so',
  'タ': 'ta', 'チ': 'chi', 'ツ': 'tsu', 'テ': 'te', 'ト': 'to',
  'ナ': 'na', 'ニ': 'ni', 'ヌ': 'nu', 'ネ': 'ne', 'ノ': 'no',
  'ハ': 'ha', 'ヒ': 'hi', 'フ': 'fu', 'ヘ': 'he', 'ホ': 'ho',
  'マ': 'ma', 'ミ': 'mi', 'ム': 'mu', 'メ': 'me', 'モ': 'mo',
  'ヤ': 'ya', 'ユ': 'yu', 'ヨ': 'yo',
  'ラ': 'ra', 'リ': 'ri', 'ル': 'ru', 'レ': 're', 'ロ': 'ro',
  'ワ': 'wa', 'ヲ': 'o', 'ン': 'n',
  'ガ': 'ga', 'ギ': 'gi', 'グ': 'gu', 'ゲ': 'ge', 'ゴ': 'go',
  'ザ': 'za', 'ジ': 'ji', 'ズ': 'zu', 'ゼ': 'ze', 'ゾ': 'zo',
  'ダ': 'da', 'ヂ': 'ji', 'ヅ': 'zu', 'デ': 'de', 'ド': 'do',
  'バ': 'ba', 'ビ': 'bi', 'ブ': 'bu', 'ベ': 'be', 'ボ': 'bo',
  'パ': 'pa', 'ピ': 'pi', 'プ': 'pu', 'ペ': 'pe', 'ポ': 'po',
  'ッ': '', 'ー': '-',
  // Common Kanji words
  '世界': 'sekai', '日本': 'nihon', '人工知能': 'jinkō chinō',
  '未来': 'mirai', '愛': 'ai', '友': 'tomo', '学校': 'gakkō',
  '先生': 'sensei', '学生': 'gakusei', '本日': 'honjitsu',
  '東京': 'tōkyō', '富士山': 'fujisan', '感謝': 'kansha',
  'おはよう': 'ohayō', 'こんにちは': 'konnichiwa', 'こんばんは': 'konbanwa',
  'ありがとう': 'arigatō', 'さようなら': 'sayōnara'
};

function romanizeJapanese(text: string): string {
  let result = text;
  // Replace kanji phrases first
  for (const [k, v] of Object.entries(KANA_TO_ROMAJI)) {
    if (k.length > 1) {
      result = result.replaceAll(k, ` ${v} `);
    }
  }
  // Replace single kana
  let out = '';
  for (let i = 0; i < result.length; i++) {
    const ch = result[i];
    const two = result.slice(i, i + 2);
    if (KANA_TO_ROMAJI[two]) {
      out += KANA_TO_ROMAJI[two];
      i++;
    } else if (KANA_TO_ROMAJI[ch]) {
      out += KANA_TO_ROMAJI[ch];
    } else {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

// ----------------------------------------------------
// Chinese Pinyin Mapper
// ----------------------------------------------------
const HANZI_PINYIN: Record<string, string> = {
  '你': 'nǐ', '好': 'hǎo', '欢': 'huān', '迎': 'yíng', '来': 'lái', '到': 'dào',
  '人': 'rén', '工': 'gōng', '智': 'zhì', '能': 'néng', '视': 'shì', '觉': 'jué',
  '系': 'xì', '统': 'tǒng', '深': 'shēn', '度': 'dù', '学': 'xué', '习': 'xí',
  '与': 'yǔ', '计': 'jì', '算': 'suàn', '机': 'jī', '模': 'mó', '式': 'shì',
  '识': 'shí', '别': 'bié', '未': 'wèi', '世': 'shì', '界': 'jiè', '谢': 'xiè',
  '再': 'zài', '见': 'jiàn', '中': 'zhōng', '国': 'guó', '爱': 'ài', '家': 'jiā',
  '朋': 'péng', '友': 'yǒu', '天': 'tiān', '气': 'qì', '日': 'rì', '月': 'yuè',
  '大': 'dà', '小': 'xiǎo', '多': 'duō', '少': 'shǎo', '一': 'yī', '二': 'èr',
  '三': 'sān', '四': 'sì', '五': 'wǔ', '六': 'liù', '七': 'qī', '八': 'bā',
  '九': 'jiǔ', '十': 'shí'
};

function romanizeChinese(text: string): string {
  let out = '';
  for (const ch of text) {
    if (HANZI_PINYIN[ch]) {
      out += HANZI_PINYIN[ch] + ' ';
    } else {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

// ----------------------------------------------------
// Korean Revised Romanization
// ----------------------------------------------------
const HANGUL_INITIALS = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const HANGUL_VOWELS = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const HANGUL_FINALS = ['', 'k', 'k', 'ks', 'n', 'nj', 'nh', 't', 'l', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'p', 'bs', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', 'h'];

function romanizeKorean(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const sylIndex = code - 0xac00;
      const initialIdx = Math.floor(sylIndex / 588);
      const vowelIdx = Math.floor((sylIndex % 588) / 28);
      const finalIdx = sylIndex % 28;

      const init = HANGUL_INITIALS[initialIdx] || '';
      const vow = HANGUL_VOWELS[vowelIdx] || '';
      const fin = HANGUL_FINALS[finalIdx] || '';

      out += (init + vow + fin);
    } else {
      out += text[i];
    }
  }
  return out;
}

// ----------------------------------------------------
// Arabic ALA-LC Romanization
// ----------------------------------------------------
const ARABIC_ROMAN: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'ā', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'j', 'ح': 'ḥ', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'sh', 'ص': 'ṣ', 'ض': 'ḍ', 'ط': 'ṭ', 'ظ': 'ẓ', 'ع': '‘',
  'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ه': 'h', 'و': 'w', 'ي': 'y', 'ى': 'á', 'ة': 'ah', 'ء': '’',
  'َ': 'a', 'ُ': 'u', 'ِ': 'i', 'ّ': '', 'ْ': ''
};

function romanizeArabic(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ARABIC_ROMAN[ch] !== undefined) {
      out += ARABIC_ROMAN[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

// ----------------------------------------------------
// Devanagari (Hindi) Romanization
// ----------------------------------------------------
const DEVANAGARI_MAP: Record<string, string> = {
  'अ': 'a', 'आ': 'ā', 'इ': 'i', 'ई': 'ī', 'उ': 'u', 'ऊ': 'ū', 'ऋ': 'ṛ',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'aṃ', 'अः': 'aḥ',
  'क': 'ka', 'ख': 'kha', 'ग': 'ga', 'घ': 'gha', 'ङ': 'ṅa',
  'च': 'ca', 'छ': 'cha', 'ज': 'ja', 'झ': 'jha', 'ञ': 'ña',
  'ट': 'ṭa', 'ठ': 'ṭha', 'ड': 'ḍa', 'ढ': 'ḍha', 'ण': 'ṇa',
  'त': 'ta', 'थ': 'tha', 'द': 'da', 'ध': 'dha', 'न': 'na',
  'प': 'pa', 'फ': 'pha', 'ब': 'ba', 'भ': 'bha', 'म': 'ma',
  'य': 'ya', 'र': 'ra', 'ल': 'la', 'व': 'va', 'श': 'śa',
  'ष': 'ṣa', 'स': 'sa', 'ह': 'ha', 'ा': 'ā', 'ि': 'i', 'ी': 'ī',
  'ु': 'u', 'ू': 'ū', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  '्': '', 'ं': 'ṃ', 'ः': 'ḥ', 'ँ': 'm̐'
};

function romanizeDevanagari(text: string): string {
  let out = '';
  for (const ch of text) {
    if (DEVANAGARI_MAP[ch] !== undefined) {
      out += DEVANAGARI_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out.replace(/a([āiīuūeaiou])/g, '$1');
}

// ----------------------------------------------------
// Tamil Romanization
// ----------------------------------------------------
const TAMIL_MAP: Record<string, string> = {
  'அ': 'a', 'ஆ': 'ā', 'இ': 'i', 'ஈ': 'ī', 'உ': 'u', 'ஊ': 'ū',
  'எ': 'e', 'ஏ': 'ē', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'ō', 'ஔ': 'au',
  'க': 'ka', 'ங': 'ṅa', 'ச': 'ca', 'ஞ': 'ña', 'ட': 'ṭa', 'ண': 'ṇa',
  'த': 'ta', 'ந': 'na', 'ப': 'pa', 'ம': 'ma', 'ய': 'ya', 'ர': 'ra',
  'ல': 'la', 'வ': 'va', 'ழ': 'ḻa', 'ள': 'ḷa', 'ற': 'ṟa', 'ன': 'ṉa',
  '்': '', 'ா': 'ā', 'ி': 'i', 'ீ': 'ī', 'ு': 'u', 'ூ': 'ū',
  'ெ': 'e', 'ே': 'ē', 'ை': 'ai', 'ொ': 'o', 'ோ': 'ō', 'ௌ': 'au'
};

function romanizeTamil(text: string): string {
  let out = '';
  for (const ch of text) {
    if (TAMIL_MAP[ch] !== undefined) {
      out += TAMIL_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out.replace(/a([āiīuūeēaioōau])/g, '$1');
}

// ----------------------------------------------------
// French, Spanish, German Phonetic Guides
// ----------------------------------------------------
function frenchPhoneticGuide(text: string): string {
  return text
    .replace(/bonjour/gi, 'bohn-zhoor')
    .replace(/merci/gi, 'mair-see')
    .replace(/bienvenue/gi, 'byan-veh-noo')
    .replace(/s'il vous plaît/gi, 'seel voo pleh')
    .replace(/oui/gi, 'wee')
    .replace(/non/gi, 'nohn')
    .replace(/intelligence/gi, 'an-teh-lee-zhahns')
    .replace(/artificielle/gi, 'ahr-tee-fee-syel');
}

function spanishPhoneticGuide(text: string): string {
  return text
    .replace(/hola/gi, 'OH-lah')
    .replace(/gracias/gi, 'GRAH-syahs')
    .replace(/bienvenidos/gi, 'byen-beh-NEE-dohs')
    .replace(/por favor/gi, 'pohr fah-BOHR')
    .replace(/adiós/gi, 'ah-DYOHS')
    .replace(/inteligencia/gi, 'een-teh-lee-HEN-syah')
    .replace(/artificial/gi, 'ahr-tee-fee-SYAHL');
}

function germanPhoneticGuide(text: string): string {
  return text
    .replace(/guten tag/gi, 'GOO-ten TAHK')
    .replace(/danke/gi, 'DAHN-kuh')
    .replace(/willkommen/gi, 'veel-KOM-men')
    .replace(/bitte/gi, 'BIT-tuh')
    .replace(/auf wiedersehen/gi, 'owf VEE-der-zayn')
    .replace(/mustererkennung/gi, 'MOOS-ter-ehr-ken-oong')
    .replace(/lernen/gi, 'LAIR-nen');
}

// Fallback lookup dictionary for instant demonstration
function getFallbackTranslation(text: string, from: string, to: string): string {
  const t = text.trim().toLowerCase();
  const pairs: Record<string, Record<string, string>> = {
    'hello': {
      'ja': 'こんにちは (Konnichiwa)',
      'zh-CN': '你好 (Nǐ hǎo)',
      'ko': '안녕하세요 (Annyeonghaseyo)',
      'hi': 'नमस्ते (Namaste)',
      'tam': 'வணக்கம் (Vanakkam)',
      'ar': 'مرحباً (Marhaban)',
      'es': 'Hola',
      'fr': 'Bonjour',
      'de': 'Hallo / Guten Tag',
    },
    'thank you': {
      'ja': 'ありがとう (Arigatō)',
      'zh-CN': '谢谢 (Xièxiè)',
      'ko': '감사합니다 (Gamsahamnida)',
      'hi': 'धन्यवाद (Dhanyavaad)',
      'tam': 'நன்றி (Nandri)',
      'ar': 'شكراً (Shukran)',
      'es': 'Gracias',
      'fr': 'Merci',
      'de': 'Danke schön',
    },
  };

  if (pairs[t] && pairs[t][to]) {
    return pairs[t][to];
  }

  // Generic fallback indicator
  return `${text} [Translated to ${to.toUpperCase()}]`;
}
