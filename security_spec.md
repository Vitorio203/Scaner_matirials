# Security Specification — Scaner materiale (Firestore Sync)

## 1. Data Invariants
1. Every document in `/rooms/{roomId}/groups/{groupId}` and `/rooms/{roomId}/items/{itemId}` belongs to an existing room and can only be read, listed, created, updated, or deleted by an authenticated, email-verified user who has a member document at `/rooms/{roomId}/members/{uid}`.
2. A `/rooms/{roomId}` document can only be created atomically alongside the creator's `/rooms/{roomId}/members/{uid}` document (`role: 'owner'`).
3. A `/rooms/{roomId}/members/{uid}` document stores no PII (no email, phone, or address) — only `userId`, `deviceName`, `role`, `joinedAt`, `lastSeenAt`. Users may only write their own member document and cannot self-escalate `role` to `'owner'` on an existing room owned by someone else.
4. Every `/rooms/{roomId}/items/{itemId}` must reference a valid existing (or atomically created) `groupId` inside the same room.
5. All IDs (`roomId`, `groupId`, `itemId`, `userId`, `updatedBy`, `ownerId`) match strict alphanumeric/underscore/hyphen patterns and length limits.
6. All strings are size-bounded; all server timestamp fields (`createdAt`, `updatedAt` on rooms, `joinedAt`/`lastSeenAt` on members, `serverCreatedAt`/`serverUpdatedAt` on groups & items) must equal `request.time`.
7. Shadow fields are rejected via `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Malicious Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: Reading `/rooms/ATELIER1/items` with `auth == null`.
2. **Unverified email write**: Creating `/rooms/ATELIER1` with `token.email_verified == false`.
3. **Orphan room creation**: Creating `/rooms/ATELIER1` without atomically creating `/rooms/ATELIER1/members/{uid}`.
4. **Owner spoofing on create**: Creating `/rooms/ATELIER1` with `ownerId: "victim-uid"` when `auth.uid == "attacker-uid"`.
5. **Role escalation on join**: Creating `/rooms/ATELIER1/members/attacker-uid` with `role: "owner"` for a room owned by another user.
6. **Non-member item read**: Listing `/rooms/ATELIER1/items` as a verified user who has no member doc in `ATELIER1`.
7. **Shadow field injection on group create**: Creating a group with extra field `isAdmin: true`.
8. **Shadow field injection on item update**: Updating an item with extra field `rawQr: "hacked"` or `isVerified: true`.
9. **ID poisoning**: Creating a group with document ID `"bad/id$with spaces"` or >120 chars.
10. **Orphan item create**: Creating an item referencing a non-existent `groupId: "missing-group"`.
11. **Timestamp spoofing**: Creating an item with `serverCreatedAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
12. **Blanket room scraping**: Calling `list` on `/rooms` without filtering `ownerId == request.auth.uid`.
