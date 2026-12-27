import { getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: [
      indexedDBLocalPersistence,
      browserLocalPersistence,
      browserSessionPersistence,
      inMemoryPersistence,
    ],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  authInstance = getAuth(app);
}

export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface FormattedAuthError {
  code: string;
  message: string;
  display: string;
}

/**
 * Normalizes Firebase Auth errors into a consistent diagnostic string that always includes the error code.
 */
export function formatAuthError(err: unknown): FormattedAuthError {
  const errObj = err as { code?: unknown; message?: unknown } | null | undefined;
  const code = errObj?.code ? String(errObj.code) : 'auth/unknown';
  const rawMessage = errObj?.message
    ? String(errObj.message)
    : String(err || 'Unknown authentication error.');
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';

  let hint = '';
  if (code === 'auth/unauthorized-domain') {
    hint = `Domain "${hostname}" is not authorized. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  } else if (code === 'auth/operation-not-allowed') {
    hint = 'This sign-in method is disabled in Firebase Console → Authentication → Sign-in method.';
  } else if (code === 'auth/email-already-in-use') {
    hint = 'An account already exists with this email. Switch to Sign In instead.';
  } else if (code === 'auth/invalid-email') {
    hint = 'Please enter a valid email address.';
  } else if (code === 'auth/weak-password') {
    hint = 'Password must be at least 6 characters long.';
  } else if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    hint = 'Incorrect email or password. Double-check your details or create an account.';
  } else if (code === 'auth/too-many-requests') {
    hint = 'Too many attempts. Please wait a moment and try again.';
  } else if (code === 'auth/user-disabled') {
    hint = 'This account has been disabled.';
  } else if (code === 'auth/missing-initial-state') {
    hint =
      'Browser storage was cleared or partitioned during sign-in. Enable cookies/storage for this site and try again.';
  } else if (code === 'auth/web-storage-unsupported') {
    hint = 'Web storage or cookies are blocked in this browser. Enable site storage and try again.';
  } else if (code === 'auth/redirect-cancelled-by-user') {
    hint = 'Google sign-in was canceled before finishing.';
  } else if (code === 'auth/network-request-failed') {
    hint = 'Network request failed. Check your internet connection and try again.';
  } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    hint = 'Sign-in was canceled before finishing.';
  } else if (code === 'auth/popup-blocked') {
    hint = 'Browser blocked the Google sign-in window.';
  }

  const display = hint
    ? `[${code}] ${hint}`
    : `[${code}] ${rawMessage}`;

  return { code, message: rawMessage, display };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
