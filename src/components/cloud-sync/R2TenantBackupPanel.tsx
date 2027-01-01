import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Upload,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { isDemoBusinessId } from '../../lib/firestoreService';
import {
  computeSafeMergeDiff,
  deleteTenantR2Snapshot,
  downloadTenantSnapshotFile,
  fetchTenantR2Snapshot,
  listTenantR2Snapshots,
  parseAndValidateLocalSnapshotFile,
  verifyTenantSnapshotChecksum,
} from '../../lib/tenantSnapshotService';
import type {
  TenantR2SnapshotArchive,
  TenantR2SnapshotSummary,
  TenantSnapshotMergeDiff,
} from '../../types/storage';
import { ModalOverlay } from '../common/MotionPrimitives';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatTriggerLabel(trigger: TenantR2SnapshotSummary['trigger']): string {
  if (trigger === 'shift_close') return 'Shift close';
  if (trigger === 'pre_restore') return 'Pre-restore safety';
  return 'Manual';
}

interface PendingRestoreState {
  summary: TenantR2SnapshotSummary;
  archive: TenantR2SnapshotArchive;
  diff: TenantSnapshotMergeDiff;
  checksumOk: boolean;
}

export const R2TenantBackupPanel: React.FC = () => {
  const {
    currentBusiness,
    currentUser,
    isSuperAdmin,
    isDemoSession,
    isOnline,
    showToast,
    getCurrentTenantSnapshotData,
    createTenantCloudSnapshot,
    restoreTenantCloudSnapshotMerge,
  } = usePos();

  const businessId = currentBusiness?.id || '';
  const isDemo = Boolean(isDemoSession || !businessId || isDemoBusinessId(businessId));
  const isPlatformOps = Boolean(isSuperAdmin && !isDemoSession);
  const isOwnerOrAdmin = Boolean(
    isPlatformOps ||
      currentUser?.role === 'business_owner' ||
      (currentUser?.email &&
        currentBusiness?.ownerEmail &&
        currentUser.email.trim().toLowerCase() === currentBusiness.ownerEmail.trim().toLowerCase())
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [snapshots, setSnapshots] = useState<TenantR2SnapshotSummary[]>([]);
  const [isConfigured, setIsConfigured] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [busySnapshotId, setBusySnapshotId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [verifyStates, setVerifyStates] = useState<
    Record<string, { ok: boolean; checkedAt: string; message: string }>
  >({});
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [lastRestoreResult, setLastRestoreResult] = useState<{
    sourceId: string;
    preRestoreSnapshotId?: string;
    totalToAdd: number;
    totalKeptExisting: number;
    completedAt: string;
  } | null>(null);

  const refreshList = useCallback(async () => {
    if (isDemo || !isOwnerOrAdmin || !isOnline) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await listTenantR2Snapshots(businessId);
      setIsConfigured(res.configured);
      if (res.ok) {
        setSnapshots(res.snapshots);
      } else if (res.error) {
        setLoadError(res.error);
      }
    } finally {
      setIsLoading(false);
    }
  }, [businessId, isDemo, isOwnerOrAdmin, isOnline]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const handleCreateBackup = async () => {
    if (isCreating || !isPlatformOps || isDemo) return;
    setIsCreating(true);
    try {
      const res = await createTenantCloudSnapshot('manual');
      if (res.ok && res.summary) {
        setSnapshots((prev) =>
          [res.summary!, ...prev.filter((s) => s.id !== res.summary!.id)].slice(0, 20)
        );
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleVerify = async (summary: TenantR2SnapshotSummary) => {
    if (!isPlatformOps) return;
    setBusySnapshotId(summary.id);
    try {
      const res = await fetchTenantR2Snapshot(businessId, summary.id);
      if (!res.ok || !res.archive) {
        showToast(res.error || 'Could not download snapshot to verify.', 'error');
        return;
      }
      const check = await verifyTenantSnapshotChecksum(res.archive);
      setVerifyStates((prev) => ({
        ...prev,
        [summary.id]: {
          ok: check.ok,
          checkedAt: new Date().toLocaleTimeString(),
          message: check.ok
            ? `SHA-256 verified (${check.computedSha256.slice(0, 10)}...)`
            : `Checksum mismatch (${check.computedSha256.slice(0, 10)}...)`,
        },
      }));
      showToast(
        check.ok
          ? 'Cloud backup checksum verified cleanly.'
          : 'Cloud backup checksum mismatch — avoid restoring this file.',
        check.ok ? 'success' : 'error'
      );
    } finally {
      setBusySnapshotId(null);
    }
  };

  const handleDownload = async (summary: TenantR2SnapshotSummary) => {
    if (!isOwnerOrAdmin) return;
    setBusySnapshotId(summary.id);
    try {
      const res = await fetchTenantR2Snapshot(businessId, summary.id);
      if (!res.ok || !res.archive) {
        showToast(res.error || 'Could not download cloud backup.', 'error');
        return;
      }
      const fileName = downloadTenantSnapshotFile(res.archive);
      showToast(`Downloaded ${fileName}`, 'success');
    } finally {
      setBusySnapshotId(null);
    }
  };

  const handlePrepareRestore = async (summary: TenantR2SnapshotSummary) => {
    if (!isPlatformOps) return;
    setBusySnapshotId(summary.id);
    try {
      const res = await fetchTenantR2Snapshot(businessId, summary.id);
      if (!res.ok || !res.archive) {
        showToast(res.error || 'Could not load snapshot for restore preview.', 'error');
        return;
      }
      const check = await verifyTenantSnapshotChecksum(res.archive);
      const currentData = getCurrentTenantSnapshotData();
      const diff = computeSafeMergeDiff(currentData, res.archive.data);
      setPendingRestore({
        summary,
        archive: res.archive,
        diff,
        checksumOk: check.ok,
      });
    } finally {
      setBusySnapshotId(null);
    }
  };

  const handleLocalFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!isPlatformOps) {
      event.target.value = '';
      return;
    }
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusySnapshotId('local_file');
    try {
      const parsed = await parseAndValidateLocalSnapshotFile(file, businessId);
      if (!parsed.ok || !parsed.archive) {
        showToast(parsed.error || 'Could not load backup file.', 'error');
        return;
      }
      const currentData = getCurrentTenantSnapshotData();
      const diff = computeSafeMergeDiff(currentData, parsed.archive.data);
      const syntheticSummary: TenantR2SnapshotSummary = {
        version: 1,
        id: parsed.archive.id,
        businessId: parsed.archive.businessId,
        businessName: parsed.archive.businessName,
        createdAt: parsed.archive.createdAt,
        createdByEmail: parsed.archive.createdByEmail,
        createdByName: parsed.archive.createdByName || 'Offline file',
        trigger: parsed.archive.trigger,
        salesWindowDays: parsed.archive.salesWindowDays,
        byteSize: file.size,
        sha256: parsed.archive.sha256,
        counts: parsed.archive.counts,
        r2ObjectKey: 'local-file-upload',
      };
      setPendingRestore({
        summary: syntheticSummary,
        archive: parsed.archive,
        diff,
        checksumOk: Boolean(parsed.checksumOk),
      });
    } finally {
      setBusySnapshotId(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!isPlatformOps || !pendingRestore || isRestoring) return;
    setIsRestoring(true);
    try {
      const res = await restoreTenantCloudSnapshotMerge(pendingRestore.archive);
      if (res.ok && res.diff) {
        setLastRestoreResult({
          sourceId: pendingRestore.summary.id,
          preRestoreSnapshotId: res.preRestoreSnapshotId,
          totalToAdd: res.diff.totalToAdd,
          totalKeptExisting: res.diff.totalKeptExisting,
          completedAt: new Date().toLocaleTimeString(),
        });
        setPendingRestore(null);
        void refreshList();
      } else {
        showToast(res.error || 'Restore failed safely without changing store data.', 'error');
      }
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDelete = async (summary: TenantR2SnapshotSummary) => {
    if (!isPlatformOps) return;
    if (confirmDeleteId !== summary.id) {
      setConfirmDeleteId(summary.id);
      return;
    }
    setConfirmDeleteId(null);
    setBusySnapshotId(summary.id);
    try {
      const res = await deleteTenantR2Snapshot(businessId, summary.id);
      if (res.ok) {
        setSnapshots((prev) => prev.filter((item) => item.id !== summary.id));
        showToast('Cloud backup deleted from R2.', 'success');
      } else {
        showToast(res.error || 'Could not delete cloud backup.', 'error');
      }
    } finally {
      setBusySnapshotId(null);
    }
  };

  const diffRows = pendingRestore
    ? [
        { label: 'Products / SKUs', data: pendingRestore.diff.products },
        { label: 'Categories', data: pendingRestore.diff.categories },
        { label: 'Branches / Locations', data: pendingRestore.diff.locations },
        { label: 'Customers', data: pendingRestore.diff.customers },
        { label: 'Suppliers', data: pendingRestore.diff.suppliers },
        { label: 'Sales (90-day window)', data: pendingRestore.diff.transactions },
        { label: 'Shifts', data: pendingRestore.diff.shifts },
        { label: 'Staff metadata (no PINs)', data: pendingRestore.diff.systemUsers },
        { label: 'BI Rollups & Targets', data: {
          toAdd:
            pendingRestore.diff.biRollups.toAdd +
            pendingRestore.diff.biTargets.toAdd +
            pendingRestore.diff.biSavedViews.toAdd,
          keptExisting:
            pendingRestore.diff.biRollups.keptExisting +
            pendingRestore.diff.biTargets.keptExisting +
            pendingRestore.diff.biSavedViews.keptExisting,
          incomingTotal:
            pendingRestore.diff.biRollups.incomingTotal +
            pendingRestore.diff.biTargets.incomingTotal +
            pendingRestore.diff.biSavedViews.incomingTotal,
        }},
      ]
    : [];

  return (
    <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isPlatformOps
                ? 'Off-Google Cloud Backups (Cloudflare R2)'
                : 'Off-Site Cloud Backups'}
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {snapshots.length} / 20 Retained
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isPlatformOps
              ? 'Full catalog, customers, suppliers, shifts, and last 90 days of sales stored outside Google. Automatic backup runs on every shift close. PINs and API keys are never stored.'
              : 'Your catalog, customers, suppliers, shifts, and recent sales are backed up automatically in secure off-site storage on every shift close. PINs and keys are never included.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isPlatformOps && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleLocalFileSelected(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isDemo || !isOnline || busySnapshotId === 'local_file'}
                className="px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <Upload className="w-3.5 h-3.5" />
                Import File
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void refreshList()}
            disabled={isLoading || isDemo || !isOwnerOrAdmin || !isOnline}
            className="px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {isPlatformOps && (
            <button
              type="button"
              onClick={() => void handleCreateBackup()}
              disabled={isCreating || isDemo || !isOnline || !isConfigured}
              className="px-3.5 py-1.5 min-h-[36px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {isCreating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {isCreating ? 'Backing up...' : 'Create Cloud Backup'}
            </button>
          )}
        </div>
      </div>

      {lastRestoreResult && (
        <div className="px-4 sm:px-5 py-3 border-b border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/75 dark:bg-emerald-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-emerald-950 dark:text-emerald-100">
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold">
                Safe-merge restore finished at {lastRestoreResult.completedAt}: added{' '}
                {lastRestoreResult.totalToAdd.toLocaleString()} missing record(s), kept{' '}
                {lastRestoreResult.totalKeptExisting.toLocaleString()} existing record(s).
              </p>
              {lastRestoreResult.preRestoreSnapshotId && (
                <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 mt-0.5 break-all">
                  Safety backup: {lastRestoreResult.preRestoreSnapshotId}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {lastRestoreResult.preRestoreSnapshotId && (
              <button
                type="button"
                onClick={() => {
                  const found = snapshots.find((s) => s.id === lastRestoreResult.preRestoreSnapshotId);
                  if (found) {
                    void handleDownload(found);
                  } else {
                    void fetchTenantR2Snapshot(businessId, lastRestoreResult.preRestoreSnapshotId!).then((res) => {
                      if (res.ok && res.archive) {
                        const name = downloadTenantSnapshotFile(res.archive);
                        showToast(`Downloaded ${name}`, 'success');
                      } else {
                        showToast('Could not download safety backup right now.', 'error');
                      }
                    });
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 hover:bg-emerald-50 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Safety Copy
              </button>
            )}
            <button
              type="button"
              onClick={() => setLastRestoreResult(null)}
              className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 cursor-pointer"
              aria-label="Dismiss restore summary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {isDemo ? (
        <div className="px-4 sm:px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Off-site cloud backups are available for live signed-in stores. Use Download Backup (.json) while exploring Test Mode.
        </div>
      ) : !isOwnerOrAdmin ? (
        <div className="px-4 sm:px-5 py-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/30">
          <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            Automatic shift-close backups run in the background. Viewing and downloading cloud backups are restricted to the business owner.
          </span>
        </div>
      ) : !isConfigured ? (
        <div className="px-4 sm:px-5 py-4 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {isPlatformOps
              ? 'Cloudflare R2 storage is not configured on the server yet. Local OPFS snapshots and JSON export remain available.'
              : 'Off-site cloud backup is temporarily unavailable. Device backups and Download Backup (.json) remain available.'}
          </span>
        </div>
      ) : loadError ? (
        <div className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/30">
          <span className="truncate">{isPlatformOps ? loadError : 'Could not load cloud backups right now.'}</span>
          <button
            type="button"
            onClick={() => void refreshList()}
            className="font-semibold underline shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : isLoading && snapshots.length === 0 ? (
        <div className="px-4 sm:px-5 py-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>
            {isPlatformOps
              ? 'Loading cloud backups from Cloudflare R2...'
              : 'Loading off-site cloud backups...'}
          </span>
        </div>
      ) : snapshots.length === 0 ? (
        <div className="px-4 sm:px-5 py-8 text-center">
          <CloudUpload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {isPlatformOps ? 'No Off-Google Cloud Backups Yet' : 'No Cloud Backups Yet'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isPlatformOps
              ? 'Click Create Cloud Backup above to store a full verified snapshot in Cloudflare R2, or close a shift to trigger one automatically.'
              : 'Your first off-site backup will appear here automatically after you close a shift.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {snapshots.map((snap) => {
            const isBusy = busySnapshotId === snap.id;
            const verify = verifyStates[snap.id];
            return (
              <div
                key={snap.id}
                className="px-4 sm:px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white break-all">
                      {isPlatformOps
                        ? snap.id
                        : `Backup · ${new Date(snap.createdAt).toLocaleDateString()}`}
                    </span>
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      · {formatTriggerLabel(snap.trigger)}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      · {new Date(snap.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>{formatBytes(snap.byteSize)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {snap.counts.products} items / {snap.counts.transactions} sales /{' '}
                      {snap.counts.customers} customers / {snap.counts.shifts} shifts
                    </span>
                    {isPlatformOps && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>SHA-256: {snap.sha256.slice(0, 12)}...</span>
                      </>
                    )}
                  </div>
                  {isPlatformOps && verify && (
                    <p
                      className={`text-[11px] font-mono ${
                        verify.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {verify.message} · checked {verify.checkedAt}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isPlatformOps && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleVerify(snap)}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      Verify
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDownload(snap)}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                  {isPlatformOps && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy || !isOnline}
                        onClick={() => void handlePrepareRestore(snap)}
                        className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-semibold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        Restore
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(snap)}
                        className={`px-2.5 py-1.5 min-h-[34px] rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                          confirmDeleteId === snap.id
                            ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                            : 'border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {confirmDeleteId === snap.id ? 'Confirm?' : 'Delete'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Safe-Merge Restore Confirmation Modal (Super Admin only) */}
      <ModalOverlay
        isOpen={isPlatformOps && Boolean(pendingRestore)}
        onBackdropClick={() => {
          if (!isRestoring) setPendingRestore(null);
        }}
      >
        {pendingRestore && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-lg w-full overflow-hidden my-4">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Confirm Safe-Merge Restore
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  {pendingRestore.summary.id} · {new Date(pendingRestore.summary.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setPendingRestore(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                aria-label="Close restore preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                  pendingRestore.checksumOk
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : 'border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                }`}
              >
                {pendingRestore.checksumOk ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold">
                    {pendingRestore.checksumOk
                      ? 'SHA-256 integrity verified.'
                      : 'Checksum mismatch detected.'}
                  </p>
                  <p className="mt-0.5 opacity-90">
                    An automatic pre-restore safety backup of your current store will be saved to R2 first. Only missing records are added; existing records are never overwritten or deleted.
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 text-left">
                    <tr>
                      <th className="px-3.5 py-2 font-semibold">Collection</th>
                      <th className="px-3.5 py-2 font-semibold text-right">To add</th>
                      <th className="px-3.5 py-2 font-semibold text-right">Kept existing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {diffRows.map((row) => (
                      <tr key={row.label}>
                        <td className="px-3.5 py-2 font-sans text-slate-700 dark:text-slate-300">
                          {row.label}
                        </td>
                        <td
                          className={`px-3.5 py-2 text-right font-semibold ${
                            row.data.toAdd > 0
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-slate-400'
                          }`}
                        >
                          +{row.data.toAdd.toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2 text-right text-slate-500 dark:text-slate-400">
                          {row.data.keptExisting.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Staff PINs, passwords, and API keys are never stored in snapshots. Restored missing staff accounts must have a new PIN assigned before sign-in.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setPendingRestore(null)}
                className="px-3.5 py-2 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRestoring || !pendingRestore.checksumOk}
                onClick={() => void handleConfirmRestore()}
                className="px-4 py-2 min-h-[38px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isRestoring ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                {isRestoring
                  ? 'Saving safety backup & restoring...'
                  : `Restore ${pendingRestore.diff.totalToAdd.toLocaleString()} Missing Records`}
              </button>
            </div>
          </div>
        )}
      </ModalOverlay>
    </section>
  );
};
