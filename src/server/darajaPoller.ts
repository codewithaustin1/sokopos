import crypto from 'crypto';
import { DarajaAdapter, PaymentVerificationResult } from './paymentAdapter';
import { releaseCloudLease, tryAcquireOrRenewCloudLease } from './cloudStateStore';

export interface PendingDarajaSubscriptionTask {
  reference: string;
  checkoutRequestId: string;
  provider?: 'daraja' | 'intasend';
  channel?: 'mpesa_stk' | 'card';
  checkoutSignature?: string;
  businessId?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  purchaseKind?: 'subscription' | 'one_time_license' | 'tier_upgrade' | 'maintenance_renewal' | 'addon';
  durationDays?: number;
  amountKes: number;
  phone?: string;
  createdAtMs: number;
  lastPolledAtMs?: number;
  pollAttempts: number;
  status: 'pending' | 'pay_offline';
}

export interface DarajaPollerCallbacks {
  getIntentStatus: (
    reference: string
  ) =>
    | 'pending'
    | 'pay_offline'
    | 'success'
    | 'failed'
    | 'abandoned'
    | undefined
    | Promise<'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned' | undefined>;
  fetchPendingFromStore: () => Promise<PendingDarajaSubscriptionTask[]>;
  isAnyGatewayConfigured?: () => boolean;
  verifyTaskTransaction?: (task: PendingDarajaSubscriptionTask) => Promise<PaymentVerificationResult>;
  onResolvedSuccess: (
    task: PendingDarajaSubscriptionTask,
    verification: PaymentVerificationResult
  ) => Promise<void>;
  onResolvedFailed: (
    task: PendingDarajaSubscriptionTask,
    status: 'failed' | 'abandoned',
    reason: string,
    verification?: PaymentVerificationResult
  ) => Promise<void>;
  onPollAttempt?: (
    task: PendingDarajaSubscriptionTask,
    verification: PaymentVerificationResult
  ) => Promise<void>;
}

export interface DarajaPollerOptions {
  tickIntervalMs?: number;
  minItemPollIntervalMs?: number;
  initialGraceMs?: number;
  maxPendingAgeMs?: number;
  firestoreSweepIntervalMs?: number;
  idleSweepIntervalMs?: number;
  maxAttemptsPerTxn?: number;
  leaseId?: string;
  leaseTtlMs?: number;
}

export interface DarajaPollerStatus {
  running: boolean;
  darajaConfigured: boolean;
  darajaEnv: 'sandbox' | 'production';
  leaseHolderId: string;
  isLeaseLeader: boolean;
  leaseMode: 'r2_lease' | 'firestore_lease' | 'local_fallback' | 'unknown';
  pendingCount: number;
  inFlightCount: number;
  lastTickAt?: string;
  lastSweepAt?: string;
  totalPollsExecuted: number;
  totalResolvedSuccess: number;
  totalResolvedFailed: number;
  pendingReferences: string[];
}

export class DarajaSubscriptionPoller {
  private readonly adapter: DarajaAdapter;
  private readonly callbacks: DarajaPollerCallbacks;
  private readonly tickIntervalMs: number;
  private readonly minItemPollIntervalMs: number;
  private readonly initialGraceMs: number;
  private readonly maxPendingAgeMs: number;
  private readonly firestoreSweepIntervalMs: number;
  private readonly idleSweepIntervalMs: number;
  private readonly maxAttemptsPerTxn: number;
  private readonly leaseId: string;
  private readonly leaseTtlMs: number;
  private readonly holderId: string;

  private readonly activeTasks = new Map<string, PendingDarajaSubscriptionTask>();
  private readonly inFlightRefs = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private isTickRunning = false;
  private lastSweepAtMs = 0;
  private lastLeaseRenewedAtMs = 0;
  private lastTickAtIso: string | undefined;
  private lastSweepAtIso: string | undefined;
  private totalPollsExecuted = 0;
  private totalResolvedSuccess = 0;
  private totalResolvedFailed = 0;
  private isLeaseLeader = false;
  private leaseMode: 'r2_lease' | 'firestore_lease' | 'local_fallback' | 'unknown' = 'unknown';

