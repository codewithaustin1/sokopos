import crypto from 'crypto';
import {
  Business,
  ShiftSession,
  ShiftSummaryDispatch,
  ShiftSummarySnapshot,
} from '../types';
import { formatShiftSummaryWhatsAppText } from '../utils/shiftSummaryFormatter';
import {
  commitCloudWrite,
  getCloudDocWithMeta,
  listCloudDocs,
  queryCloudDocs,
  tryAcquireOrRenewCloudLease,
} from './cloudStateStore';

function fmtMoney(currency: string, n: number | undefined): string {
  return `${currency} ${Number(n || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildShiftSummaryEmailPayload(params: {
  snapshot: ShiftSummarySnapshot;
  currency: string;
  dispatchType: 'shift_close' | 'daily_eod';
}) {
  const { snapshot, currency, dispatchType } = params;
  const isDaily = dispatchType === 'daily_eod';
  const subject = isDaily
    ? `Daily EOD Summary (${snapshot.dateKey}) — ${snapshot.businessName} (${snapshot.locationName})`
    : `Shift #${snapshot.shiftNumber || 'Close'} Z-Report — ${snapshot.businessName} (${snapshot.locationName})`;

  const variance = Number(snapshot.cashVariance ?? 0);
  const varianceColor =
    Math.abs(variance) < 0.01 ? '#047857' : variance < 0 ? '#dc2626' : '#1d4ed8';
  const varianceText =
    Math.abs(variance) < 0.01
      ? 'Balanced (0.00)'
      : `${variance > 0 ? '+' : ''}${fmtMoney(currency, variance)}`;

  const topItemsRows =
    snapshot.topItems && snapshot.topItems.length > 0
      ? `
        <h3 style="margin:20px 0 8px;font-size:13px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Top Selling Items</h3>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="border-bottom:1px solid #e2e8f0;color:#64748b;text-align:left;">
              <th style="padding:6px 0;">Product</th>
              <th style="padding:6px 0;text-align:right;">Qty</th>
              <th style="padding:6px 0;text-align:right;">Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${snapshot.topItems
              .slice(0, 5)
              .map(
                (item) => `
                  <tr style="border-bottom:1px solid #f1f5f9;">
                    <td style="padding:6px 0;color:#0f172a;">${escapeHtml(item.productName)}</td>
                    <td style="padding:6px 0;text-align:right;font-family:monospace;">${item.quantity}</td>
                    <td style="padding:6px 0;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(fmtMoney(currency, item.revenue))}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      `
      : '';

  const opsRows =
    (snapshot.grnCount || 0) > 0 || (snapshot.stocktakeCount || 0) > 0
      ? `
        <div style="margin-top:16px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:13px;">
          <div style="font-weight:700;color:#0f172a;margin-bottom:6px;">Back-Office Inventory Operations</div>
          ${
            (snapshot.grnCount || 0) > 0
              ? `<div style="color:#334155;">GRN Deliveries Received: <strong>${snapshot.grnCount}</strong> (${escapeHtml(fmtMoney(currency, snapshot.grnTotalCost))})</div>`
              : ''
          }
          ${
            (snapshot.stocktakeCount || 0) > 0
              ? `<div style="color:#334155;">Approved Stocktake Audits: <strong>${snapshot.stocktakeCount}</strong> (Net Variance: ${Number(snapshot.stocktakeVarianceValue || 0) >= 0 ? '+' : ''}${escapeHtml(fmtMoney(currency, snapshot.stocktakeVarianceValue))})</div>`
              : ''
          }
        </div>
      `
      : '';

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;color:#0f172a;">
      <div style="border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:16px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#2563eb;">
          ${isDaily ? 'Automated End-of-Day Report' : 'Shift Reconciliation Z-Report'}
        </div>
        <h1 style="margin:4px 0 2px;font-size:20px;font-weight:800;color:#0f172a;">
          ${escapeHtml(snapshot.businessName)}
        </h1>
        <div style="font-size:13px;color:#475569;">
          ${escapeHtml(snapshot.locationName)} · ${escapeHtml(snapshot.dateKey)}
          ${snapshot.shiftNumber ? ` · Shift #${escapeHtml(snapshot.shiftNumber)}` : ''}
          ${snapshot.cashierName ? ` · Cashier: ${escapeHtml(snapshot.cashierName)}` : ''}
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
        <tr>
          <td style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:50%;">
            <div style="font-size:11px;color:#64748b;font-weight:600;">GROSS TURNOVER</div>
            <div style="font-size:20px;font-weight:800;font-family:monospace;color:#0f172a;margin-top:2px;">
              ${escapeHtml(fmtMoney(currency, snapshot.totalSales))}
            </div>
            <div style="font-size:12px;color:#475569;">${snapshot.transactionCount} completed orders</div>
          </td>
          <td style="width:10px;"></td>
          <td style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:50%;">
            <div style="font-size:11px;color:#64748b;font-weight:600;">CASH VARIANCE</div>
            <div style="font-size:20px;font-weight:800;font-family:monospace;color:${varianceColor};margin-top:2px;">
              ${escapeHtml(varianceText)}
            </div>
            <div style="font-size:12px;color:#475569;">Expected ${escapeHtml(fmtMoney(currency, snapshot.expectedCash))}</div>
          </td>
        </tr>
      </table>

      <h3 style="margin:0 0 8px;font-size:13px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Tender Breakdown</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:6px 0;color:#475569;">Cash Counter Sales</td>
          <td style="padding:6px 0;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(fmtMoney(currency, snapshot.cashSales))}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:6px 0;color:#475569;">M-Pesa Mobile Money</td>
          <td style="padding:6px 0;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(fmtMoney(currency, snapshot.mpesaSales))}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:6px 0;color:#475569;">Card Terminal</td>
          <td style="padding:6px 0;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(fmtMoney(currency, snapshot.cardSales))}</td>
        </tr>
        ${
          (snapshot.storeCreditSales || 0) > 0
            ? `<tr style="border-bottom:1px solid #f1f5f9;"><td style="padding:6px 0;color:#475569;">Store Credit</td><td style="padding:6px 0;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(fmtMoney(currency, snapshot.storeCreditSales))}</td></tr>`
            : ''
        }
      </table>

      <h3 style="margin:0 0 8px;font-size:13px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Cash Drawer Reconciliation</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:5px 0;color:#475569;">Opening Float</td>
          <td style="padding:5px 0;text-align:right;font-family:monospace;">${escapeHtml(fmtMoney(currency, snapshot.openingFloat))}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:5px 0;color:#475569;">(-) Cash Refunds</td>
          <td style="padding:5px 0;text-align:right;font-family:monospace;">-${escapeHtml(fmtMoney(currency, snapshot.cashRefunds))}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:5px 0;color:#475569;">(-) Safe Cash Drops</td>
          <td style="padding:5px 0;text-align:right;font-family:monospace;">-${escapeHtml(fmtMoney(currency, snapshot.totalDrops))}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:5px 0;color:#475569;">(-) Petty Cash Expenses</td>
          <td style="padding:5px 0;text-align:right;font-family:monospace;">-${escapeHtml(fmtMoney(currency, snapshot.totalExpenses))}</td>
        </tr>
        <tr style="border-bottom:1px solid #e2e8f0;font-weight:700;">
          <td style="padding:6px 0;color:#0f172a;">Expected Drawer Cash</td>
          <td style="padding:6px 0;text-align:right;font-family:monospace;">${escapeHtml(fmtMoney(currency, snapshot.expectedCash))}</td>
        </tr>
        ${
          snapshot.countedCash !== undefined
            ? `<tr style="font-weight:700;"><td style="padding:6px 0;color:#0f172a;">Actual Counted Cash</td><td style="padding:6px 0;text-align:right;font-family:monospace;">${escapeHtml(fmtMoney(currency, snapshot.countedCash))}</td></tr>`
            : ''
        }
      </table>

      ${opsRows}
      ${topItemsRows}

      <p style="margin:20px 0 0;font-size:11px;color:#64748b;border-top:1px solid #f1f5f9;padding-top:12px;">
        Generated automatically by SokoPoS Retail Operations.
      </p>
    </div>
  `;

  const text = formatShiftSummaryWhatsAppText(snapshot, currency, isDaily).replace(/\*/g, '');
  return { subject, html, text };
}

export async function dispatchShiftSummaryEmailServer(params: {
  businessId: string;
  locationId: string;
  locationName: string;
  dispatchId: string;
  dispatchType: 'shift_close' | 'daily_eod';
  dateKey: string;
  shiftId?: string;
  shiftNumber?: string;
  recipients: string[];
  currency: string;
  snapshot: ShiftSummarySnapshot;
  dispatchedByName?: string;
  idempotentPreconditionExistsFalse?: boolean;
  fallbackBearerToken?: string;
}): Promise<{
  ok: boolean;
  status: number;
  dispatch: ShiftSummaryDispatch;
  whatsappText: string;
  error?: string;
}> {
  const cleanRecipients = Array.from(
    new Set(
      (params.recipients || [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  ).slice(0, 10);

  const whatsappText = formatShiftSummaryWhatsAppText(
    params.snapshot,
    params.currency,
    params.dispatchType === 'daily_eod'
  );

  const nowIso = new Date().toISOString();
  const { subject, html, text } = buildShiftSummaryEmailPayload({
    snapshot: params.snapshot,
    currency: params.currency,
    dispatchType: params.dispatchType,
  });

  if (cleanRecipients.length === 0) {
    const skippedDispatch: ShiftSummaryDispatch = {
      id: params.dispatchId,
      businessId: params.businessId,
      locationId: params.locationId,
      locationName: params.locationName,
      dispatchType: params.dispatchType,
      dateKey: params.dateKey,
      ...(params.shiftId ? { shiftId: params.shiftId } : {}),
      ...(params.shiftNumber ? { shiftNumber: params.shiftNumber } : {}),
      channel: 'email',
      recipients: [],
      status: 'skipped',
      subject,
      summarySnapshot: params.snapshot,
      errorMessage: 'No valid recipient email addresses configured.',
      dispatchedAt: nowIso,
      ...(params.dispatchedByName ? { dispatchedByName: params.dispatchedByName } : {}),
    };
    return {
      ok: false,
      status: 400,
      dispatch: skippedDispatch,
      whatsappText,
      error: 'No valid recipient email addresses configured for shift summaries.',
    };
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const isResendConfigured = Boolean(resendApiKey && resendApiKey !== 'MY_RESEND_API_KEY');
  let providerMessageId: string | undefined;
  let deliveryStatus: 'sent' | 'failed' = 'failed';
  let errorMessage: string | undefined;

  if (!isResendConfigured) {
    errorMessage = 'RESEND_API_KEY is not configured on the server.';
  } else {
    const fromEmail =
      (process.env.RESEND_FROM_EMAIL || '').trim() || 'SokoPoS <onboarding@resend.dev>';
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: cleanRecipients,
          subject,
          html,
          text,
          headers: {
            'X-Entity-Ref-ID': crypto.randomUUID(),
          },
        }),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok) {
        deliveryStatus = 'sent';
        providerMessageId = json?.id ? String(json.id) : undefined;
      } else {
        errorMessage = json?.message || `Resend returned HTTP ${resp.status}`;
      }
    } catch (err: any) {
      errorMessage = err?.message || 'Resend network request failed.';
    }
  }

  const dispatchRecord: ShiftSummaryDispatch = {
    id: params.dispatchId,
    businessId: params.businessId,
    locationId: params.locationId,
    locationName: params.locationName,
    dispatchType: params.dispatchType,
    dateKey: params.dateKey,
    ...(params.shiftId ? { shiftId: params.shiftId } : {}),
    ...(params.shiftNumber ? { shiftNumber: params.shiftNumber } : {}),
    channel: 'email',
    recipients: cleanRecipients,
    status: deliveryStatus,
    subject,
    summarySnapshot: params.snapshot,
    ...(providerMessageId ? { providerMessageId } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    dispatchedAt: nowIso,
    ...(params.dispatchedByName ? { dispatchedByName: params.dispatchedByName } : {}),
  };

  await commitCloudWrite(
    {
      collection: 'shift_summary_dispatches',
      docId: params.dispatchId,
      data: dispatchRecord,
      ...(params.idempotentPreconditionExistsFalse
        ? { precondition: { exists: false } }
        : {}),
    },
    params.fallbackBearerToken
  ).catch(() => {});

  return {
    ok: deliveryStatus === 'sent',
    status: deliveryStatus === 'sent' ? 200 : isResendConfigured ? 502 : 503,
    dispatch: dispatchRecord,
    whatsappText,
    ...(errorMessage ? { error: errorMessage } : {}),
  };
}

function getLocalHourAndDateKey(now: Date, timeZone: string): { hour: number; dateKey: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const h = Number(get('hour') || '0') % 24;
    return { hour: h, dateKey: `${y}-${m}-${d}` };
  } catch {
    return {
      hour: now.getUTCHours(),
      dateKey: now.toISOString().slice(0, 10),
    };
  }
}

export class DailyShiftSummaryScheduler {
  private readonly holderId = `eod-${crypto.randomUUID()}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 5 * 60 * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
      if (!resendApiKey || resendApiKey === 'MY_RESEND_API_KEY') {
        return;
      }

      const lease = await tryAcquireOrRenewCloudLease({
        leaseId: 'daily_shift_summary_dispatcher',
        holderId: this.holderId,
        ttlMs: 120_000,
      });
      if (!lease.acquired) return;

      const businesses = await listCloudDocs('businesses', 200).catch(() => []);
      const now = new Date();

      for (const rawBiz of businesses) {
        const biz = rawBiz as Business;
        if (!biz?.id || biz.id === 'biz-demo' || biz.status === 'suspended') continue;
        const cfg = biz.shiftSummarySettings;
        if (!cfg?.dailyAutoEmailEnabled) continue;

        const recipients =
          Array.isArray(cfg.recipientEmails) && cfg.recipientEmails.length > 0
            ? cfg.recipientEmails
            : biz.ownerEmail
            ? [biz.ownerEmail]
            : [];
        if (recipients.length === 0) continue;

        const tz = cfg.timezone || 'Africa/Nairobi';
        const targetHour = Number.isFinite(Number(cfg.dailyEmailHour))
          ? Math.max(0, Math.min(23, Number(cfg.dailyEmailHour)))
          : 21;
        const { hour, dateKey } = getLocalHourAndDateKey(now, tz);
        if (hour < targetHour) continue;

        const [locations, txs, grns, audits] = await Promise.all([
          queryCloudDocs('locations', 'businessId', biz.id, 50).catch(() => []),
          queryCloudDocs('transactions', 'businessId', biz.id, 250).catch(() => []),
          queryCloudDocs('goods_received_notes', 'businessId', biz.id, 100).catch(() => []),
          queryCloudDocs('stocktake_audits', 'businessId', biz.id, 100).catch(() => []),
        ]);

        const branchList =
          locations.length > 0
            ? locations
            : [{ id: 'loc-main', name: 'Main Branch', currency: biz.currency || 'KES' }];

        for (const loc of branchList) {
          const locationId = String(loc.id || 'loc-main');
          const locationName = String(loc.name || 'Main Branch');
          const dispatchId = `eod__${biz.id}__${locationId}__${dateKey}`.replace(/[^a-zA-Z0-9_.-]/g, '_');

          const existingMeta = await getCloudDocWithMeta('shift_summary_dispatches', dispatchId).catch(
            () => null
          );
          if (existingMeta?.exists) continue;

          const dayTxs = txs.filter(
            (t: any) =>
              t.locationId === locationId &&
              typeof t.timestamp === 'string' &&
              t.timestamp.slice(0, 10) === dateKey
          );
          const dayGrns = grns.filter(
            (g: any) =>
              g.locationId === locationId &&
              typeof g.receivedAt === 'string' &&
              g.receivedAt.slice(0, 10) === dateKey
          );
          const dayAudits = audits.filter(
            (a: any) =>
              a.locationId === locationId &&
              a.status === 'approved' &&
              typeof a.reviewedAt === 'string' &&
              a.reviewedAt.slice(0, 10) === dateKey
          );

          // Skip completely idle branches with 0 activity today unless GRN or stocktake happened
          if (dayTxs.length === 0 && dayGrns.length === 0 && dayAudits.length === 0) {
            continue;
          }

          let cashSales = 0;
          let mpesaSales = 0;
          let cardSales = 0;
          let storeCreditSales = 0;
          let totalSales = 0;
          const itemTotals = new Map<string, { productName: string; quantity: number; revenue: number }>();

          for (const tx of dayTxs as any[]) {
            const amt = Number(tx.total || 0);
            totalSales += amt;
            if (tx.paymentMethod === 'cash') cashSales += amt;
            else if (tx.paymentMethod === 'mpesa') mpesaSales += amt;
            else if (tx.paymentMethod === 'card') cardSales += amt;
            else if (tx.paymentMethod === 'store_credit') storeCreditSales += amt;
            else if (tx.paymentMethod === 'split' && Array.isArray(tx.paymentDetails?.splitBreakdown)) {
              for (const b of tx.paymentDetails.splitBreakdown) {
                if (b.method === 'cash') cashSales += Number(b.amount || 0);
                else if (b.method === 'mpesa') mpesaSales += Number(b.amount || 0);
                else if (b.method === 'card') cardSales += Number(b.amount || 0);
                else if (b.method === 'store_credit') storeCreditSales += Number(b.amount || 0);
              }
            }

            if (cfg.includeTopItems !== false && Array.isArray(tx.items)) {
              for (const it of tx.items) {
                const key = String(it.productId || it.productName || 'item');
                const prev = itemTotals.get(key) || {
                  productName: String(it.productName || 'Item'),
                  quantity: 0,
                  revenue: 0,
                };
                prev.quantity += Number(it.quantity || 0);
                prev.revenue += Number(it.unitPrice || 0) * Number(it.quantity || 0);
                itemTotals.set(key, prev);
              }
            }
          }

          const topItems = Array.from(itemTotals.values())
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 5);

          const grnTotalCost = dayGrns.reduce(
            (sum: number, g: any) => sum + Number(g.totalReceivedValue || 0),
            0
          );
          const stocktakeVarianceValue = dayAudits.reduce(
            (sum: number, a: any) => sum + Number(a.totalVarianceValue || 0),
            0
          );

          const snapshot: ShiftSummarySnapshot = {
            businessName: biz.name || 'SokoPoS Store',
            locationName,
            dateKey,
            openingFloat: 0,
            cashSales: Number(cashSales.toFixed(2)),
            cashRefunds: 0,
            mpesaSales: Number(mpesaSales.toFixed(2)),
            cardSales: Number(cardSales.toFixed(2)),
            storeCreditSales: Number(storeCreditSales.toFixed(2)),
            totalDrops: 0,
            totalExpenses: 0,
            expectedCash: Number(cashSales.toFixed(2)),
            totalSales: Number(totalSales.toFixed(2)),
            transactionCount: dayTxs.length,
            grnCount: dayGrns.length,
            grnTotalCost: Number(grnTotalCost.toFixed(2)),
            stocktakeCount: dayAudits.length,
            stocktakeVarianceValue: Number(stocktakeVarianceValue.toFixed(2)),
            topItems,
          };

          await dispatchShiftSummaryEmailServer({
            businessId: biz.id,
            locationId,
            locationName,
            dispatchId,
            dispatchType: 'daily_eod',
            dateKey,
            recipients,
            currency: String(loc.currency || biz.currency || 'KES'),
            snapshot,
            dispatchedByName: 'Automated EOD Scheduler',
            idempotentPreconditionExistsFalse: true,
          });
        }
      }
    } catch (err) {
      console.warn('[DailyShiftSummaryScheduler] tick notice:', err);
    } finally {
      this.isTicking = false;
    }
  }
}
