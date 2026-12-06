# Phase 1: Live Register M-Pesa Checkout (Daraja) & Store Payment Settings

Replace register Paystack subaccount dependencies with direct merchant-owned Safaricom Daraja STK Push checkout, adding a store-wide and branch-override payment configuration console backed by encrypted private Cloudflare R2 secret storage, live OAuth connection testing, Manual QR fallback, and External PDQ Card entry.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All four architectural choices below reflect your confirmed preferences and govern how merchant Daraja credentials, branch overrides, and register tender channels behave in Phase 1.

- **Credential Scope**: Merchants configure one store-wide Daraja Till or Paybill connection by default, with optional per-branch (`Location`) Daraja credential overrides when multi-branch outlets settle into separate tills or paybills.
- **Encrypted Secret Storage**: Merchant Daraja `Consumer Secret` and `Passkey` (plus `Consumer Key`) are encrypted at rest with AES-256-GCM and stored strictly server-side in private Cloudflare R2 JSON objects—never inside browser-readable Firestore documents.
- **Unconfigured M-Pesa & Card Checkout**: Registers without verified Daraja credentials automatically fall back to Dynamic Till/Paybill QR Scan and manual M-Pesa confirmation code entry (or Cash), while Card checkout operates in External PDQ Terminal mode (card network, last 4 digits, approval/reference code) without Paystack popups.
- **Sandbox & Production Testing**: Store Payment Settings includes a clear Sandbox vs. Production environment toggle and an inline live Daraja OAuth connection test so merchants can validate credentials before activating Live Register STK Push.

---

## 1. Overview & Core Concept

- **What It Does**: Enables every retail store on SokoPoS to accept direct register M-Pesa Express (STK Push) payments straight into their own Safaricom Buy Goods Till or Paybill via the merchant's own Daraja portal credentials—without Paystack subaccount fees or intermediary settlement holds—while updating Card register checkout to cleanly record physical bank PDQ card terminal slips.
- **Target Audience / Persona**:
  - **Store Owners & Business Admins** linking their Safaricom Daraja credentials once for the store (or overriding specific branches), validating Sandbox/Production OAuth health, and inspecting Till/Paybill verification status.
  - **Cashiers & Register Supervisors** triggering live STK Push prompts directly to a customer's phone with instant Safaricom receipt capture, falling back to Dynamic QR or External PDQ Card seamlessly when needed.
  - **Platform Support (Super Admin)** inspecting merchant verification status across stores without ever viewing plaintext merchant secrets.
- **Key Value**: Eliminates Paystack subaccount gating (`ACCT_...`) at the POS register, gives merchants 100% direct settlement into their existing Safaricom Till or Paybill, isolates multi-branch Till credentials cleanly, and keeps sensitive Daraja API secrets encrypted off Firestore.

---

## 2. User Experience & Existing UI Integration

This upgrade preserves SokoPoS's high-contrast SaaS workspace aesthetic, tabular monospace figures, semantic status indicators, and crisp border hierarchy while replacing the legacy Paystack settlement panel and updating register checkout states:

- **Store Settings → M-Pesa Live Checkout (Daraja API) Panel** *(replaces Paystack Settlement tab)*:
  - **Store-Wide Default & Branch Override Switcher**: Clean workspace selector at the top lets the owner configure the **Store Default** or select a specific branch (`Westlands`, `CBD`, etc.) to enable an independent **Branch Till/Paybill Override** (with a one-click toggle to inherit Store Default).
  - **Environment Toggle (`Sandbox` vs. `Production`)**: Explicit segmented control paired with contextual guidance (Safaricom Sandbox test credentials vs. live `api.safaricom.co.ke` settlement) and semantic status indicator (`Verified`, `Needs Test`, `Unconfigured`).
  - **Transaction Type Selector (`Buy Goods Till` vs. `Paybill`)**:
    - *Buy Goods*: Captures **Head Office / Store Shortcode** (`BusinessShortCode`) and **Till Number** (`PartyB`) side by side, matching Safaricom's exact `CustomerBuyGoodsOnline` contract.
    - *Paybill*: Captures **Paybill Shortcode** (used for both `BusinessShortCode` and `PartyB`) plus optional default account reference prefix.
  - **Masked Credentials & Live Connection Test**:
    - Inputs for `Consumer Key`, `Consumer Secret`, and `Lipa na M-Pesa Passkey` display masked hints (`••••••••a1b2`) once saved so merchants can rotate individual keys or leave existing secrets untouched when updating metadata.
    - **Test Connection** runs a real server-side OAuth token exchange (`GET /oauth/v1/generate`) against the chosen Safaricom environment before saving, reporting exact credential errors or token expiry health (`Token valid · 3599s`).
    - Explicit **Disconnect / Clear Credentials** action with inline confirmation removes the encrypted secret object and reverts the branch/store cleanly.
