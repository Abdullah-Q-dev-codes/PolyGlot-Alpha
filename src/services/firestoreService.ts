import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export type HistorySourceType = 'text' | 'camera' | 'drawing' | 'math';

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  streak: number;
  longestStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
  totalTranslations: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TranslationHistoryDoc {
  id: string;
  originalText: string;
  translatedText: string;
  fromLanguage: string;
  toLanguage: string;
  timestamp: Timestamp | null;
  userId: string;
  sourceType?: HistorySourceType;
  pronunciation?: string;
}

// Validation limits synced verbatim with firebase-blueprint.json & firestore.rules
const MAX_DISPLAY_NAME = 120;
const MAX_EMAIL = 254;
const MAX_PHOTO_URL = 500;
const MAX_TEXT_LENGTH = 10000;
const MAX_LANG_CODE = 32;
const LANG_CODE_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function sanitizeLangCode(code: string): string {
  const cleaned = code.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, MAX_LANG_CODE);
  return LANG_CODE_REGEX.test(cleaned) && cleaned.length > 0 ? cleaned : 'auto';
}

function sanitizePhotoUrl(url: string | null | undefined): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim().slice(0, MAX_PHOTO_URL);
  return trimmed.startsWith('https://') ? trimmed : '';
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateStringUTC(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function getDaysDifference(fromDateStr: string, toDateStr: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDateStr) || !/^\d{4}-\d{2}-\d{2}$/.test(toDateStr)) {
    return 999;
  }
  const diffMs = parseDateStringUTC(toDateStr) - parseDateStringUTC(fromDateStr);
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Ensures the signed-in user has a profile document in `/users/{uid}` and updates their daily streak:
 * - First login: starts at streak = 1
 * - Same day: keeps current streak (skips unnecessary write if profile fields unchanged)
 * - Next consecutive day: increments streak by 1
 * - Missed 1 or more days: resets streak to 0
 */
export async function syncUserProfileAndStreak(user: User): Promise<UserProfileDoc> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const today = getLocalDateString();

  const safeDisplayName = sanitizeText(
    user.displayName || user.email?.split('@')[0] || 'PolyGlot User',
    MAX_DISPLAY_NAME
  );
  const safeEmail = sanitizeText(user.email || '', MAX_EMAIL);
  const safePhotoURL = sanitizePhotoUrl(user.photoURL);

  try {
    const snap = await getDoc(userRef);

    if (!snap.exists()) {
      const newProfile: UserProfileDoc = {
        uid: user.uid,
        displayName: safeDisplayName,
        email: safeEmail,
        photoURL: safePhotoURL,
        streak: 1,
        longestStreak: 1,
        lastActiveDate: today,
        totalTranslations: 0,
      };
      await setDoc(userRef, {
        ...newProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return newProfile;
    }

    const existing = snap.data() as UserProfileDoc;
    const prevDate = existing.lastActiveDate || today;
    const dayDiff = getDaysDifference(prevDate, today);

    let nextStreak = typeof existing.streak === 'number' ? existing.streak : 0;
    let nextLastDate = prevDate;

    if (dayDiff === 1) {
      nextStreak = nextStreak + 1;
      nextLastDate = today;
    } else if (dayDiff > 1) {
      // User missed at least one full day — reset streak to 0
      nextStreak = 0;
      nextLastDate = today;
    } else if (dayDiff < 0) {
      // Clock skew guard: keep existing values without rolling date backward
      nextLastDate = prevDate;
    }

    const nextLongest = Math.max(
      typeof existing.longestStreak === 'number' ? existing.longestStreak : 0,
      nextStreak
    );

    const profileChanged =
      existing.displayName !== safeDisplayName ||
      existing.photoURL !== safePhotoURL ||
      existing.email !== safeEmail;
    const streakChanged =
      nextStreak !== existing.streak ||
      nextLongest !== existing.longestStreak ||
      nextLastDate !== existing.lastActiveDate;

    if (profileChanged || streakChanged) {
      await updateDoc(userRef, {
        displayName: safeDisplayName,
        email: safeEmail,
        photoURL: safePhotoURL,
        streak: nextStreak,
        longestStreak: nextLongest,
        lastActiveDate: nextLastDate,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      ...existing,
      uid: user.uid,
      displayName: safeDisplayName,
      email: safeEmail,
      photoURL: safePhotoURL,
      streak: nextStreak,
      longestStreak: nextLongest,
      lastActiveDate: nextLastDate,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

/**
 * Atomically saves a translation record in `/history/{id}` and increments `/users/{uid}.totalTranslations`.
 */
export async function saveTranslationToHistory(params: {
  userId: string;
  originalText: string;
  translatedText: string;
  fromLanguage: string;
  toLanguage: string;
  sourceType?: HistorySourceType;
  pronunciation?: string;
}): Promise<string | null> {
  const originalText = sanitizeText(params.originalText, MAX_TEXT_LENGTH);
  const translatedText = sanitizeText(params.translatedText, MAX_TEXT_LENGTH);

  if (!params.userId || !originalText || !translatedText) {
    return null;
  }

  const fromLanguage = sanitizeLangCode(params.fromLanguage);
  const toLanguage = sanitizeLangCode(params.toLanguage);
  const pronunciation = params.pronunciation
    ? sanitizeText(params.pronunciation, MAX_TEXT_LENGTH)
    : undefined;

  const historyRef = doc(collection(db, 'history'));
  const userRef = doc(db, 'users', params.userId);

  const payload: Record<string, unknown> = {
    originalText,
    translatedText,
    fromLanguage,
    toLanguage,
    timestamp: serverTimestamp(),
    userId: params.userId,
    sourceType: params.sourceType || 'text',
  };

  if (pronunciation !== undefined) {
    payload.pronunciation = pronunciation;
  }

  try {
    const batch = writeBatch(db);
    batch.set(historyRef, payload);
    batch.update(userRef, {
      totalTranslations: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return historyRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `history/${historyRef.id}`);
  }
}

/**
 * Subscribes to the signed-in user's translation history (strictly scoped by `userId`).
 * Sorts descending client-side so no extra composite index is required on first run.
 */
export function subscribeToUserHistory(
  uid: string,
  onData: (items: TranslationHistoryDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'history';
  const q = query(collection(db, path), where('userId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: TranslationHistoryDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          originalText: String(data.originalText || ''),
          translatedText: String(data.translatedText || ''),
          fromLanguage: String(data.fromLanguage || 'auto'),
          toLanguage: String(data.toLanguage || 'en'),
          timestamp: (data.timestamp as Timestamp) || null,
          userId: String(data.userId || uid),
          sourceType: (data.sourceType as HistorySourceType) || 'text',
          pronunciation: typeof data.pronunciation === 'string' ? data.pronunciation : '',
        };
      });

      items.sort((a, b) => {
        const msA = a.timestamp?.toMillis?.() ?? Date.now();
        const msB = b.timestamp?.toMillis?.() ?? Date.now();
        return msB - msA;
      });

      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Deletes a single history entry owned by the current user.
 */
export async function deleteHistoryEntry(historyId: string): Promise<void> {
  const path = `history/${historyId}`;
  try {
    await deleteDoc(doc(db, 'history', historyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Deletes all provided history IDs in chunks of 400 (below Firestore 500-op batch limit).
 */
export async function deleteAllHistoryEntries(historyIds: string[]): Promise<void> {
  if (historyIds.length === 0) return;
  try {
    for (let i = 0; i < historyIds.length; i += 400) {
      const chunk = historyIds.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((id) => {
        batch.delete(doc(db, 'history', id));
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'history');
  }
}
