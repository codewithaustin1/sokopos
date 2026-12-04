# Security Summary

**Reviewed Files**: 9 (`server.ts`, `functions/api/[[route]].ts`, `src/context/PosContext.tsx`, `src/lib/pinSecurityService.ts`, `src/types/storage.ts`, `src/App.tsx`, `src/components/SignInView.tsx`, `src/components/SignOutConfirmModal.tsx`, `src/components/PinLockModal.tsx`, `src/components/Header.tsx`)
**Issues Resolved**: 9

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated Hash Oracle | `server.ts` / `functions/api/[[route]].ts` | 2179 / 261 | The `/api/auth/verify-pin` endpoint evaluated any caller-supplied bcrypt `$2a$`/`$2b$`/`$2y$` hash without checking who made the request, letting an anonymous caller probe arbitrary PIN hashes against the server. | High | Fixed | Required verified Bearer authentication (`verifyStaffTerminalToken` or `verifyFirebaseIdToken` in Node, `verifyEdgeCaller` on Cloudflare) before accepting client-supplied hash verification; unauthenticated requests now fail with HTTP 401. |
| Offline Owner Brute-Force | `src/context/PosContext.tsx` | 1094 | `verifyOfflineOwnerPassword` checked cached PBKDF2 owner credentials in `localStorage` with zero attempt limits or lockout cooldown, enabling unlimited offline password guessing. | High | Fixed | Added per-email attempt tracking (`OFFLINE_OWNER_ATTEMPTS_KEY`) enforcing a 5-attempt limit and 15-minute lockout cooldown, plus immediate cleanup of cached offline owner verifiers when `forceLogoutSession` triggers for `'admin_action'`. |
| Unclosed Shift Data Loss on Logout | `src/context/PosContext.tsx` | 10228 | `logout` and `forceLogoutSession` wiped local IndexedDB tenant stores immediately after queueing React state updates, discarding open-shift sales totals, OPFS snapshots, and durable cloud sync entries if the user closed the tab or was offline. | High | Fixed | Added `preserveShiftBeforeTeardown` to compute exact shift cash/sales totals, snapshot OPFS records, enqueue a `'sync_logs'` entry into persistent `sync_outbox` (`src/types/storage.ts:15`), and attempt a 1.5s online dispatch before resetting state. |
| Destructive State Wipe Before Credential Check | `src/context/PosContext.tsx` | 11992 | Google popup, email/password, OTP, and staff PIN login flows wiped existing tenant caches and signed out sessions before validating the incoming popup, password, OTP, or business status, leaving operators logged out on cancel or wrong password. | High | Fixed | Deferred `resetClientSessionState` across all four sign-in handlers until after remote credentials, suspension checks, and verification checks succeed, and preserved cached tenant data during offline owner fallback. |
| Auth Race Conditions & Unbounded Boot Hang | `src/context/PosContext.tsx` | 1195 | Concurrent login/logout triggers raced with `onAuthStateChanged` and unbounded Firestore queries (`getUserProfileFromFirestore`, `prioritizeAccountAndPurgeConflicts`) or hanging `signInWithPopup` calls, corrupting state or stalling boot indefinitely offline. | Medium | Fixed | Serialized all login/logout transitions through `runSerializedAuthOp` mutex and `isAuthTransitioning` UI lock, wrapped remote startup calls with `withTimeout`, raised the boot watchdog to 4.5s, and cleared popup timeout handles safely. |
| Active Listener Leaks on Sign Out | `src/context/PosContext.tsx` | 15195 | Firestore `onSnapshot` listeners remained alive across `firebaseSignOut(auth)` until async unmount completed, firing permission errors and stale callbacks into newly reset state. | Medium | Fixed | Tracked every active listener via `registerActiveListener` and synchronously unsubscribed and cleared `activeListenersRef`, `staffToken`, `currentUser`, and pagination/search cursors before invoking `firebaseSignOut(auth)`. |
| Stale Error Masking & Double-Submit UI | `src/components/SignInView.tsx` | 1147 | `submitStaffLogin` overwrote real lockout or suspended-business errors with a generic PIN mismatch message, and auth forms (OTP, verification, password reset, Sign Out, Switch Cashier) allowed rapid double submissions during transitions. | Medium | Fixed | Guarded auth forms, keypad inputs, `SignOutConfirmModal`, `PinLockModal`, and `Header` with `isAuthTransitioning` / in-flight flags and surfaced `lastStaffLoginError` directly in `#perr`. |
| Lost Deep Route on Boot Refresh | `src/App.tsx` | 181 | Hardcoded logout storage key lookup and transient boot state normalized `/pos/*` URLs to `/` before async Firebase session restoration settled. | Low | Fixed | Shared `STORAGE_KEYS.IS_LOGGED_OUT` from `PosContext` and tracked `intendedPrivatePathRef` to restore the original `/pos/*` path as soon as session hydration completes. |
| Client Cached Hash Round-Trips | `src/lib/pinSecurityService.ts` | 212 | Client helper sent cached bcrypt hashes unauthenticated to `/api/auth/verify-pin` instead of evaluating them locally or sending caller Bearer auth headers. | Medium | Fixed | Evaluated cached hashes locally via `bcryptjs` inside `verifyPinOnServer` and attached Firebase or staff terminal Bearer tokens to `verifyStaffPinViaServer` / `verifyManagerOverrideViaServer`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Server Signing Secrets & Env Vars | `server.ts` | Reads signing secrets (`STAFF_TERMINAL_SECRET`, `EMAIL_OTP_HMAC_KEY`, `DARAJA_CALLBACK_HMAC_KEY`) from `process.env` with ephemeral per-boot random fallbacks, never exposing secrets to the browser. |
| Server-Side Rate Limiting & Lockouts | `server.ts` | Enforces sliding-window PIN rate limits and 15-minute account lockouts on staff credential lookups before evaluating bcrypt hashes. |
| Outbox Durability Across Account Switches | `src/lib/localTerminalDb.ts` | `clearTenantTerminalCacheKeepOutbox` wipes operational tenant caches on logout while preserving `sync_outbox` mutations so closed-shift records sync reliably once connectivity returns. |
| Demo Sandbox Continuity | `src/context/PosContext.tsx` | Preserves instant `1234` sandbox login on `biz-demo` and admin-appointed demo cashiers without blocking preview sessions. |
| Dependency Security Check (`bun audit`) | `package.json` / `bun.lock` | `bun audit` reported 28 transitive advisories across `jspdf > dompurify`, `express > qs`, Firebase gRPC sub-dependencies, `@google/genai > ws`, and dev-only ESLint/PWA build tools; none introduce unauthenticated login or logout bypasses, though periodic dependency upgrades remain recommended (`Needs Follow-Up` for upstream lockfile bumps). |

