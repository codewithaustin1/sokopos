# Multi-Tenant Row-Level Security (RLS) & API Hardening Specification

## Application Context
- **Target Database**: `ai-studio-sokopospointofsa-5314257a-dae6-432a-bde0-81ab935cc7ad`
- **Application**: SokoPoS Multi-Tenant Retail Point-of-Sale System
- **Super Administrator**: `upfrontretaile@gmail.com`

---

## Core Security Invariant
All tenant data access across core collections (`products`, `categories`, `locations`, `cashiers`, `transactions`, `customers`, `suppliers`, `stock_transfers`, `sync_logs`, `purged_sales_backups`, `analytics_daily_rollups`, `analytics_targets`, `analytics_saved_views`) must enforce verified tenant membership or ownership on **both** single-document reads (`get`), queries (`list`), creates, updates, and deletes:

```javascript
hasTenantAccess(resource.data.businessId) // isEmailVerified() && (isSuperAdmin() || tokenBusinessId() == bizId || isOwnerOf(bizId) || isMemberOf(bizId))
```

Non-super-admin users cannot list, read, create, update, or delete records belonging to any other business tenant or records lacking a `businessId`.

---

## Hardened Controls (Database + Server + Edge API)
1. **Default Deny**: `match /{document=**} { allow read, write: if false; }` at root.
2. **Strict Tenant `allow list` Scoping**: Every tenant collection checks `hasTenantAccess(resource.data.businessId)` on `list` as well as `get`, preventing cross-tenant enumeration.
3. **Document ID Validation (`isValidId`)**: All collection paths validate document IDs against `^[a-zA-Z0-9_.\-]+$` and `size() <= 128` (with strict date/ID patterns on payment and telemetry records).
4. **Privilege Escalation Prevention**:
   - `isSuperAdmin()` in `firestore.rules` explicitly blocks `staff_pin` tokens, drops `request.auth.token.role == 'super_admin'` claim trust, and verifies strictly against verified owner email (`upfrontretaile@gmail.com`) or pinned Super Admin UID (`ulGLrKgcsrWyqcGRJ6DzvHoEYY12`).
   - `/users/{userId}` blocks self-assignment of `super_admin` roles and prevents binding to unowned `businessId` tenants.
   - `/cashiers/{cashierId}`, `/api/auth/save-staff-credential`, `/api/auth/sync-credentials`, `/api/auth/verify-pin`, and custom/terminal token minting enforce the operational staff role allowlist (`manager`, `supervisor`, `cashier`, `accountant`, `inventory_clerk`), rejecting disallowed roles (`super_admin`, `business_owner`) with `403` on saves/syncs and downgrading legacy roles to `cashier` on read/mint.
   - `/businesses/{businessId}` blocks client modification of `plan`, `status`, `subscription`, `referredByCode`, `referredAt`, and `paystackSubaccount*` fields.
   - `/staff_credentials/{credId}` disallows all client writes (`allow write: if false;`); writes are performed exclusively by authenticated `/api/auth/*` server handlers via ADC.
   - `/affiliates`, `/affiliate_commissions`, and `/affiliate_payouts` disallow direct non-admin client writes; mutations execute exclusively via authenticated backend endpoints.
   - `/payment_records/{recordId}` is read-only for Super Admin audit and written exclusively server-side.
5. **Bcrypt-Only Authentication & Vaulting**:
   - Plaintext PIN comparison fallbacks removed from Express (`/server.ts`), Cloudflare Edge (`/functions/api/[[route]].ts`), and client fallback code.
   - `/api/auth/save-staff-credential`, `/api/auth/sync-credentials`, `/api/auth/check-staff-identity`, `/api/auth/verify-totp`, `/api/auth/hash-pin`, and `/api/auth/bulk-hash-pins` require verified Firebase ID Bearer tokens (and tenant manager/owner RBAC for credential mutations).
