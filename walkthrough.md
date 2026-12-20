# Security Summary

**Reviewed Files**: 11 (`firestore.rules`, `server.ts`, `functions/api/[[route]].ts`, `src/server/r2Storage.ts`, `src/utils/urlSafety.ts`, `src/components/ReceiptModal.tsx`, `src/components/TaxManagementPanel.tsx`, `src/components/SubscriptionActivationModal.tsx`, `src/components/common/PendingSubscriptionBanner.tsx`, `src/lib/pinSecurityService.ts`, `package.json` / `bun.lock`)
**Issues Resolved**: 5 (plus 4 follow-up hardening items noted below)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Staff Role Self-Escalation | `firestore.rules` | 1059, 1071 | Any PIN-authenticated staff member (including a `cashier`) passed `isStaffPinForTenant(...)` on `cashiers/{cashierId}` create/update rules, while `canAssignCashierRole` only blocked assigning `business_owner`. | High | Fixed | Removed `isStaffPinForTenant(...)` from `cashiers` create and update rules so only verified owner/email sessions (`isEmailVerified()`) or PIN managers (`isStaffPinManager(...)`) and Super Admin can manage staff records; self-profile avatars continue to run through `/api/staff/self-profile`. Rules linted with zero errors and deployed. |
| Unauthenticated Manager Override PIN Check | `server.ts` | 2487 | `POST /api/auth/verify-pin` with `managerOverride: true` did not verify caller authentication and iterated all businesses when `businessId` was omitted. | High | Fixed | Required a valid staff terminal token or verified Firebase ID token, enforced `businessId` presence, blocked cross-tenant requests with HTTP `403`, and scoped candidate lookups strictly to the caller's tenant. |
| Hardcoded Default Manager Credential at Edge | `functions/api/[[route]].ts` | 172 | The Cloudflare Worker edge adapter embedded a hardcoded `bcrypt('1234')` fallback credential for `biz-upfront` (`user-cashier-7000` and manager `user-upfront-01`) with no rate limiter. | High | Fixed | Removed the hardcoded staff and manager credentials from the edge adapter; staff and manager PIN checks now return `501 EXPRESS_RUNTIME_REQUIRED` so they execute strictly against the rate-limited Express server vault. |
| SVG Upload Sanitizer Bypasses | `src/server/r2Storage.ts` | 270 | `validateSafeSvgText` checked a small blocklist that could miss DTD/entity declarations, SVG animation tags (`<animate>`, `<set>`), external `<use>`/`href` references, numeric HTML entities, or unsafe CSS `@import`/`url(...)` rules. | Medium | Fixed | Expanded the sanitizer to reject `<!DOCTYPE`, `<!ENTITY`, `<animate*`, `<set`, `<use`, `<feImage`, `<applet`, non-fragment `href`/`xlink:href`, SVG data URIs, numeric HTML entities, `@import`, `expression(`, and external CSS `url(...)`. |
| AI Vision File Type & Size Validation | `server.ts` | 6520, 6670 | `/api/ai/parse-invoice` and `/api/ai/parse-package` forwarded client-supplied `mimeType` values directly to Gemini without an allowlist or a per-request decoded payload cap. | Medium | Fixed | Added strict MIME allowlists (images + PDF for invoices; images only for product packaging) and enforced a 15 MB decoded base64 size cap before calling Gemini. |
| Dynamic External Link Validation | `src/utils/urlSafety.ts`, `ReceiptModal.tsx`, `TaxManagementPanel.tsx`, `SubscriptionActivationModal.tsx`, `PendingSubscriptionBanner.tsx` | — | Dynamic external `href` values (`etimsUrl`, `offlineUrl`, `etims_url`, `authorizationUrl`) were rendered without verifying their URL scheme. | Low | Fixed | Added `safeExternalHttpUrl` to allow only `http:` and `https:` URLs and applied `rel="noopener noreferrer"` on checkout and verification links. |

