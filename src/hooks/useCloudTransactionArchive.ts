import { useState, useEffect, useCallback, useRef } from 'react';
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { Transaction } from '../types';
import { DateRange } from '../types/reporting';
import { usePos } from '../context/PosContext';
import { exportToCsv } from '../utils/reportCalculations';

export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function isDateRangeBeyondHotWindow(dateRange: DateRange): boolean {
  if (dateRange.preset === 'all' || dateRange.preset === 'last_5y') return true;
  if (dateRange.preset === 'today' || dateRange.preset === 'last_24h' || dateRange.preset === 'last_7d') {
    return false;
  }
  return dateRange.start.getTime() < Date.now() - SEVEN_DAYS_MS;
}

interface UseCloudTransactionArchiveParams {
  dateRange: DateRange;
  selectedLocationId: string;
  initialPageSize?: number;
}

export function useCloudTransactionArchive({
  dateRange,
  selectedLocationId,
  initialPageSize = 50,
}: UseCloudTransactionArchiveParams) {
  const {
    fetchTransactionsPage,
    streamTransactionsExport,
    currentBusiness,
    isDemoSession,
    showToast,
  } = usePos();

  const isCloudArchiveMode = !isDemoSession && isDateRangeBeyondHotWindow(dateRange);

  const [pageSize, setPageSize] = useState<number>(initialPageSize);
  const [cursorStack, setCursorStack] = useState<(QueryDocumentSnapshot<DocumentData> | null)[]>([null]);
  const [pageIndex, setPageIndex] = useState<number>(0);
  const [nextCursor, setNextCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [items, setItems] = useState<Transaction[]>([]);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgressCount, setExportProgressCount] = useState<number | null>(null);

  const requestEpochRef = useRef<number>(0);
  const exportAbortRef = useRef<AbortController | null>(null);

  const startMs = dateRange.start.getTime();
  const endMs = dateRange.end.getTime();
  const startIso = dateRange.preset === 'all' ? undefined : dateRange.start.toISOString();
  const endIso = dateRange.preset === 'all' ? undefined : dateRange.end.toISOString();

  // Reset pagination cursor stack when scope or page size changes
  useEffect(() => {
    setCursorStack([null]);
    setPageIndex(0);
    setNextCursor(null);
    setError(null);
  }, [isCloudArchiveMode, startMs, endMs, dateRange.preset, selectedLocationId, pageSize]);

  // Abort any running CSV export on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

  // Fetch current cursor page whenever cursor/pageIndex/scope/retry changes
  useEffect(() => {
    if (!isCloudArchiveMode) {
      setItems([]);
      setHasMore(false);
      setIsLoading(false);
      setError(null);
      return;
    }

    const epoch = ++requestEpochRef.current;
    const cursor = cursorStack[pageIndex] ?? null;

    setIsLoading(true);
    setError(null);

    fetchTransactionsPage({
      locationId: selectedLocationId,
      startIso,
      endIso,
      pageSize,
      cursor,
    })
      .then((res) => {
        if (epoch !== requestEpochRef.current) return;
        setItems(res.items);
        setHasMore(res.hasMore);
        setNextCursor(res.lastDoc);
      })
      .catch((err) => {
        if (epoch !== requestEpochRef.current) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to fetch cloud transaction page. Please retry.';
        setError(message);
      })
      .finally(() => {
        if (epoch === requestEpochRef.current) {
          setIsLoading(false);
        }
      });
  }, [
    isCloudArchiveMode,
    cursorStack,
    pageIndex,
    selectedLocationId,
    startIso,
    endIso,
    pageSize,
    retryNonce,
    fetchTransactionsPage,
  ]);

  const goFirst = useCallback(() => {
    if (isLoading || pageIndex === 0) return;
    setPageIndex(0);
  }, [isLoading, pageIndex]);

  const goPrev = useCallback(() => {
    if (isLoading || pageIndex <= 0) return;
    setPageIndex((p) => Math.max(0, p - 1));
  }, [isLoading, pageIndex]);

  const goNext = useCallback(() => {
    if (isLoading || !hasMore || !nextCursor) return;
    setCursorStack((prev) => {
      const updated = prev.slice(0, pageIndex + 1);
      updated.push(nextCursor);
      return updated;
    });
    setPageIndex((p) => p + 1);
  }, [isLoading, hasMore, nextCursor, pageIndex]);

  const retry = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  const updatePageSize = useCallback((nextSize: number) => {
    setPageSize(nextSize);
  }, []);

  const cancelFullRangeExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const exportFullRangeCsv = useCallback(async () => {
    if (isExporting) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsExporting(true);
    setExportProgressCount(0);

    try {
      const currency = currentBusiness?.currency || 'KES';
      const exported = await streamTransactionsExport({
        startIso,
        endIso,
        locationId: selectedLocationId,
        maxExportDocs: 25000,
        signal: controller.signal,
        onProgress: (count) => setExportProgressCount(count),
      });

      if (controller.signal.aborted) {
        showToast('Cloud archive CSV export cancelled.', 'info');
        return;
      }

      if (exported.length === 0) {
        showToast('No cloud receipts matched this timeframe for export.', 'info');
        return;
      }

      const headers = [
        'Receipt #',
        'Date / Time (ISO)',
        'Branch',
        'Cashier',
        'Items',
        'Payment Method',
        'M-Pesa Code',
        `Subtotal (${currency})`,
        `Discount (${currency})`,
        `Tax / VAT (${currency})`,
        `Total (${currency})`,
        'Status',
        'KRA eTIMS Receipt #',
      ];

      const rows = exported.map((tx) => [
        tx.receiptNumber,
        tx.timestamp,
        tx.locationName,
        tx.cashierName,
        tx.items.map((it) => `${it.quantity}x ${it.productName}`).join('; '),
        tx.paymentMethod.toUpperCase(),
        tx.paymentDetails?.mpesaCode || '',
        tx.subtotal.toFixed(2),
        (tx.discountAmount ?? 0).toFixed(2),
        (tx.taxAmount ?? 0).toFixed(2),
        tx.total.toFixed(2),
        tx.status.toUpperCase(),
        tx.etimsData?.receiptNumber || tx.etimsData?.cuInvoiceNumber || '',
      ]);

      const bizSlug = (currentBusiness?.name || 'sokopos')
        .replace(/[^a-z0-9]/gi, '_')
        .toLowerCase();
      exportToCsv(`${bizSlug}_kra_archive_${Date.now()}`, headers, rows);

      const capNote =
        exported.length >= 25000 ? ' (reached 25,000-receipt export batch limit)' : '';
      showToast(
        `Exported ${exported.length.toLocaleString()} receipts to CSV${capNote}.`,
        'success'
      );
    } catch (err) {
      if (controller.signal.aborted) {
        showToast('Cloud archive CSV export cancelled.', 'info');
      } else {
        showToast(
          err instanceof Error ? err.message : 'Failed to stream cloud archive CSV.',
          'error'
        );
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      setIsExporting(false);
      setExportProgressCount(null);
    }
  }, [
    isExporting,
    currentBusiness,
    streamTransactionsExport,
    startIso,
    endIso,
    selectedLocationId,
    showToast,
  ]);

  return {
    isCloudArchiveMode,
    items,
    pageNumber: pageIndex + 1,
    pageSize,
    setPageSize: updatePageSize,
    hasPrev: pageIndex > 0,
    hasNext: hasMore,
    isLoading,
    error,
    goFirst,
    goPrev,
    goNext,
    retry,
    isExporting,
    exportProgressCount,
    exportFullRangeCsv,
    cancelFullRangeExport,
  };
}