- **POS Register Checkout Modal**:
  - **M-Pesa Tab (`STK Express Push` vs. `Dynamic QR Scan`)**:
    - When the active branch (via branch override or store default) has verified Daraja credentials, cashiers see the live target (`Daraja Live · Till 882910` or `Sandbox · Paybill 522522`), enter the customer phone, dispatch the STK Push, and auto-complete upon callback or 3-second STK Query verification—auto-filling the real Safaricom M-Pesa Receipt Number (e.g., `UA...`).
    - Also adds an optional manual M-Pesa confirmation code input on **Dynamic QR Scan** so cashiers accepting Till QR payments can record the customer's SMS receipt code accurately instead of relying solely on an auto-generated placeholder.
    - When a store has **not** connected Daraja yet, STK Push displays a clear status banner pointing owners to *Store Settings → M-Pesa Live Checkout* while leaving **Dynamic QR Scan** (pre-filled with branch Till/Paybill) and **Cash** completely unblocked.
  - **Card Tab (External PDQ Terminal Mode)**:
    - Replaces the Paystack popup card flow on POS sales with a clean **External Bank PDQ Terminal** entry panel: Card Network (`Visa`, `Mastercard`, `Amex`, `Other`), Card Last 4 Digits, and PDQ Approval / Retrieval Reference Number (`RRN / Auth Code`), enforcing exact electronic tender amounts with zero cents rounding.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Per-Merchant AES-256-GCM Vault in Private R2 vs. Platform-Wide Shared Daraja Credentials**
  - *Chosen Approach*: Store each merchant's (and optional branch's) Daraja `Consumer Key`, `Consumer Secret`, and `Passkey` encrypted with AES-256-GCM inside private Cloudflare R2 JSON objects, using a server-only master encryption key.
  - *Why*: Retail stores settle M-Pesa into their own Safaricom Till or Paybill numbers, each requiring its own Daraja app credentials and Lipa na M-Pesa Online Passkey. Private R2 keeps encrypted secrets completely outside browser-readable Firestore collections while avoiding platform-level funds commingling.
  - *Alternatives Considered*: Holding credentials in Firestore subcollections—rejected to keep API secrets strictly invisible to client SDK queries and Firestore rule exposure. Platform subscription billing continues using the platform's own Daraja environment credentials independently.

- **Decision 2: Branch Override Inheritance (`Branch → Store Default → Unconfigured`)**
  - *Chosen Approach*: Payment initiation and verification resolve Daraja credentials for `(businessId, locationId)` by checking for an enabled branch override first, then falling back to the store-wide default configuration.
  - *Why*: Single-branch shops set up M-Pesa once, whereas multi-branch businesses with separate Tills per outlet can override only the branches that need distinct shortcodes without re-entering credentials everywhere.
  - *Alternatives Considered*: Mandatory per-branch setup for all stores—rejected as needless friction for 90% of single-branch or centralized-paybill merchants.

- **Decision 3: Multi-Tenant OAuth Token Cache Keyed by Credential Fingerprint**
  - *Chosen Approach*: Refactor `DarajaAdapter` to accept an explicit merchant credential context and maintain an in-memory `Map` of OAuth access tokens keyed by `(environment, shortCode, consumerKeyHash)` rather than a single global token slot.
  - *Why*: Safaricom OAuth tokens are tied to a specific Consumer Key and environment; a single shared token would leak or fail across concurrent checkouts from different tenants or Sandbox vs. Production tests.
  - *Alternatives Considered*: Fetching a fresh OAuth token on every STK push and STK query—rejected due to extra 300–600ms latency per poll and Safaricom rate throttling.