---

## PoC Verification

### 1. Unauthenticated Client-Hash Oracle Rejected on `/api/auth/verify-pin`

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Caller Authentication on Cryptographic Verification Fallback |
| Impact | High |
| Affected File | `server.ts:2179` and `functions/api/[[route]].ts:261` |
| Test Scenario | `POST /api/auth/verify-pin` with `{"pin":"1234","hash":"$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"}` and no `Authorization: Bearer` header |

#### How It Was Fixed
Added explicit verification of either a valid staff terminal Bearer token (`verifyStaffTerminalToken`) or Firebase ID token (`verifyFirebaseIdToken` / `verifyEdgeCaller`) before entering Step 3 client-hash bcrypt comparison.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Anonymous `POST /api/auth/verify-pin` arrives with `pin` and client-supplied `hash`, omitting `cashierId` and `Authorization` header | Request bypasses Step 1/2 staff lookup (`server.ts:2071–2171`) and enters Step 3 (`server.ts:2174`) |
| 2 | `verifyStaffTerminalToken(req.headers.authorization)` returns `null` and `extractBearerToken(req)` is empty (`server.ts:2179–2181`) | Both `staffCaller` and `firebaseCaller` evaluate to `null` |
| 3 | Guard at `server.ts:2182` rejects the request before calling `bcrypt.compare` | Returns HTTP `401` (`Authentication required to verify client-supplied PIN hash.`) — **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated callers can no longer abuse `/api/auth/verify-pin` as a remote bcrypt oracle to test arbitrary PIN hashes.

