import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { usePos } from '../../context/PosContext';
import {
  AdminEtimsOutboxItem,
  EtimsErrorCategory,
  EtimsOutboxStatus,
  bulkReplayTenantEtims,
  fetchTenantEtimsOutbox,
  pollTenantEtimsItem,
  retryTenantEtimsItem,
} from '../../lib/etimsAdminService';
import { DigitaxCreditNoteData, DigitaxEtimsData, Transaction } from '../../types';
import { formatTraderInvoiceNumber } from '../../utils/etimsFiscalMapper';
import { isEtimsRelayEnabled } from '../../utils/etimsDisplay';
import { validateKraPinStrict } from '../../utils/privacyAndKraSecurity';
import { safeExternalHttpUrl } from '../../utils/urlSafety';

type QueueStatusFilter =
  | 'attention'
  | 'FAILED'
  | 'PENDING'
  | 'WAITING_SALE'
  | 'MISSING'
  | 'COMPLETED'
  | 'all';

function getErrorCategoryLabel(cat: EtimsErrorCategory): string {
  switch (cat) {
    case 'PARENT_SALE_UNFISCALIZED':
      return 'Parent Sale Unfiscalized';
    case 'TAX_PIN_MISMATCH':
      return 'KRA PIN Mismatch';
    case 'SKU_UNREGISTERED':
      return 'SKU Registration Needed';
    case 'GATEWAY_UNCONFIGURED':
      return 'Gateway Key Missing';
    case 'FISCAL_VALIDATION':
      return 'Buyer PIN / Fiscal Validation';
    case 'GATEWAY_TIMEOUT':
      return 'Gateway / Network Timeout';
    case 'CU_REJECTED':
      return 'Control Unit Rejected';
    case 'AWAITING_SIGNATURE':
      return 'Awaiting CU Signature';
    case 'NEVER_SUBMITTED':
      return 'Never Transmitted';
    default:
      return 'Compliant';
  }
}

function classifyClientErrorCategory(
  status: EtimsOutboxStatus,
  lastError?: string
): EtimsErrorCategory {
  if (status === 'COMPLETED') return 'COMPLIANT';
  if (status === 'WAITING_SALE') return 'PARENT_SALE_UNFISCALIZED';
  if (status === 'MISSING') return 'NEVER_SUBMITTED';
  const msg = (lastError || '').toLowerCase();
  if (/pin|tin|customer_pin|taxnumber/.test(msg)) return 'FISCAL_VALIDATION';
  if (/item|sku|classification|class_code/.test(msg)) return 'SKU_UNREGISTERED';
  if (/api key|unconfigured|digitax_not_configured/.test(msg)) return 'GATEWAY_UNCONFIGURED';
  if (/timeout|network|fetch|503|502|504/.test(msg)) return 'GATEWAY_TIMEOUT';
  if (status === 'PENDING') return 'AWAITING_SIGNATURE';
  return 'CU_REJECTED';
}

function getStatusBadgeStyle(status: EtimsOutboxStatus): {
  label: string;
  textClass: string;
  borderClass: string;
} {
  switch (status) {
    case 'COMPLETED':
      return {
        label: 'VERIFIED',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        borderClass:
          'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/80',
      };
    case 'FAILED':
      return {
        label: 'FAILED',
        textClass: 'text-rose-700 dark:text-rose-400',
        borderClass: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/80',
      };
    case 'WAITING_SALE':
      return {
        label: 'BLOCKED CN',
        textClass: 'text-amber-700 dark:text-amber-400',
        borderClass:
          'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80',
      };
    case 'PENDING':
      return {
        label: 'PENDING CU',
        textClass: 'text-blue-700 dark:text-blue-400',
        borderClass: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/80',
      };
    case 'MISSING':
    default:
      return {
        label: 'UNSUBMITTED',
        textClass: 'text-slate-700 dark:text-slate-300',
        borderClass: 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      };
  }
}