- **Decision 4: External PDQ Card Mode in Phase 1 (Removing Register Paystack Dependencies)**
  - *Chosen Approach*: Remove Paystack popup and `ACCT_` subaccount checks from register checkout immediately, converting Card payments to structured PDQ terminal reconciliation while preserving platform subscription billing flows cleanly.
  - *Why*: Meets the goal of exiting Paystack for store sales immediately without blocking physical card terminal acceptance at the counter.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Data Flow Diagram**:

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         CLIENT TERMINAL (SPA)                             │
├─────────────────────────────────────┬─────────────────────────────────────┤
│ Store Payment Settings UI           │ POS Register Checkout Modal         │
│ • Scope: Store Default / Branch     │ • M-Pesa STK (if Daraja verified)   │
│ • Env: Sandbox / Production Toggle  │ • M-Pesa QR + Manual Code Fallback  │
│ • Live OAuth Connection Test        │ • External PDQ Card Entry           │
└──────────────────┬──────────────────┴──────────────────┬──────────────────┘
                   │ Bearer Firebase ID Token            │
                   ▼                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                   EXPRESS BACKEND ADAPTER (/api/*)                        │
│ • Owner/SuperAdmin RBAC Gate on Settings Endpoints                        │
│ • Credential Resolver: Branch Override ──▶ Store Default                  │
│ • AES-256-GCM Cipher Vault (DARAJA_CREDENTIALS_MASTER_KEY)                │
│ • Multi-Tenant DarajaAdapter (OAuth Token Cache Map + Signed Callback)    │
└──────────┬─────────────────────────────┬───────────────────────┬──────────┘
           │                             │                       │
           ▼                             ▼                       ▼
┌──────────────────────┐ ┌───────────────────────────┐ ┌────────────────────┐
│ PRIVATE CLOUDFLARE R2│ │ SAFARICOM DARAJA API      │ │ FIRESTORE          │
│ • {bizId}/secrets/   │ │ • sandbox.safaricom.co.ke │ │ • Non-secret       │
│   daraja.json        │ │ • api.safaricom.co.ke     │ │   darajaConfig     │
│ • {bizId}/secrets/   │ │ • OAuth / STKPush / Query │ │   status & hints   │
│   daraja-{locId}.json│ │ • Signed STK Callback ──┐ │ │ • payment_records  │
└──────────────────────┘ └─────────────────────────┼─┘ └────────────────────┘
                                                   │
                                                   ▼
                                     Callback resolves tenant creds via
                                     stored (businessId, locationId) on
                                     payment intent & updates status/receipt
```

- **Data Model & Storage Contracts**:
  - **Encrypted Private R2 Secret Object (`{businessId}/secrets/daraja.json` and `{businessId}/secrets/daraja-{locationId}.json`)**: Stores `{ environment, transactionType, shortCode, partyB, consumerKeyEncrypted, consumerSecretEncrypted, passkeyEncrypted, iv/authTag fields, maskedConsumerKey, updatedAt, updatedByUid, updatedByEmail }`, with a secure local encrypted vault mirror in `.data` only when R2 is unconfigured in local development.
  - **Firestore Non-Secret Status Metadata (`businesses/{businessId}.darajaConfig` & `locations/{locationId}.darajaConfig`)**: Updated exclusively via server-verified writes and protected in Firestore security rules so non-owner roles cannot tamper with verification flags. Holds `{ status: 'verified' | 'unconfigured' | 'error', environment: 'sandbox' | 'production', transactionType: 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline', shortCode, partyB, consumerKeyMasked, hasCredentials: boolean, verifiedAt, overrideEnabled?: boolean }`.
  - **Payment Intents & Ledger (`payment_records/{reference}`)**: Stores `provider: 'daraja'`, `businessId`, `locationId`, `darajaEnv`, `checkoutRequestId`, `mpesaReceiptNumber`, and `status` so both Safaricom callbacks and 3-second polling resolve back to the exact merchant or branch Daraja credentials that initiated the push—even across server restarts.

- **Interactive Component & State Mapping**:
  - **Settings Test & Save Flow**: Owner submits credentials + environment (`POST /api/merchants/daraja/test` or `/api/merchants/daraja/config`) $\rightarrow$ backend authenticates Firebase ID token & verifies owner/Super Admin authority $\rightarrow$ server calls Safaricom OAuth with provided (or existing decrypted) Consumer Key & Secret $\rightarrow$ on success, encrypts secrets with AES-256-GCM, writes private R2 JSON, patches non-secret `darajaConfig` metadata onto Firestore `businesses` or `locations` doc, and updates client store context immediately.
  - **Register STK Push Flow**: Cashier triggers STK Push (`POST /api/payments/initiate` with `flowType: 'pos_sale'`, `channel: 'mpesa_stk'`, `businessId`, `locationId`) $\rightarrow$ server resolves `(locationId -> businessId)` decrypted Daraja credentials $\rightarrow$ executes STK Push with signed `CallBackURL` $\rightarrow$ cashier terminal polls `/api/payments/verify/:reference` every 3s (server queries STK status using the same resolved merchant credentials) $\rightarrow$ upon Safaricom confirmation, receipt completes with real M-Pesa transaction code.
  - **Unconfigured / Card Flow**: If `darajaConfig` resolution finds no verified credentials (or store chooses QR), register stays unblocked on Dynamic QR Scan + optional manual M-Pesa receipt code; selecting Card displays PDQ Network, Last 4 Digits, and Approval Code inputs and settles directly without network gateway calls.

- **Security & Error Recovery**:
  - **Zero Plaintext Secret Exposure**: `Consumer Key`, `Consumer Secret`, and `Passkey` are encrypted server-side with AES-256-GCM (`DARAJA_CREDENTIALS_MASTER_KEY`) inside private R2 objects; settings GET endpoints return only masked hints (`••••••••a1b2`) and verification status.
  - **Strict Tenant Write & Callback Verification**: Only the verified Business Owner or Platform Support (`super_admin`) can test, save, or unlink merchant Daraja credentials; `firestore.rules` blocks direct client tampering with verified status fields; Safaricom STK callbacks require HMAC URL signature validation (plus server-side STK Query fallback) bound to the stored intent's `businessId` and `locationId`.
  - **Graceful Degradation & Validation**: Incomplete credential edits preserve existing encrypted secrets unless explicitly replaced; invalid credentials or unreachable Safaricom endpoints return actionable OAuth error messages during Test Connection without overwriting previously working credentials.