### Follow-Up Items Requiring Owner / Operational Action
| Area | Location | Why It Matters | Status | Recommended Next Step |
|---|---|---|---|---|
| Seeded Default PIN on Platform Store | `server.ts` | `buildDefaultStaffCredentialsSeed()` still seeds `#7000` (`cashier`) and `#1000` (`manager`) on `biz-upfront` with PIN `1234` in memory if not overridden in Firestore. | Needs Follow-Up | Rotate PINs for `#1000` and `#7000` in your live store (or disable default seed IDs in production) and confirm staff credentials are stored in Firestore. |
| Content-Security-Policy Script Directives | `server.ts` (line 225) | `script-src` currently permits `'unsafe-inline'` and `'unsafe-eval'`, reducing browser-side script containment if a rendering bug ever occurs. | Needs Follow-Up | Plan a nonce- or hash-based CSP tightening pass when ready to test strictly against Vite production builds and Firebase Auth. |
| C2B Validation Error Behavior | `server.ts` (line 12913) | `/api/c2b/validation` returns `ResultCode: '0'` (Accepted) if an unexpected error throws; `/api/c2b/confirmation` still rejects unsigned callbacks with HTTP `403`. | Needs Follow-Up | Monitor C2B error logs and switch `/api/c2b/validation` to fail closed if Safaricom retry behavior matches your operational needs. |
| Transitive Package Advisories (`bun audit`) | `package.json` / `bun.lock` | `bun audit` reported 6 advisories: 1 high and 1 low in `@grpc/grpc-js` (under `firebase`), plus 4 moderate in `glob`/`minimatch` (under build/lint tools `vite-plugin-pwa`, `eslint`, and `@firebase/eslint-plugin-security-rules`). | Needs Follow-Up | Schedule a lockfile upgrade (`firebase` and dev tooling) with regression testing before broad enterprise rollout. |
| External Production Secrets & MFA | Cloud Run / Secrets / Vendor Dashboards | Code protections rely on live secrets and account controls configured outside source control. | Needs Follow-Up | Verify `DARAJA_CALLBACK_SECRET`, `INTASEND_WEBHOOK_CHALLENGE`, `DARAJA_CREDENTIALS_MASTER_KEY`, and `DIGITAX_CREDENTIALS_MASTER_KEY` are set in production Secrets, and enable MFA on your owner email, GCP, Cloudflare, and Daraja accounts. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Tenant & Secrets Isolation | `firestore.rules` | Server-only vaults (`system_secrets`, `email_otp_challenges`, `password_reset_tokens`, `daraja_pos_intents`, `subscription_*`, `tenant_daraja_configs`, `tenant_intasend_configs`) deny all client reads and writes (`if false`). `staff_credentials` denies all client writes. |
| Payment Callback Verification | `server.ts` | Daraja STK callbacks check `DARAJA_CALLBACK_SECRET` / HMAC signature or re-query Safaricom STK status directly before marking paid; IntaSend webhooks re-verify transaction state live with IntaSend and validate amount/currency. |
| Credential Hashing & Lockouts | `server.ts` / `src/context/PosContext.tsx` | Staff PINs use bcrypt with 5-attempt / 15-minute rate limits; offline owner unlocks enforce a 5-attempt / 15-minute lockout; email OTPs use constant-time HMAC comparisons. |
| Private Cloud Storage Boundaries | `server.ts` / `src/server/r2Storage.ts` | R2 upload/delete routes verify caller authentication, tenant ownership, role permissions (e.g., Business Owner only for M-Pesa stickers), file magic bytes, and strict tenant key prefixes. |
| Browser Security Headers | `server.ts` | Sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, and HTTPS `Strict-Transport-Security`. |
| PII Masking & DPA 2019 | `src/components/CustomerManagementView.tsx` | Customer contact fields remain masked by default for unauthorized roles, reveal actions are audit-logged, and anonymized customer records block direct outreach and edits. |

---

## PoC Verification

### 1. Cashier Self-Promotion to Manager Blocked in Firestore Rules

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Check on Staff Collection Write Rules |
| Impact | High |
| Affected File | `firestore.rules:1059, 1071` |
| Test Scenario | A PIN-authenticated `cashier` session attempts to send a Firestore `update` on `/cashiers/{ownId}` changing `role` from `'cashier'` to `'manager'`. |

