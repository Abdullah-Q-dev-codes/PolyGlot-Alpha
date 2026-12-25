# Security Specification — PolyGlot Alpha Firebase Backend

## 1. Data Invariants
1. **Strict Owner Isolation**: A user can only read, create, update, or delete their own `/users/{userId}` document (`request.auth.uid == userId`). Listing `/users` is forbidden.
2. **PII Protection**: User `email` is never readable by any other authenticated or unauthenticated user.
3. **History Ownership & Immutability**: Every `/history/{historyId}` record must reference an existing `/users/{userId}` profile where `userId == request.auth.uid`. `list` queries strictly enforce `resource.data.userId == request.auth.uid`. History records cannot be updated after creation (only created, read, or deleted by their owner).
4. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
5. **Server Timestamps**: `createdAt`, `updatedAt`, and `timestamp` must equal `request.time`.
6. **Streak & Counter Integrity**: On user creation, `streak` must be `0` or `1` and `totalTranslations` must be `0`. On update, `streak` can only reset to `0`, remain unchanged, or increment by `1`, and `totalTranslations` can only increment by `1`.
7. **Strict Schema & Bounds**: Every string field enforces `.size()` limits matching `firebase-blueprint.json`, IDs match `^[a-zA-Z0-9_\-]+$`, and shadow/ghost fields are blocked via `hasAll` / `hasOnly`.
8. **Server-Only Secrets**: `GEMINI_API_KEY` remains exclusively in server-side `process.env` inside `server.ts`.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/alice`
2. Authenticated user `bob` reading `/users/alice` (PII isolation)
3. Authenticated user `bob` listing `/users`
4. User `alice` creating `/users/alice` with unverified email (`email_verified: false`)
5. User `alice` creating `/users/alice` with ghost field `{ isAdmin: true }`
6. User `alice` updating `/users/alice` setting `streak: 9999` (jumping > +1)
7. User `alice` updating `/users/alice` with tampered `createdAt` timestamp
8. User `bob` creating `/history/h1` with `userId: "alice"` (identity spoofing)
9. User `bob` listing `/history` without `where('userId', '==', 'bob')` (blanket list)
10. User `alice` creating `/history/h2` with client-forged `timestamp` (`!= request.time`)
11. User `alice` creating `/history/h3` with 20,000-char `originalText` (exceeds maxLength 10000)
12. User `bob` deleting `/history/alice_doc` (cross-user delete)

## 3. Verification
All 12 payloads are verified against `firestore.rules` via `@firebase/eslint-plugin-security-rules` and the rule test definitions in `firestore.rules.test.ts`.
