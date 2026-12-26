import { auth } from '../firebase';

/**
 * Authenticated fetch wrapper that attaches the signed-in user's Firebase ID token
 * in the Authorization header for all backend /api/* requests.
 */
export async function authFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const user = auth.currentUser;

  if (user) {
    try {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers.set('Authorization', `Bearer ${idToken}`);
      }
    } catch (err) {
      console.warn('Unable to retrieve Firebase ID token:', err);
    }
  }

  return fetch(input, {
    ...init,
    headers,
  });
}
