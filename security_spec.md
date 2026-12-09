# Security Specification: Perplexity Clone Firestore Rules

## 1. Data Invariants
- Every user document under `/users/{userId}` and its subcollections (`sessions`, `messages`, `projects`, `teammates`, `automations`, `artifacts`) is strictly owned by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
- Subcollection `list` operations rely on the bound parent path wildcard `isOwner(userId)` (no client-side delegation; queries under any other `userId` are denied, and `orderBy` + `limit` queries require no extra composite indexes).
- Every document ID path variable must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$` and `<= 128` chars).
- Every `userId` (or `ownerId`) field in incoming documents must equal `request.auth.uid` on create and remain immutable on update.
- `createdAt` is verified to equal `request.time` on create and remain immutable on update; `updatedAt` is verified to equal `request.time` on create and update.
- Messages under `/users/{userId}/sessions/{sessionId}/messages/{messageId}` must verify that the parent `/users/{userId}/sessions/{sessionId}` document exists (`exists()`).
- `/sharedSessions/{shareId}` allows single-document `get` (not `list` to prevent scraping), and `create`/`delete` only by `ownerId == request.auth.uid`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/users/{uid}` -> `PERMISSION_DENIED`
2. Cross-user read on `/users/{otherUid}/sessions/{sid}` -> `PERMISSION_DENIED`
3. Unverified email (`email_verified: false`) attempting create -> `PERMISSION_DENIED`
4. Identity spoofing (`userId: "victim-uid"` inside `/users/{attackerUid}/projects/{pid}`) -> `PERMISSION_DENIED`
5. Shadow field injection (`{ ..., isAdmin: true }`) -> `PERMISSION_DENIED`
6. Oversized ID path poisoning (`1500`-char `{sessionId}`) -> `PERMISSION_DENIED`
7. Client-forged `createdAt` timestamp (`createdAt != request.time`) -> `PERMISSION_DENIED`
8. Mutating `createdAt` or `userId` on update -> `PERMISSION_DENIED`
9. Invalid `plan` enum (`plan: "enterprise_hack"`) on user update -> `PERMISSION_DENIED`
10. Orphaned message creation where parent `sessionId` does not exist -> `PERMISSION_DENIED`
11. Listing `/sharedSessions` collection to scrape shared threads -> `PERMISSION_DENIED`
12. Deleting another user's `/sharedSessions/{shareId}` -> `PERMISSION_DENIED`
