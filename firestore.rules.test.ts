/**
 * Phase 0 TDD Security Test Runner for Smart Match Firestore Rules
 * Verifies that all 12 "Dirty Dozen" adversarial payloads return PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: "get" | "list" | "create" | "update" | "delete";
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: "PERMISSION_DENIED";
}

export const DIRTY_DOZEN_SECURITY_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: "Unauthenticated Profile Creation",
    collectionPath: "/users/user_1",
    operation: "create",
    auth: null,
    payload: { uid: "user_1", displayName: "Anon" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 2,
    name: "Unverified Email Spoofing",
    collectionPath: "/users/user_1",
    operation: "create",
    auth: { uid: "user_1", email_verified: false },
    payload: { uid: "user_1", displayName: "Spoofer" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 3,
    name: "Cross-User Identity Spoofing",
    collectionPath: "/users/victim_1",
    operation: "create",
    auth: { uid: "attacker_99", email_verified: true },
    payload: { uid: "victim_1", displayName: "Attacker" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 4,
    name: "Shadow Field / Ghost Privilege Injection",
    collectionPath: "/users/user_1",
    operation: "update",
    auth: { uid: "user_1", email_verified: true },
    payload: { uid: "user_1", isAdmin: true },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 5,
    name: "ID Poisoning Attack on CustomBrand",
    collectionPath: "/users/user_1/customBrands/invalid$id!",
    operation: "create",
    auth: { uid: "user_1", email_verified: true },
    payload: { id: "invalid$id!", ownerId: "user_1" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 6,
    name: "Anatomical Measurement Boundary Overflow",
    collectionPath: "/users/user_1",
    operation: "update",
    auth: { uid: "user_1", email_verified: true },
    payload: { chest: 99999, foot: -5 },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 7,
    name: "Unbounded FavoriteBrands Array Exhaustion (> 50 items)",
    collectionPath: "/users/user_1",
    operation: "update",
    auth: { uid: "user_1", email_verified: true },
    payload: { favoriteBrands: new Array(51).fill("zara") },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 8,
    name: "Array Element Type Poisoning",
    collectionPath: "/users/user_1",
    operation: "update",
    auth: { uid: "user_1", email_verified: true },
    payload: { favoriteBrands: [12345] },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 9,
    name: "Client Timestamp Forgery",
    collectionPath: "/users/user_1",
    operation: "create",
    auth: { uid: "user_1", email_verified: true },
    payload: { createdAt: "1999-01-01T00:00:00Z" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 10,
    name: "Immortal Field (createdAt / uid) Mutation on Update",
    collectionPath: "/users/user_1",
    operation: "update",
    auth: { uid: "user_1", email_verified: true },
    payload: { createdAt: "2026-01-01T00:00:00Z" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 11,
    name: "Orphaned CustomBrand Write Without Parent UserProfile",
    collectionPath: "/users/nonexistent_user/customBrands/zara",
    operation: "create",
    auth: { uid: "nonexistent_user", email_verified: true },
    payload: { id: "zara", ownerId: "nonexistent_user" },
    expectedResult: "PERMISSION_DENIED"
  },
  {
    id: 12,
    name: "Cross-User Profile & Subcollection Scraping",
    collectionPath: "/users/user_1/customBrands",
    operation: "list",
    auth: { uid: "user_2", email_verified: true },
    expectedResult: "PERMISSION_DENIED"
  }
];
