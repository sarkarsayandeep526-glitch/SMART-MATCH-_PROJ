# Smart Match — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Default-Deny Catch-All**: Every path not explicitly matched is unconditionally denied (`allow read, write: if false;`).
2. **Verified Identity Ownership**: Only a signed-in user with `request.auth.token.email_verified == true` and `request.auth.uid == userId` can read, create, update, or delete `/users/{userId}` or any sub-document under `/users/{userId}/customBrands/{brandId}`.
3. **Master Gate Relational Sync**: A `CustomBrand` document under `/users/{userId}/customBrands/{brandId}` cannot be created, read (`get`), updated, or deleted unless the parent `/users/{userId}` document exists and its `uid` field equals `request.auth.uid`.
4. **Strict Key & Type Schema Blueprint**:
   - `UserProfile` requires exact keys (`uid`, `displayName`, `gender`, `chest`, `waist`, `hips`, `arm`, `inseam`, `foot`, `favoriteBrands`, `selectedBrand`, `compareBrandA`, `compareBrandB`, `createdAt`, `updatedAt`), bounded anatomical centimeter numbers, `favoriteBrands.size() <= 50`, and server timestamps (`request.time`).
   - `CustomBrand` requires exact keys (`id`, `ownerId`, `name`, `origin`, `logoText`, `logoClass`, `logoUrl`, `domain`, `fitProfile`, `description`, `charts`, `createdAt`, `updatedAt`), native `charts` Map, and immutable `id`, `ownerId`, and `createdAt`.
5. **Action-Based Updates & Immortal Fields**:
   - All updates wrap `isValidUserProfile(incoming(), userId)` or `isValidCustomBrand(incoming(), userId, brandId)` first.
   - `uid`, `ownerId`, `id`, and `createdAt` are strictly immutable (`incoming().createdAt == existing().createdAt`).
   - `updatedAt` must equal `request.time`.

---

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Payload 1 (Unauthenticated Profile Creation)**: `auth = null` attempting `create` on `/users/user_1` -> `PERMISSION_DENIED`.
2. **Payload 2 (Unverified Email Spoofing)**: `auth = { uid: 'user_1', token: { email_verified: false } }` attempting `create` on `/users/user_1` -> `PERMISSION_DENIED`.
3. **Payload 3 (Cross-User Identity Spoofing)**: `auth.uid = 'attacker_99'` attempting `create` on `/users/victim_1` or setting `uid: 'victim_1'` -> `PERMISSION_DENIED`.
4. **Payload 4 (Shadow Field / Ghost Privilege Escalation)**: Adding `"isAdmin": true` or `"role": "superuser"` to `/users/user_1` -> `PERMISSION_DENIED`.
5. **Payload 5 (ID Poisoning Attack)**: Creating `/users/user_1/customBrands/invalid$id!with/slashes` or a 200-character document ID -> `PERMISSION_DENIED`.
6. **Payload 6 (Anatomical Boundary Overflow)**: Setting `chest: 99999` or `foot: -10` on `/users/user_1` -> `PERMISSION_DENIED`.
7. **Payload 7 (Unbounded Array Exhaustion)**: Sending `favoriteBrands` with 51 elements on `/users/user_1` -> `PERMISSION_DENIED`.
8. **Payload 8 (Array Type Poisoning)**: Sending `favoriteBrands: [12345]` (non-string element) on `/users/user_1` -> `PERMISSION_DENIED`.
9. **Payload 9 (Timestamp Forgery)**: Setting `createdAt` or `updatedAt` to a past/future client timestamp (`request.time - 1000s`) -> `PERMISSION_DENIED`.
10. **Payload 10 (Immortal Field Mutation)**: Attempting to mutate `createdAt` or `uid` during an `update` on `/users/user_1` -> `PERMISSION_DENIED`.
11. **Payload 11 (Orphaned Subcollection Write)**: Creating `/users/user_1/customBrands/nike` when `/users/user_1` does not exist -> `PERMISSION_DENIED`.
12. **Payload 12 (Cross-User PII / Profile Scraping)**: `auth.uid = 'user_2'` attempting `get` or `list` on `/users/user_1` or `/users/user_1/customBrands` -> `PERMISSION_DENIED`.