#### How It Was Fixed
Removed `isStaffPinForTenant(...)` from both `allow create` and `allow update` on `/cashiers/{cashierId}`, permitting only `isSuperAdmin()`, `isEmailVerified()` tenant users, or `isStaffPinManager(...)` sessions.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cashier PIN token (`role: 'cashier'`, `staff_pin: true`) attempts `update` on `/cashiers/{ownId}` | Rules evaluate `match /cashiers/{cashierId}` `allow update` (`firestore.rules:1064`) |
| 2 | `isSuperAdmin()` is false; `isEmailVerified()` is false (`!isStaffPinSession()`); `isStaffPinManager(businessId)` is false (`role` not in `['manager', 'supervisor']`) | All permitted identity predicates evaluate to `false` |
| 3 | Firestore denies the write before checking field-level rules | **Handled Safely** (`PERMISSION_DENIED`) |

#### Conclusion
**Fix Verified** - Non-manager PIN sessions can no longer create staff accounts or promote themselves to manager directly in Firestore.

---

### 2. Unauthenticated Cross-Tenant Manager Override Probe Rejected

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication and Tenant Scope on PIN Verification |
| Impact | High |
| Affected File | `server.ts:2487` |
| Test Scenario | Anonymous `POST /api/auth/verify-pin` with `{"pin":"1234","managerOverride":true}` and no `Authorization` header (or with a token from `biz-A` targeting `businessId: "biz-B"`). |

#### How It Was Fixed
Added caller authentication (`verifyStaffTerminalToken` or `verifyFirebaseIdToken`), mandatory `businessId` resolution, and tenant membership enforcement before querying manager credential candidates.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Anonymous request enters `if (managerOverride)` (`server.ts:2487`) | `staffCaller` and `firebaseCaller` both resolve to `null` |
| 2 | Guard returns HTTP `401` (`Authentication required for manager override verification.`) | No bcrypt comparisons run |
| 3 | Foreign-tenant token sends `businessId: "biz-B"` | `staffCaller.businessId !== requestedBizId` or `verifyTenantCallerAccess` returns HTTP `403` — **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated and cross-tenant callers can no longer probe store manager override PINs.

---

### 3. Hardcoded Default Manager Credential Removed from Edge Worker

#### Summary
| Field | Value |
|---|---|
| Issue Type | Embedded Default Credential |
| Impact | High |
| Affected File | `functions/api/[[route]].ts:172` |
| Test Scenario | `POST /api/auth/verify-pin` on the Cloudflare Worker with `{"cashierId":"user-upfront-01","pin":"1234"}` or `{"managerOverride":true,"pin":"1234"}`. |

#### How It Was Fixed
Removed the embedded `defaultHash` and `defaultCreds` dictionary from the edge Worker so staff and manager lookups return `501 EXPRESS_RUNTIME_REQUIRED` and delegate strictly to the rate-limited Express server vault.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `/api/auth/verify-pin` on the Worker (`functions/api/[[route]].ts:164`) | `managerOverride \|\| cashierId \|\| usernameOrCode` evaluates `true` |
| 2 | Handler returns HTTP `501` (`EXPRESS_RUNTIME_REQUIRED`) immediately | Zero credential comparison against embedded hashes — **Handled Safely** |

#### Conclusion
**Fix Verified** - The Cloudflare edge worker no longer accepts hardcoded default `1234` credentials for `biz-upfront` staff or managers.

---

### 4. Malicious SVG Upload Blocked Before R2 Storage

#### Summary
| Field | Value |
|---|---|
| Issue Type | Incomplete Active-Content Filtering in SVG Uploads |
| Impact | Medium |
| Affected File | `src/server/r2Storage.ts:270` |
| Test Scenario | Uploading an SVG containing `<animate attributeName="href" values="javascript:alert(1)" />`, `<!ENTITY>`, or `<use href="https://evil.example/x.svg#a" />`. |

#### How It Was Fixed
Expanded `validateSafeSvgText` regex checks to reject DTD/entity declarations, animation/use/foreignObject elements, non-fragment `href`/`xlink:href`, SVG data URIs, numeric HTML entities, and active CSS directives.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | SVG buffer reaches `validateImageUploadPayload` → `validateSafeSvgText` (`src/server/r2Storage.ts:270`) | Scans buffer text against expanded `dangerousPatterns` |
| 2 | Matches `/<\s*(...animate...|use...)\b/i` and `/\b(?:xlink:)?href\s*=\s*["']\s*(?!#)/i` | Returns `false`, throwing sanitization error |
| 3 | Route returns HTTP `400` without uploading to R2 | **Handled Safely** |

#### Conclusion
**Fix Verified** - SVG uploads containing DTDs, animation vectors, entities, or external references are rejected before reaching R2 storage.