function buildLocalOutboxItems(
  transactions: Transaction[],
  businessId: string,
  businessName: string,
  configuredTaxPin: string,
  environment: 'sandbox' | 'production',
  relayEnabled: boolean
): AdminEtimsOutboxItem[] {
  const items: AdminEtimsOutboxItem[] = [];
  for (const tx of transactions) {
    if (!tx || tx.businessId !== businessId) continue;
    const saleEtims = tx.etimsData;
    const rawSaleStatus = String(saleEtims?.status || '').toUpperCase();
    const saleStatus: EtimsOutboxStatus =
      rawSaleStatus === 'COMPLETED'
        ? 'COMPLETED'
        : rawSaleStatus === 'FAILED'
        ? 'FAILED'
        : rawSaleStatus === 'PENDING'
        ? 'PENDING'
        : 'MISSING';

    if (relayEnabled || saleEtims) {
      items.push({
        outboxId: `sale:${tx.id}`,
        kind: 'sale',
        transactionId: tx.id,
        businessId,
        locationId: tx.locationId,
        businessName,
        businessCode: '',
        ownerEmail: '',
        environment,
        configuredTaxPin,
        customerTin: saleEtims?.customerTin ? String(saleEtims.customerTin) : undefined,
        customerName: saleEtims?.customerName || tx.customerName || undefined,
        receiptNumber: String(tx.receiptNumber || tx.id),
        traderInvoiceNumber: String(
          saleEtims?.traderInvoiceNumber || formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id))
        ),
        timestamp: String(tx.timestamp || ''),
        amountKes: Number(tx.total || 0),
        taxAmountKes: Number(tx.taxAmount || 0),
        paymentMethod: String(tx.paymentMethod || 'cash'),
        status: saleStatus,
        digitaxId: saleEtims?.saleId,
        cuSerialNumber: saleEtims?.cuSerialNumber,
        cuInvoiceNumber: saleEtims?.cuInvoiceNumber,
        fiscalReceiptNumber: saleEtims?.receiptNumber,
        receiptSignature: saleEtims?.receiptSignature,
        etimsUrl: saleEtims?.etimsUrl,
        attemptCount: Number(saleEtims?.attemptCount || 0),
        lastAttemptAt: saleEtims?.lastAttemptAt,
        lastError:
          saleEtims?.lastError ||
          (saleStatus === 'MISSING'
            ? 'No eTIMS fiscalization attempt recorded on this receipt yet.'
            : undefined),
        errorCategory: classifyClientErrorCategory(saleStatus, saleEtims?.lastError),
        itemCount: Array.isArray(tx.items) ? tx.items.length : 0,
        itemsSummary: [],
      });
    }

    const parentReady = Boolean(
      saleEtims?.saleId || saleEtims?.cuInvoiceNumber || saleStatus === 'COMPLETED'
    );
    for (const refund of tx.refunds || []) {
      const cn = refund.etimsCreditNote;
      if (!relayEnabled && !cn) continue;
      const cnRaw = String(cn?.status || '').toUpperCase();
      const cnStatus: EtimsOutboxStatus =
        cnRaw === 'COMPLETED'
          ? 'COMPLETED'
          : !parentReady
          ? 'WAITING_SALE'
          : cnRaw === 'FAILED'
          ? 'FAILED'
          : cnRaw === 'PENDING'
          ? 'PENDING'
          : 'MISSING';
      const cnError =
        cn?.lastError ||
        (cnStatus === 'WAITING_SALE'
          ? 'Blocked: original sale invoice must be fiscalized before KRA Credit Note submission.'
          : cnStatus === 'MISSING'
          ? 'No eTIMS Credit Note submission recorded for this refund yet.'
          : undefined);
      items.push({
        outboxId: `credit_note:${tx.id}:${refund.id}`,
        kind: 'credit_note',
        transactionId: tx.id,
        refundId: refund.id,
        businessId,
        locationId: tx.locationId,
        businessName,
        businessCode: '',
        ownerEmail: '',
        environment,
        configuredTaxPin,
        customerTin: saleEtims?.customerTin ? String(saleEtims.customerTin) : undefined,
        customerName: saleEtims?.customerName || tx.customerName || undefined,
        receiptNumber: String(tx.receiptNumber || tx.id),
        refundNumber: String(refund.refundNumber || refund.id),
        traderInvoiceNumber: String(
          cn?.traderInvoiceNumber || formatTraderInvoiceNumber(String(refund.refundNumber || refund.id))
        ),
        originalTraderInvoiceNumber: String(
          cn?.originalTraderInvoiceNumber ||
            saleEtims?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id))
        ),
        timestamp: String(refund.timestamp || tx.timestamp || ''),
        amountKes: Number(refund.totalRefund || 0),
        taxAmountKes: Number(refund.taxRefund || 0),
        paymentMethod: String(refund.refundMethod || 'original'),
        status: cnStatus,
        digitaxId: cn?.creditNoteId,
        cuSerialNumber: cn?.cuSerialNumber,
        cuInvoiceNumber: cn?.cuInvoiceNumber,
        fiscalReceiptNumber: cn?.receiptNumber,
        receiptSignature: cn?.receiptSignature,
        etimsUrl: cn?.etimsUrl,
        attemptCount: Number(cn?.attemptCount || 0),
        lastAttemptAt: cn?.lastAttemptAt,
        lastError: cnError,
        errorCategory: classifyClientErrorCategory(cnStatus, cnError),
        parentSaleStatus: saleStatus,
        itemCount: Array.isArray(refund.items) ? refund.items.length : 0,
        itemsSummary: [],
      });
    }
  }

  const weight: Record<EtimsOutboxStatus, number> = {
    FAILED: 0,
    WAITING_SALE: 1,
    PENDING: 2,
    MISSING: 3,
    COMPLETED: 4,
  };
  items.sort((a, b) => {
    const wa = weight[a.status] ?? 9;
    const wb = weight[b.status] ?? 9;
    if (wa !== wb) return wa - wb;
    const ta = new Date(a.lastAttemptAt || a.timestamp || 0).getTime() || 0;
    const tb = new Date(b.lastAttemptAt || b.timestamp || 0).getTime() || 0;
    return tb - ta;
  });
  return items;
}

