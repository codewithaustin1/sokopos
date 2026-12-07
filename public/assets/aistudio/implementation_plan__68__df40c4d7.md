# Stateless Multi-Container Architecture Plan

Refactors all container-local files, in-memory locks, ephemeral signing/encryption keys, and single-node background loops into stateless Cloud Firestore and Cloudflare R2 storage so SokoPoS runs reliably across auto-scaled server instances.

### User Review & Critical Decisions

> [!IMPORTANT] All architectural preferences have been confirmed and govern this migration.

- **Confirmed Real-Time C2B Sync**: Replace single-container SSE broadcasting with Firestore real-time `onSnapshot` synchronization paired with stateless server polling fallback so any cashier on any container receives live M-Pesa Till/Paybill updates immediately.
- **Confirmed Data Migration Strategy**: Automatically migrate any existing container-local state (staff PIN credentials, OTPs, traffic rollups, C2B receipts, DigiTax/Daraja vault entries, and local key files) into Firestore and Cloudflare R2 on boot without overwriting newer cloud records.
- **Confirmed Encryption Master Keys**: Resolve merchant Daraja and DigiTax encryption master keys from environment secrets first, falling back to a shared private Cloudflare R2 key (instead of container-local disk files) so all containers share identical cipher keys.
- **Confirmed Rate Limiting Boundary**: Keep fast per-container HTTP rate limiters in Express and rely on edge WAF (Cloudflare / Cloud Armor) for global cross-container rate limiting.

---

### 1. Overview & Core Concept

- **What It Does**: Eliminates single-instance state lock-in across authentication, merchant credential vaults, KRA DigiTax fiscalization, M-Pesa C2B live counter claims, subscription checkout verification, and platform telemetry.
- **Target Audience / Persona**: Multi-branch retailers running concurrent registers, Platform Support administrators, and Cloud Run deployments scaling horizontally during peak trading hours.
- **Key Value**: Any request—whether a cashier PIN check, an OTP verification, a Safaricom webhook, or a 1-tap C2B payment claim—can hit any server container and see the exact same authoritative state without double-claims, decryption failures, or lost sessions.

---

### 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Live M-Pesa C2B Counter Inbox**: Cashiers at multiple counters view the same live branch receipt stream in real time via Firestore listeners (with automatic polling fallback if disconnected). Clicking a receipt acquires an atomic cloud lock before applying it to a sale, preventing two counters on different servers from claiming the same customer payment.
  2. **Seamless Cashier & Owner Authentication**: Staff PIN logins, manager overrides, email OTP challenges, and password reset tokens validate cleanly even if subsequent requests land on different server instances.
  3. **Zero-Disruption Cutover**: On startup, an idempotent bootstrap sync migrates any remaining local data into cloud storage in the background while keeping all existing POS screens, C2B banners, and billing modals visually unchanged.
- **Visual Identity & Theme**: Preserves SokoPoS's existing C2B live counter banner, checkout drawer, Super Admin reconciliation panel, and connection status badges (`Live`, `Syncing`, `Polling`) without altering layout or styling tokens.
- **Interactive Feedback & Motion**: Preserves instant sound alerts on new `available` C2B payments, optimistic conflict messages if another terminal claims a receipt first, and seamless fallback between real-time Firestore updates and HTTP polling.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Firestore Optimistic Concurrency Transactions (`updateTime` / Preconditions) for Locks & Leases**
  - *Chosen Approach*: Use Firestore atomic `commit` preconditions (`exists: false` on ingestion, `updateTime` match on C2B claims/releases and background Daraja poller leases) rather than in-memory or file-based locks.
  - *Why*: Guarantees strict single-winner concurrency across separate Cloud Run containers using infrastructure already provisioned (`firestoreAdminConfigured: true`), with zero extra database servers needed.
  - *Alternatives Considered*: Adding an external Redis or Cloud SQL instance, which introduces new operational dependencies and billing overhead that can wait until extreme write-throughput demands it.

- **Decision 2: Firestore `onSnapshot` + Stateless Inbox Fallback for C2B Live Counter**
  - *Chosen Approach*: Push C2B receipt documents from the webhook handler into a tenant-scoped `daraja_c2b_receipts` Firestore collection so connected registers subscribe directly via `onSnapshot`, while keeping `/api/merchants/daraja/c2b/inbox` reading directly from Firestore for Staff PIN terminals or fallback polling.
  - *Why*: Eliminates the single-container SSE memory boundary where a Safaricom webhook landing on Container B could never notify a cashier connected to Container A.
  - *Alternatives Considered*: Adding Redis Pub/Sub solely to bridge SSE sockets across containers.