6. **Payment & Affiliate API Security**:
   - `/api/payments/initiate` (`subscription`) and `/api/payments/verify/:reference` (`SOKO-SUB-*` / subscriptions) require verified Firebase ID tokens and tenant authorization.
   - `/api/payments/daraja/callback` rejects unknown `CheckoutRequestID` intents and verifies `DARAJA_CALLBACK_SECRET`, signed HMAC URL tokens, or independent Safaricom STK Query confirmation before crediting subscriptions.
   - `/api/affiliates/enroll`, `/api/affiliates/me`, `/api/affiliates/attribute`, and `/api/affiliates/payout-request` derive `uid`/`email` strictly from verified Firebase ID tokens; `/api/affiliates/pending-claim` verifies the caller's Firebase ID token and binds pending attribution strictly to `uid`; admin affiliate routes enforce `requireSuperAdminCaller`.
   - `/users/{userId}` and `/businesses/{businessId}` allow setting `referredByAffiliateId`, `referredByCode`, and `referredAt` once on initial onboarding when previously unset, and forbid overwriting or removing attribution thereafter except by Super Admin.
   - `/affiliate_codes/{lookupKey}` stores zero PII, permits single-document `get`, and strictly denies `list`.
   - `/pending_referral_claims/{claimUid}` restricts read/write strictly to `request.auth.uid == claimUid` or Super Admin.
   - `/affiliate_referrals/{referralId}` scopes `get` and `list` to `affiliateUid == request.auth.uid`, `referredUid == request.auth.uid`, or Super Admin, prevents self-referral (`affiliateUid != request.auth.uid`), and masks email PII.
7. **Per-Tenant & Multi-Branch DigiTax Credential Isolation**:
   - `/tenant_digitax_credentials/{credId}` stores AES-256-GCM encrypted `digitax_api_key` values scoped per tenant (`businessId`) and optional branch (`locationId`). Reads (`get`/`list`) and writes (`create`/`update`/`delete`) are strictly restricted to Super Admin and verified Business Owners (`isOwnerOrBusinessOwnerRole`); cashiers, managers, anonymous users, and `staff_pin` sessions have zero access.
   - `/businesses/{businessId}` and `/locations/{locationId}` explicitly reject raw `digitaxApiKey` / `digitax_api_key` properties and expose only non-secret masked status fields (`digitaxHasApiKey`, `digitaxKeyMasked`, `digitaxEnvironment`, `digitaxBranchId`) while restricting branch DigiTax metadata changes to owners or Super Admin.
   - `/api/digitax/tenant-credentials*` endpoints verify Firebase Auth + verified email + Owner/Super-Admin authorization server-side, never return plaintext API keys in responses, and redact keys in logs and audit trails.