---

### 2. Offline Owner Password Guessing Stopped by Persistent Attempt Lockout

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unthrottled Local Credential Verification |
| Impact | High |
| Affected File | `src/context/PosContext.tsx:1094` |
| Test Scenario | Six consecutive failed calls to `verifyOfflineOwnerPassword('owner@shop.co.ke', 'wrong-pass-01' ... 'wrong-pass-06')` while `navigator.onLine === false` |

#### How It Was Fixed
Implemented per-email attempt counters and lockout timestamps persisted under `sokopos_offline_owner_attempts_v1`, locking offline owner unlocks for 15 minutes after 5 wrong guesses and wiping the offline verifier during `'admin_action'` forced sign-outs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Attempts 1–4 fail PBKDF2 constant-time comparison (`diff !== 0` at `PosContext.tsx:1143`) | Increments `attemptsMap[normalized].count` (`PosContext.tsx:1148–1152`) |
| 2 | Attempt 5 fails comparison (`nextCount === 5`) | Sets `lockedUntil = now + 900_000` (`PosContext.tsx:1149`) and returns pause error (`PosContext.tsx:1158`) |
| 3 | Attempt 6 (or any guess during the next 15 minutes) enters `verifyOfflineOwnerPassword` (`PosContext.tsx:1118`) | Returns locked error immediately without running PBKDF2 derivation (`PosContext.tsx:1120`) — **Handled Safely** |

#### Conclusion
**Fix Verified** - Offline owner credential checks strictly enforce a 5-attempt threshold with a 15-minute cooldown instead of allowing unbounded brute-force guessing.

---

### 3. Open-Shift Totals Preserved Across Immediate Offline Logout

#### Summary
| Field | Value |
|---|---|
| Issue Type | Race Condition / Shift & Ledger Data Loss on Sign Out |
| Impact | High |
| Affected File | `src/context/PosContext.tsx:10228` and `src/types/storage.ts:15` |
| Test Scenario | Cashier with active open shift and completed M-Pesa/cash sales clicks `"Sign out now"` in `SignOutConfirmModal` while offline (`isOnline === false`), closing the browser tab right after teardown completes |

#### How It Was Fixed
Before `logout` (`PosContext.tsx:13408`) invokes `resetClientSessionState` and clears tenant IndexedDB stores (`clearTenantTerminalCacheKeepOutbox`), `preserveShiftBeforeTeardown` aggregates shift sales/cash totals, attempts a bounded OPFS backup, and writes a `'sync_logs'` outbox mutation that survives tenant store clearing.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `SignOutConfirmModal` calls `logout()` (`SignOutConfirmModal.tsx:31`), acquired inside `runSerializedAuthOp` | Active open shift and shift transactions are captured synchronously (`PosContext.tsx:13426–13456`) |
| 2 | `preserveShiftBeforeTeardown` creates closed-shift record + OPFS snapshot (`withTimeout(..., 1200)`) and calls `enqueueOutboxMutations([syncOutboxEntry])` (`PosContext.tsx:10275–10285`) | `'sync_logs'` entry is committed to `sync_outbox` before any IndexedDB wipe |
| 3 | `resetClientSessionState` unsubscribes Firestore listeners (`PosContext.tsx:15195`), signs out Firebase, and runs `clearTenantTerminalCacheKeepOutbox` | Operational stores clear cleanly while `'sync_logs'` remains in `sync_outbox` for automatic cloud flush on reconnect — **Handled Safely** |

#### Conclusion
**Fix Verified** - Open-shift financial totals and closing audit records remain durably persisted across immediate offline sign-outs without being erased by session teardown.
