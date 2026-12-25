/**
 * Security test specification for firestore.rules (Dirty Dozen payloads).
 * Designed for execution against the Firestore Emulator with @firebase/rules-unit-testing.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, description: 'Unauthenticated read of /users/alice', expected: 'PERMISSION_DENIED' },
  { id: 2, description: 'Bob reading /users/alice (PII email isolation)', expected: 'PERMISSION_DENIED' },
  { id: 3, description: 'Bob listing /users collection', expected: 'PERMISSION_DENIED' },
  { id: 4, description: 'Unverified user creating /users/alice', expected: 'PERMISSION_DENIED' },
  { id: 5, description: 'Alice creating /users/alice with ghost field { isAdmin: true }', expected: 'PERMISSION_DENIED' },
  { id: 6, description: 'Alice updating /users/alice with streak: 9999', expected: 'PERMISSION_DENIED' },
  { id: 7, description: 'Alice updating /users/alice with tampered createdAt', expected: 'PERMISSION_DENIED' },
  { id: 8, description: 'Bob creating /history/h1 with userId: "alice"', expected: 'PERMISSION_DENIED' },
  { id: 9, description: 'Bob listing /history without where("userId", "==", "bob")', expected: 'PERMISSION_DENIED' },
  { id: 10, description: 'Alice creating /history/h2 with forged client timestamp', expected: 'PERMISSION_DENIED' },
  { id: 11, description: 'Alice creating /history/h3 with 20,000-char originalText', expected: 'PERMISSION_DENIED' },
  { id: 12, description: 'Bob deleting /history/alice_doc', expected: 'PERMISSION_DENIED' },
] as const;
