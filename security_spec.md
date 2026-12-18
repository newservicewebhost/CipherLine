# Chatly Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity Integrity**: Every user-owned document (`users`, `userDirectory`, `devices`, `inbox`, `blocked`, `callLogs`, `messages`, `reactions`, `typing`, `calls`, `candidates`, `reports`) enforces `uid`/`senderId`/`userId`/`ownerId`/`reporterUid == request.auth.uid` on creation and immutability on update.
2. **PII Isolation**: Email addresses and wrapped E2EE private key material reside exclusively in `/users/{userId}` and `/users/{userId}/private/vault` (strictly `isOwner(userId)`). Public `/userDirectory/{userId}` never stores emails, phone numbers, or addresses. Admins moderate metadata and user controls without ever bypassing E2EE room keys or private vaults.
3. **RBAC Admin Gate**: Administrative actions verify `isAdmin()` via either verified bootstrapped super-admin email (`email_verified == true`) or trusted server-checked `/admins/{request.auth.uid}` membership. Normal users can never self-assign admin roles, grant verified badges (`/userControls`), or alter `/platformConfig/global`.
4. **Master Gate Membership**: No user can read, message, react, signal calls, or view files in `/chats/{chatId}` unless `/chats/{chatId}/members/{request.auth.uid}` exists (with metadata-only read/moderation escape hatch for verified `isAdmin()`).
5. **End-to-End Encryption Payload Isolation**: Message plaintext and file contents are encrypted client-side via AES-GCM-256 (`ciphertext` + `iv`) before storage; Firestore rules enforce strict length caps (`<= 700000` chars) and reject unapproved/shadow fields.
6. **Path & Size Hardening**: Every document ID path variable matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and every string/list enforces explicit size boundaries.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The Dirty Dozen Adversarial Payloads
1. **Shadow Field Injection**: Creating a `/userDirectory/{uid}` doc with an unexpected field `isAdmin: true` -> Rejected by `keys().hasOnly(...)`.
2. **Self-Admin Escalation**: A non-admin creating `/admins/{myUid}` with `role: 'super_admin'` -> Rejected by `isAdmin()`.
3. **Email Spoofing Admin Bypass**: Signing in with `newservicewebhost@gmail.com` where `email_verified == false` -> Rejected by `isVerifiedSignedIn()`.
4. **Self-Unsuspension / Badge Spoofing**: A suspended user updating `/userControls/{myUid}` to `{ suspended: false, verifiedBadge: true }` -> Rejected by `isAdmin()`.
5. **Platform Config Tampering**: A normal user disabling `maintenanceMode` or altering `maxAttachmentMb` in `/platformConfig/global` -> Rejected by `isAdmin()`.
6. **Report Resolution Spoofing**: A user creating `/reports/{id}` with pre-set `status: 'resolved'` or updating their own report status -> Rejected by `incoming().status == 'open'` on create and `isAdmin()` on update.
7. **Identity Spoofing on Message**: Sending `/chats/{chatId}/messages/{msgId}` with `senderId: "victim_uid"` while authenticated as attacker -> Rejected by `incoming().senderId == request.auth.uid`.
8. **Non-Member Message Read**: Reading `/chats/{chatId}/messages` without being in `/chats/{chatId}/members` -> Rejected by `isChatMember(chatId)`.
9. **PII Scraping**: Reading `/users/{otherUid}` or `/users/{otherUid}/private/vault` as another authenticated user -> Rejected by `isOwner(userId)`.
10. **1.5KB ID Poisoning**: Creating `/reports/{1500_char_id}` -> Rejected by `isValidId(reportId)` (`<= 128` chars).
11. **Denial of Wallet Payload**: Sending a 2MB `ciphertext` string in a single message doc -> Rejected by `ciphertext.size() <= 700000`.
12. **Timestamp Backdating**: Creating `/adminAuditLogs/{id}` or `/reports/{id}` with past `createdAt` -> Rejected by `incoming().createdAt == request.time`.