  constructor(
    adapter: DarajaAdapter,
    callbacks: DarajaPollerCallbacks,
    options: DarajaPollerOptions = {}
  ) {
    this.adapter = adapter;
    this.callbacks = callbacks;
    this.tickIntervalMs = Math.max(2_000, options.tickIntervalMs ?? 5_000);
    this.minItemPollIntervalMs = Math.max(2_000, options.minItemPollIntervalMs ?? 5_000);
    this.initialGraceMs = Math.max(0, options.initialGraceMs ?? 6_000);
    this.maxPendingAgeMs = Math.max(30_000, options.maxPendingAgeMs ?? 5 * 60_000);
    this.firestoreSweepIntervalMs = Math.max(5_000, options.firestoreSweepIntervalMs ?? 30_000);
    this.idleSweepIntervalMs = Math.max(60_000, options.idleSweepIntervalMs ?? 15 * 60_000);
    this.maxAttemptsPerTxn = Math.max(1, options.maxAttemptsPerTxn ?? 45);
    this.leaseId = options.leaseId || 'daraja_subscription_poller';
    this.leaseTtlMs = Math.max(12_000, options.leaseTtlMs ?? 25_000);
    this.holderId = `poller-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.tickIntervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
    const bootstrapTimer = setTimeout(() => {
      void this.tick(true);
    }, 3_500);
    if (typeof bootstrapTimer.unref === 'function') {
      bootstrapTimer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.isLeaseLeader) {
      void releaseCloudLease(this.leaseId, this.holderId);
      this.isLeaseLeader = false;
    }
    this.lastLeaseRenewedAtMs = 0;
    this.activeTasks.clear();
    this.inFlightRefs.clear();
  }

  enlistPendingTransaction(
    task: Omit<PendingDarajaSubscriptionTask, 'pollAttempts' | 'createdAtMs'> & {
      createdAtMs?: number;
      pollAttempts?: number;
    }
  ): void {
    if (!task.reference || !task.checkoutRequestId) return;
    const existing = this.activeTasks.get(task.reference);
    if (existing) return;

    this.activeTasks.set(task.reference, {
      ...task,
      createdAtMs: task.createdAtMs ?? Date.now(),
      pollAttempts: task.pollAttempts ?? 0,
    });
  }

  markResolved(reference: string): void {
    this.activeTasks.delete(reference);
    this.inFlightRefs.delete(reference);
  }

  getStatus(): DarajaPollerStatus {
    return {
      running: Boolean(this.timer),
      darajaConfigured: this.adapter.isConfigured(),
      darajaEnv: this.adapter.getEnvironment(),
      leaseHolderId: this.holderId,
      isLeaseLeader: this.isLeaseLeader,
      leaseMode: this.leaseMode,
      pendingCount: this.activeTasks.size,
      inFlightCount: this.inFlightRefs.size,
      lastTickAt: this.lastTickAtIso,
      lastSweepAt: this.lastSweepAtIso,
      totalPollsExecuted: this.totalPollsExecuted,
      totalResolvedSuccess: this.totalResolvedSuccess,
      totalResolvedFailed: this.totalResolvedFailed,
      pendingReferences: Array.from(this.activeTasks.keys()),
    };
  }

  async tick(forceSweep = false): Promise<{ checked: number; swept: boolean; skippedByLease?: boolean }> {
    if (this.isTickRunning) {
      return { checked: 0, swept: false };
    }
    const anyConfigured = this.callbacks.isAnyGatewayConfigured
      ? this.callbacks.isAnyGatewayConfigured()
      : this.adapter.isConfigured();
    if (!anyConfigured) {
      return { checked: 0, swept: false };
    }

    const nowBeforeLock = Date.now();
    const effectiveSweepInterval =
      this.activeTasks.size > 0 ? this.firestoreSweepIntervalMs : this.idleSweepIntervalMs;
    const isSweepDue =
      forceSweep || nowBeforeLock - this.lastSweepAtMs >= effectiveSweepInterval;

    // Skip lease renewal and remote sweeps completely while idle between recovery windows
    if (this.activeTasks.size === 0 && !isSweepDue) {
      if (this.isLeaseLeader && nowBeforeLock - this.lastLeaseRenewedAtMs > this.leaseTtlMs) {
        this.isLeaseLeader = false;
      }
      return { checked: 0, swept: false };
    }

    this.isTickRunning = true;
    this.lastTickAtIso = new Date().toISOString();
    let swept = false;
    let checked = 0;

    try {
      const now = Date.now();
      const needsLeaseRenewal =
        forceSweep ||
        !this.isLeaseLeader ||
        now - this.lastLeaseRenewedAtMs >= Math.floor(this.leaseTtlMs * 0.5);

      if (needsLeaseRenewal) {
        // Distributed leader lease check so horizontally scaled containers do not duplicate STK Query calls
        const leaseRes = await tryAcquireOrRenewCloudLease({
          leaseId: this.leaseId,
          holderId: this.holderId,
          ttlMs: this.leaseTtlMs,
        });
        this.isLeaseLeader = leaseRes.acquired;
        this.leaseMode = leaseRes.mode;
        if (leaseRes.acquired) {
          this.lastLeaseRenewedAtMs = now;
        }
      }

      if (!this.isLeaseLeader && !forceSweep) {
        return { checked: 0, swept: false, skippedByLease: true };
      }

      if (isSweepDue) {
        this.lastSweepAtMs = now;
        this.lastSweepAtIso = new Date(now).toISOString();
        swept = true;
        const storeTasks = await this.callbacks.fetchPendingFromStore().catch(() => []);
        for (const task of storeTasks) {
          if (!task.reference || !task.checkoutRequestId) continue;
          const memStatus = await Promise.resolve(this.callbacks.getIntentStatus(task.reference)).catch(
            () => undefined
          );
          if (memStatus && memStatus !== 'pending' && memStatus !== 'pay_offline') {
            this.markResolved(task.reference);
            continue;
          }
          if (!this.activeTasks.has(task.reference)) {
            this.activeTasks.set(task.reference, task);
          }
        }
      }

      if (this.activeTasks.size === 0) {
        return { checked: 0, swept };
      }

      const tasks = Array.from(this.activeTasks.values());
      for (const task of tasks) {
        if (this.inFlightRefs.has(task.reference)) continue;

        const currentStatus = await Promise.resolve(this.callbacks.getIntentStatus(task.reference)).catch(
          () => undefined
        );
        if (currentStatus && currentStatus !== 'pending' && currentStatus !== 'pay_offline') {
          this.markResolved(task.reference);
          continue;
        }

        const nowMs = Date.now();
        const ageMs = nowMs - task.createdAtMs;

        if (ageMs >= this.maxPendingAgeMs || task.pollAttempts >= this.maxAttemptsPerTxn) {
          this.inFlightRefs.add(task.reference);
          try {
            const timeoutReason =
              task.channel === 'card'
                ? 'Hosted checkout verification timed out awaiting payment completion.'
                : 'M-Pesa STK Push verification timed out awaiting PIN authorization.';
            await this.callbacks.onResolvedFailed(task, 'failed', timeoutReason);
            this.totalResolvedFailed += 1;
            this.markResolved(task.reference);
          } finally {
            this.inFlightRefs.delete(task.reference);
          }
          checked += 1;
          continue;
        }

        if (ageMs < this.initialGraceMs) {
          continue;
        }

        if (task.lastPolledAtMs && nowMs - task.lastPolledAtMs < this.minItemPollIntervalMs) {
          continue;
        }

        this.inFlightRefs.add(task.reference);
        try {
          task.lastPolledAtMs = nowMs;
          task.pollAttempts += 1;
          this.totalPollsExecuted += 1;
          checked += 1;

          const verification = this.callbacks.verifyTaskTransaction
            ? await this.callbacks.verifyTaskTransaction(task)
            : await this.adapter.verifyTransaction(task.checkoutRequestId);

          if (verification.verified && verification.status === 'success') {
            await this.callbacks.onResolvedSuccess(task, verification);
            this.totalResolvedSuccess += 1;
            this.markResolved(task.reference);
          } else if (verification.status === 'failed' || verification.status === 'abandoned') {
            const terminalStatus: 'failed' | 'abandoned' =
              verification.status === 'abandoned' ? 'abandoned' : 'failed';
            const reason =
              verification.error ||
              verification.gatewayResponse ||
              (terminalStatus === 'abandoned'
                ? 'Subscription payment was cancelled.'
                : 'Subscription payment verification failed.');
            await this.callbacks.onResolvedFailed(task, terminalStatus, reason, verification);
            this.totalResolvedFailed += 1;
            this.markResolved(task.reference);
          } else if (this.callbacks.onPollAttempt) {
            await this.callbacks.onPollAttempt(task, verification).catch(() => {});
          }
        } catch (err) {
          console.warn(
            `Daraja poller tick notice for ${task.reference} (${task.checkoutRequestId}):`,
            err
          );
        } finally {
          this.inFlightRefs.delete(task.reference);
        }
      }

      return { checked, swept };
    } finally {
      this.isTickRunning = false;
    }
  }
}