export const MerchantEtimsRetryQueue: React.FC = () => {
  const {
    currentBusiness,
    currentLocation,
    transactions,
    setActiveReceipt,
    patchTransactionEtimsInState,
    retryTransactionEtims,
    retryRefundCreditNote,
    showToast,
    soundFx,
    shouldFocusEtimsQueue,
    clearFocusEtimsQueue,
    isDemoSession,
    isOnline,
  } = usePos();

  const containerRef = useRef<HTMLDivElement | null>(null);

  const businessId = currentBusiness?.id || '';
  const isDemoStore = isDemoSession || businessId === 'biz-demo';
  const relayEnabled = isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness);
  const etimsEnv: 'sandbox' | 'production' =
    currentBusiness?.taxSettings?.digitaxEnvironment === 'production' ? 'production' : 'sandbox';
  const configuredTaxPin = String(
    currentBusiness?.taxSettings?.taxNumber || currentBusiness?.taxNumber || currentLocation?.taxId || ''
  )
    .trim()
    .toUpperCase();

  const [serverItems, setServerItems] = useState<AdminEtimsOutboxItem[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>('attention');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyOutboxId, setBusyOutboxId] = useState<string | null>(null);
  const [isBulkReplaying, setIsBulkReplaying] = useState(false);

  // Inline Buyer KRA PIN editor state
  const [editingOutboxId, setEditingOutboxId] = useState<string | null>(null);
  const [editBuyerPin, setEditBuyerPin] = useState('');
  const [editBuyerName, setEditBuyerName] = useState('');
  const [editPinError, setEditPinError] = useState<string | null>(null);

  const localFallbackItems = useMemo(
    () =>
      buildLocalOutboxItems(
        transactions,
        businessId,
        currentBusiness?.name || 'Store',
        configuredTaxPin,
        etimsEnv,
        relayEnabled
      ),
    [transactions, businessId, currentBusiness?.name, configuredTaxPin, etimsEnv, relayEnabled]
  );

  const getBearerToken = useCallback(async (): Promise<string | null> => {
    try {
      if (typeof (auth as any).authStateReady === 'function') {
        await (auth as any).authStateReady().catch(() => undefined);
      }
      if (!auth.currentUser) return null;
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const loadQueue = useCallback(
    async (silent = false) => {
      if (!businessId || isDemoStore) {
        setServerItems(null);
        return;
      }
      if (!isOnline) {
        setServerItems(null);
        return;
      }
      const token = await getBearerToken();
      if (!token) {
        setServerItems(null);
        return;
      }
      if (!silent) setIsLoading(true);
      setLoadError(null);
      try {
        const res = await fetchTenantEtimsOutbox(token, businessId);
        if (!res.success) {
          setLoadError(res.error || 'Unable to sync store eTIMS queue.');
        } else {
          setServerItems(res.items);
        }
      } catch (err: any) {
        setLoadError(err?.message || 'Unable to sync store eTIMS queue.');
      } finally {
        setIsLoading(false);
      }
    },
    [businessId, isDemoStore, isOnline, getBearerToken]
  );

  useEffect(() => {
    void loadQueue(false);
  }, [loadQueue]);

  useEffect(() => {
    if (!shouldFocusEtimsQueue) return;
    const timer = window.setTimeout(() => {
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setStatusFilter('attention');
      clearFocusEtimsQueue();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [shouldFocusEtimsQueue, clearFocusEtimsQueue]);

  const queueItems = useMemo(() => {
    return serverItems ?? localFallbackItems;
  }, [serverItems, localFallbackItems]);

  const counts = useMemo(() => {
    const failed = queueItems.filter((i) => i.status === 'FAILED').length;
    const pending = queueItems.filter((i) => i.status === 'PENDING').length;
    const waitingSale = queueItems.filter((i) => i.status === 'WAITING_SALE').length;
    const missing = queueItems.filter((i) => i.status === 'MISSING').length;
    const completed = queueItems.filter((i) => i.status === 'COMPLETED').length;
    const attention = queueItems.filter((i) => i.status !== 'COMPLETED');
    const exposedKes = attention.reduce((sum, i) => sum + (Number(i.amountKes) || 0), 0);
    return {
      total: queueItems.length,
      attention: attention.length,
      failed,
      pending,
      waitingSale,
      missing,
      completed,
      exposedKes,
    };
  }, [queueItems]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return queueItems.filter((item) => {
      if (statusFilter === 'attention') {
        if (item.status === 'COMPLETED') return false;
      } else if (statusFilter !== 'all') {
        if (item.status !== statusFilter) return false;
      }
      if (!q) return true;
      const hay = [
        item.receiptNumber,
        item.refundNumber,
        item.traderInvoiceNumber,
        item.customerTin,
        item.customerName,
        item.lastError,
        getErrorCategoryLabel(item.errorCategory),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [queueItems, statusFilter, searchTerm]);

  const applyServerPatchToPosState = useCallback(
    (item: AdminEtimsOutboxItem, afterValue: unknown) => {
      if (!afterValue || typeof afterValue !== 'object') return;
      if (item.kind === 'credit_note' && item.refundId) {
        patchTransactionEtimsInState(item.transactionId, {
          refundId: item.refundId,
          refundCreditNote: afterValue as DigitaxCreditNoteData,
        });
      } else {
        patchTransactionEtimsInState(item.transactionId, {
          etimsData: afterValue as DigitaxEtimsData,
        });
      }
    },
    [patchTransactionEtimsInState]
  );

  const handlePollItem = async (item: AdminEtimsOutboxItem) => {
    if (!isOnline) {
      showToast('Terminal is offline. Reconnect to poll KRA Control Unit.', 'error');
      return;
    }
    const token = await getBearerToken();
    if (!token) {
      await retryTransactionEtims(item.transactionId);
      await loadQueue(true);
      return;
    }
    setBusyOutboxId(item.outboxId);
    try {
      const res = await pollTenantEtimsItem(token, {
        transactionId: item.transactionId,
        refundId: item.refundId,
      });
      if (res.afterValue) {
        applyServerPatchToPosState(item, res.afterValue);
      }
      if (res.success) {
        if (res.status === 'COMPLETED') soundFx?.playSuccess?.();
        showToast(res.message || `Polled ${item.receiptNumber}: ${res.status}`, 'success');
      } else {
        soundFx?.playError?.();
        showToast(res.error || 'Failed to poll KRA eTIMS status.', 'error');
      }
      await loadQueue(true);
    } finally {
      setBusyOutboxId(null);
    }
  };

  const handleRetryItem = async (
    item: AdminEtimsOutboxItem,
    overrides?: { customerTin?: string; customerName?: string }
  ) => {
    if (!isOnline) {
      showToast('Terminal is offline. Reconnect to transmit to KRA eTIMS.', 'error');
      return;
    }
    setBusyOutboxId(item.outboxId);
    try {
      const token = await getBearerToken();
      if (!token) {
        const ok =
          item.kind === 'credit_note' && item.refundId
            ? await retryRefundCreditNote(item.transactionId, item.refundId)
            : await retryTransactionEtims(item.transactionId, overrides);
        if (ok && overrides) setEditingOutboxId(null);
        await loadQueue(true);
        return;
      }

      const res = await retryTenantEtimsItem(token, {
        transactionId: item.transactionId,
        refundId: item.refundId,
        ...(overrides?.customerTin !== undefined ? { customerTin: overrides.customerTin } : {}),
        ...(overrides?.customerName !== undefined ? { customerName: overrides.customerName } : {}),
      });

      if (res.afterValue) {
        applyServerPatchToPosState(item, res.afterValue);
      }
      if (res.success) {
        soundFx?.playSuccess?.();
        showToast(
          res.message ||
            `${item.kind === 'credit_note' ? 'Credit Note' : 'Invoice'} ${item.receiptNumber} updated (${res.status}).`,
          res.status === 'COMPLETED' ? 'success' : 'info'
        );
        if (overrides) {
          setEditingOutboxId(null);
          setEditPinError(null);
        }
      } else {
        soundFx?.playError?.();
        if (res.code === 'INVALID_BUYER_KRA_PIN') {
          setEditPinError(res.error || 'Invalid Buyer KRA PIN format.');
        } else {
          showToast(res.error || 'eTIMS submission failed; details retained in queue.', 'error');
          if (overrides) setEditingOutboxId(null);
        }
      }
      await loadQueue(true);
    } finally {
      setBusyOutboxId(null);
    }
  };

  const handleOpenBuyerPinEditor = (item: AdminEtimsOutboxItem) => {
    if (editingOutboxId === item.outboxId) {
      setEditingOutboxId(null);
      setEditPinError(null);
      return;
    }
    setEditingOutboxId(item.outboxId);
    setEditBuyerPin(item.customerTin || '');
    setEditBuyerName(item.customerName || '');
    setEditPinError(null);
  };

  const handleSaveAndRetryBuyerPin = async (item: AdminEtimsOutboxItem) => {
    const check = validateKraPinStrict(editBuyerPin, {
      required: false,
      allowPlaceholderInSandbox: etimsEnv === 'sandbox',
    });
    if (!check.isValid) {
      setEditPinError(
        check.reason ||
          'Enter a valid 11-character KRA PIN (e.g. P051234567X) or clear it to submit as B2C.'
      );
      return;
    }
    setEditPinError(null);
    await handleRetryItem(item, {
      customerTin: check.normalized || '',
      customerName: editBuyerName.trim(),
    });
  };

  const handleBulkReplay = async () => {
    if (!isOnline) {
      showToast('Terminal is offline. Reconnect to replay queued invoices.', 'error');
      return;
    }
    const candidates = queueItems.filter((i) => i.status !== 'COMPLETED').slice(0, 50);
    if (candidates.length === 0) {
      showToast('No pending or failed eTIMS receipts need replay.', 'info');
      return;
    }

    setIsBulkReplaying(true);
    try {
      const token = await getBearerToken();
      if (!token) {
        let completed = 0;
        for (const cand of candidates) {
          const ok =
            cand.kind === 'credit_note' && cand.refundId
              ? await retryRefundCreditNote(cand.transactionId, cand.refundId)
              : await retryTransactionEtims(cand.transactionId);
          if (ok) completed += 1;
        }
        showToast(`Replayed ${candidates.length} receipt(s): ${completed} verified.`, 'info');
        await loadQueue(true);
        return;
      }

      const res = await bulkReplayTenantEtims(
        token,
        businessId,
        candidates.map((c) => ({ transactionId: c.transactionId, refundId: c.refundId }))
      );

      if (!res.success) {
        soundFx?.playError?.();
        showToast(res.error || 'Bulk eTIMS replay failed.', 'error');
      } else {
        for (const r of res.results) {
          if (r.afterValue) {
            applyServerPatchToPosState(
              {
                transactionId: r.transactionId,
                refundId: r.refundId,
                kind: r.kind,
              } as AdminEtimsOutboxItem,
              r.afterValue
            );
          }
        }
        const sum = res.summary;
        if (sum && sum.completedCount > 0) soundFx?.playSuccess?.();
        showToast(
          `Bulk replay finished: ${sum?.completedCount || 0} verified, ${sum?.pendingCount || 0} pending, ${sum?.failedCount || 0} failed.`,
          (sum?.failedCount || 0) > 0 ? 'warning' : 'success'
        );
      }
      await loadQueue(true);
    } finally {
      setIsBulkReplaying(false);
    }
  };

  const handleViewReceipt = (transactionId: string) => {
    const matched = transactions.find((t) => t.id === transactionId);
    if (!matched) {
      showToast('Receipt is stored on cloud archive; refresh register history to preview.', 'info');
      return;
    }
    setActiveReceipt(matched);
  };

  if (isDemoStore) {
    return (
      <div
        id="merchant-etims-retry-queue"
        ref={containerRef}
        className="pt-5 border-t border-slate-200 dark:border-slate-800"
      >
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-3 text-xs">
          <div>
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">
              Failed &amp; Pending eTIMS Retry Queue
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Demo sandbox accounts simulate eTIMS receipts locally and do not queue live KRA transmissions.
            </p>
          </div>
          <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
            Sandbox Only
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      id="merchant-etims-retry-queue"
      ref={containerRef}
      className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
    >
      {/* Header & Bulk Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              eTIMS Compliance &amp; Retry Queue
            </h4>
            {counts.attention > 0 ? (
              <span className="text-xs font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400">
                · {counts.attention} need attention
              </span>
            ) : (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                · All clear
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Inspect failed or pending KRA invoices, fix rejected Buyer KRA PINs, and replay blocked credit notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            id="btn-refresh-merchant-etims-queue"
            onClick={() => void loadQueue(false)}
            disabled={isLoading || isBulkReplaying}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {counts.attention > 0 && (
            <button
              type="button"
              id="btn-bulk-replay-merchant-etims"
              onClick={() => void handleBulkReplay()}
              disabled={isBulkReplaying || isLoading || !isOnline}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isBulkReplaying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                {isBulkReplaying
                  ? 'Replaying...'
                  : `Retry All (${Math.min(50, counts.attention)})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Needs Attention
          </div>
          <div
            className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
              counts.attention > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {counts.attention}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Failed Submissions
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {counts.failed}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Pending CU / Blocked CN
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {counts.pending + counts.waitingSale}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Unverified Value
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {currentLocation.currency} {counts.exposedKes.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {loadError && (
        <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>
            Cloud sync warning: {loadError} Showing terminal-cached receipts below.
          </span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'attention', label: 'Needs Attention', count: counts.attention },
              { id: 'FAILED', label: 'Failed', count: counts.failed },
              { id: 'PENDING', label: 'Pending CU', count: counts.pending },
              { id: 'WAITING_SALE', label: 'Blocked CN', count: counts.waitingSale },
              { id: 'COMPLETED', label: 'Verified', count: counts.completed },
              { id: 'all', label: 'All', count: counts.total },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] opacity-80">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Receipt #, Buyer PIN, error..."
            className="w-full min-h-[38px] pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-blue-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Outbox List */}
      {isLoading && !serverItems ? (
        <div className="py-10 text-center border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Loading eTIMS retry queue...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="py-8 px-4 text-center border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 space-y-1.5">
          <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {statusFilter === 'attention' && !searchTerm
              ? 'No Failed or Pending eTIMS Invoices'
              : 'No Matching Records'}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {statusFilter === 'attention' && !searchTerm
              ? 'Every receipt and credit note in this store is verified with KRA eTIMS.'
              : 'Try switching status tabs or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 overflow-hidden max-h-[480px] overflow-y-auto modal-scrollbar">
          {filteredItems.map((item) => {
            const badge = getStatusBadgeStyle(item.status);
            const isBusy = busyOutboxId === item.outboxId || isBulkReplaying;
            const isEditingPin = editingOutboxId === item.outboxId;
            const safeUrl = safeExternalHttpUrl(item.etimsUrl);

            return (
              <div key={item.outboxId} className="p-3.5 space-y-2.5">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  {/* Left Metadata */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold font-mono tracking-wide ${badge.borderClass} ${badge.textClass}`}
                      >
                        {item.status === 'COMPLETED' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : item.status === 'FAILED' ? (
                          <XCircle className="w-3 h-3" />
                        ) : item.status === 'PENDING' ? (
                          <Clock className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        <span>{badge.label}</span>
                      </span>

                      <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {item.kind === 'credit_note'
                          ? `${item.refundNumber || item.traderInvoiceNumber} (CN)`
                          : item.receiptNumber}
                      </span>

                      <span className="text-slate-300 dark:text-slate-600">·</span>

                      <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                        {currentLocation.currency} {item.amountKes.toFixed(2)}
                      </span>

                      {item.attemptCount > 0 && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {item.attemptCount} {item.attemptCount === 1 ? 'attempt' : 'attempts'}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {item.timestamp ? new Date(item.timestamp).toLocaleString() : '—'}
                      </span>
                      {item.cuInvoiceNumber && (
                        <span>· CU #{item.cuInvoiceNumber}</span>
                      )}
                      {item.customerTin ? (
                        <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                          · Buyer KRA PIN: {item.customerTin}
                          {item.customerName ? ` (${item.customerName})` : ''}
                        </span>
                      ) : item.customerName ? (
                        <span>· Customer: {item.customerName}</span>
                      ) : null}
                    </div>

                    {item.status !== 'COMPLETED' && (
                      <div className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 rounded-lg px-2.5 py-1.5 space-y-1">
                        <div>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {getErrorCategoryLabel(item.errorCategory)}
                          </span>
                          {item.lastError && (
                            <span className="text-slate-600 dark:text-slate-400">
                              {' '}
                              — {item.lastError}
                            </span>
                          )}
                        </div>
                        {/already\s*(been\s*)?used|already\s*exists/i.test(item.lastError || '') && (
                          <div className="text-[11px] font-medium text-blue-700 dark:text-blue-400">
                            This receipt number was already sent to DigiTax/KRA. Click Sync Status or Retry to fetch and verify the signed KRA receipt without re-billing.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {item.status !== 'COMPLETED' &&
                      item.status !== 'WAITING_SALE' &&
                      (item.digitaxId ||
                        item.cuInvoiceNumber !== undefined ||
                        /already\s*(been\s*)?used|already\s*exists/i.test(item.lastError || '')) && (
                        <button
                          type="button"
                          onClick={() => void handlePollItem(item)}
                          disabled={isBusy}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-800 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          <span>{item.status === 'PENDING' ? 'Poll CU' : 'Sync Status'}</span>
                        </button>
                      )}

                    {item.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => void handleRetryItem(item)}
                        disabled={isBusy}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        <span>Retry</span>
                      </button>
                    )}

                    {item.kind === 'sale' && item.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => handleOpenBuyerPinEditor(item)}
                        disabled={isBusy}
                        className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                          isEditingPin
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>{isEditingPin ? 'Close Editor' : 'Edit Buyer PIN'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleViewReceipt(item.transactionId)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Receipt</span>
                    </button>

                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap"
                      >
                        <span>KRA Verify</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Inline Buyer KRA PIN Fix Drawer */}
                {isEditingPin && (
                  <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/50 dark:bg-blue-950/30 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Fix Buyer KRA PIN &amp; Resubmit Tax Invoice
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Buyer KRA PIN (leave blank for B2C)
                        </label>
                        <input
                          type="text"
                          maxLength={11}
                          value={editBuyerPin}
                          onChange={(e) => {
                            setEditBuyerPin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                            setEditPinError(null);
                          }}
                          placeholder="e.g. P051234567X"
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono uppercase text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Buyer Legal / Company Name (Optional)
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={editBuyerName}
                          onChange={(e) => setEditBuyerName(e.target.value)}
                          placeholder="e.g. Savanna Logistics Ltd"
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-blue-600"
                        />
                      </div>
                    </div>

                    {editPinError && (
                      <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                        {editPinError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveAndRetryBuyerPin(item)}
                        disabled={isBusy}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        <span>Save &amp; Retry eTIMS</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOutboxId(null);
                          setEditPinError(null);
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium transition cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