8. **HTTP Security Headers & Edge CORS**:
   - Express sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies`, HSTS (over HTTPS), and `Content-Security-Policy` with scoped `frame-ancestors` (zero `x-powered-by` leakage).
   - Cloudflare Pages Edge adapter replaces wildcard `Access-Control-Allow-Origin: *` with explicit origin allowlist matching and Firebase token verification.
9. **Per-Tenant & Multi-Branch Safaricom Daraja Credential Isolation**:
   - Merchant Daraja `Consumer Key`, `Consumer Secret`, and `Passkey` are encrypted server-side using AES-256-GCM (`DARAJA_CREDENTIALS_MASTER_KEY`) and persisted strictly inside private Cloudflare R2 objects (`{businessId}/secrets/daraja.json` and optional `{businessId}/secrets/daraja-{locationId}.json`), never inside browser-readable Firestore collections.
   - `/businesses/{businessId}` and `/locations/{locationId}` expose only non-secret `darajaConfig` status metadata (`status`, `environment`, `transactionType`, `shortCode`, `partyB`, `consumerKeyMasked`, `hasCredentials`, `overrideEnabled`, `verifiedAt`), reject any plaintext secret keys (`consumerKey`, `consumerSecret`, `passkey`), and restrict `darajaConfig` writes strictly to the verified Business Owner or Super Admin (`isOwnerOrBusinessOwnerRole`).
   - `/api/merchants/daraja/*` endpoints require verified Firebase ID tokens + Owner/Super-Admin authorization, validate Sandbox/Production OAuth health before saving, and validate signed Daraja STK callbacks bound to the initiating intent's `(businessId, locationId)`.
10. **Deeper Retail Operations (`purchase_orders`, `goods_received_notes`, `stocktake_audits`, `shift_summary_dispatches`)**:
   - All four operational collections enforce strict `businessId` tenant scoping on `get` and `list`.
   - `/goods_received_notes/{grnId}` and `/shift_summary_dispatches/{dispatchId}` are server-authoritative audit records (disallowing client updates/deletes; GRNs and shift summary dispatches are written via server Admin endpoints after RBAC verification).
   - `/stocktake_audits/{auditId}` permits tenant staff to record blind counts and submit `pending_review` audits (including `'full_branch'` scope), while transitions to `approved` are locked to verified Store Owners, Super Admin, or Manager tokens via `/api/ops/approve-stocktake` to preserve blind-count segregation of duties.
11. **Strict Field Allowlists, Business RBAC Tightening & Auth-Gated Health Probes**:
   - `/test/{docId}` requires Firebase authentication (`isSignedIn() && isValidId(docId)`), blocking unauthenticated connectivity probing.
   - `/businesses/{businessId}` restricts client updates strictly to `isTenantManagerOrOwner(businessId)`, the verified store `ownerEmail`, or `isSuperAdmin()` (replacing broad tenant-wide `hasTenantAccess` write permissions).
   - `customers`, `suppliers`, `categories`, `stock_transfers`, `sync_logs`, `purged_sales_backups`, `purchase_orders`, `goods_received_notes`, `stocktake_audits`, and `shift_summary_dispatches` enforce `hasAll` + `hasOnly` schema allowlists and ID/type bounds on client `create`/`update` mutations.
12. **Normalized Indexing & Write-Amplification Exemptions (`firestore.indexes.json`)**:
   - Product search indexes use scalar lowercase equality/prefix fields (`nameLower`, `skuLower`, `barcodeNormalized`) and explicit boolean `isDeleted` instead of legacy `searchTokens` / `searchPrefixes` array indexes.
   - Large nested maps and line-item arrays (`transactions.items`, `products.description`, `products.stockByLocation`, `purchase_orders.items`, `goods_received_notes.items`, `stocktake_audits.items`, `businesses.*Settings`, `purged_sales_backups.transactions`) are exempted via `fieldOverrides` (`indexes: []`) to prevent index fan-out and stay under per-document index entry limits.
13. **Immutable Append-Only Tenant Audit Trail (`tenant_audit_logs`)**:
   - Tracks tenant activity (`admin_activity`, `supervisor_override`, `inventory_adjustment`, `shift_event`) across owner devices and staff PIN terminals (via the authenticated `/api/staff/sync-outbox` relay with `REQUEST_TIME` server transform).
   - Strict dual-timestamp integrity: client-supplied `occurredAt` preserves offline chronological ordering while `recordedAt == request.time` is enforced on every write.
   - Read access (`get` and `list`) is strictly restricted to the verified Shop Owner (`isOwnerOf(businessId)`) and Platform Super Admin (`isSuperAdmin()`); staff PIN sessions, cashiers, supervisors, and managers have zero read access.
   - Strictly immutable: `allow update, delete: if false;` permanently prevents modification or erasure of historical audit records.
   - Sensitive credentials (PINs, API keys, OAuth tokens, passkeys, secrets) are recursively stripped before persistence, and `beforeValue`/`afterValue`/`details` snapshots are exempted from Firestore indexing to avoid write amplification.
14. **Immutable Append-Only Per-SKU Stock Movements Ledger (`stock_movements`)**:
   - Tracks every unit-level stock change (`sale`, `refund_restock`, `void_restock`, `manual_adjustment`, `write_off`, `transfer_out`, `transfer_in`, `grn_receipt`, `stocktake_adjustment`) with `previousQty`, signed `deltaQty`, and `newQty` snapshots per branch and SKU.
   - Dual-timestamp integrity (`occurredAt` ISO preserved offline + server-enforced `recordedAt == request.time`).
   - Read access (`get` and `list`) is restricted strictly to tenant-scoped **Managers**, **Inventory Clerks**, **Shop Owners**, and **Platform Super Admin** (verified via user record or staff PIN token role). Cashiers cannot query the ledger directly.
   - Append-only immutability: `allow update, delete: if false;` prevents tampering with historical stock balances.
   - Staff PIN terminal writes route through `/api/staff/sync-outbox` with create-only `exists: false` semantics and `REQUEST_TIME` transform.