- **Decision 3: Environment Secrets First + Private Cloudflare R2 Shared Key Fallback**
  - *Chosen Approach*: Check `DARAJA_CREDENTIALS_MASTER_KEY`, `DIGITAX_CREDENTIALS_MASTER_KEY`, `STAFF_TERMINAL_TOKEN_SECRET`, and `EMAIL_OTP_SECRET` in environment secrets first; when unset, load/persist shared random keys in a restricted private R2 system key path (seeding from any existing local key file during migration).
  - *Why*: Prevents one scaled container from generating a different random AES-256-GCM or HMAC key than another container, which would otherwise break merchant credential decryption or staff terminal tokens mid-shift.
  - *Alternatives Considered*: Failing server startup whenever optional env secrets are omitted, which would break zero-config sandbox and preview deployments.

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Stateless Multi-Container Architecture**:

```
               ┌──────────────────────────────────────────────────┐
               │       Edge WAF / Load Balancer (HTTPS + WAF)     │
               └──────────────┬───────────────────┬───────────────┘
                              │                   │
                 ┌────────────▼──────┐     ┌──────▼────────────┐
                 │  App Container A  │     │  App Container B  │
                 │  (Stateless API)  │     │  (Stateless API)  │
                 └──────┬─────┬──────┘     └──────┬─────┬──────┘
                        │     │                   │     │
        ┌───────────────▼─────▼───────────────────▼─────▼───────────────┐
        │             Shared Cloud Persistence & Coordination           │
        │                                                               │
        │ • Cloud Firestore (Atomic Commit Preconditions + Rules):      │
        │   - daraja_c2b_receipts (live client onSnapshot + locks)      │
        │   - system_leases (single active Daraja STK poller leader)    │
        │   - staff_credentials, email_otp_challenges, reset tokens     │
        │   - tenant_digitax_credentials, payment_records, pos_intents  │
        │                                                               │
        │ • Private Cloudflare R2 (Encrypted Vaults & Durable History): │
        │   - Shared fallback master/HMAC keys & Daraja merchant vaults │
        │   - Subscription intents/active records & telemetry rollups   │
        └───────────────────────────────▲───────────────────────────────┘
                                        │ Real-time Firestore onSnapshot
                              ┌─────────┴──────────┐
                              │  POS Registers &   │
                              │   Store Owners     │
                              └────────────────────┘
```

- **Data Model & State**:
  - **Live C2B Receipts (`daraja_c2b_receipts`)**: Keyed deterministically by `{businessId}__{transId}` with 48-hour expiry metadata, `status` (`available` | `claimed`), cashier/terminal claim metadata, and `updateTime`-guarded mutations for atomic claims, sale attachment, and release. Protected by tenant-scoped read rules and zero client writes.
  - **Distributed Poller Lease (`system_leases`)**: Single coordination document storing `holderId`, `leaseExpiresAt`, and heartbeat timestamps so at most one container executes Safaricom STK Query sweeps per interval while any healthy container takes over automatically if the leader stops.
  - **Ephemeral Auth & Reset Collections (`email_otp_challenges`, `password_reset_tokens`)**: Server-only Firestore collections enforcing single-use deletion/consumption across all containers, paired with R2-shared fallback HMAC secrets when env overrides are absent.
  - **Stateless Vaults & Telemetry**: Merchant Daraja/DigiTax credential envelopes, POS STK intents, subscription payment intents, active subscription snapshots, and daily telemetry rollups read and write directly to Firestore and Cloudflare R2, using local memory strictly as short-lived read-through caches rather than authoritative sources.
- **Interactive Component & State Mapping**:
  - **POS Checkout & C2B Live Inbox**: Subscribes via authenticated Firestore `onSnapshot` when online with a Firebase session, falls back cleanly to stateless `/api/merchants/daraja/c2b/inbox` polling when running on terminal-only tokens, and surfaces immediate conflict feedback if another counter's claim transaction commits first.
  - **Webhook & Callback Endpoints**: Store incoming C2B and STK callbacks straight to Firestore/R2 so follow-up verification requests on any other container resolve immediately.
  - **Firestore Rules Deployment**: Security rules will be updated and deployed to cover the new tenant-readable `daraja_c2b_receipts` collection and lock down server-only collections (`system_leases`, `email_otp_challenges`, `password_reset_tokens`, `daraja_pos_intents`, `subscription_payment_intents`, `subscription_active_records`).
