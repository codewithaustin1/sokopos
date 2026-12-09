import React, { useState, useMemo } from 'react';
import {
  FileText,
  Truck,
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Send,
  Trash2,
  Ban,
  Edit2,
  PackageCheck,
} from 'lucide-react';
import { PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { usePos } from '../../context/PosContext';

interface PurchaseOrdersConsoleProps {
  currency: string;
  onOpenCreatePo: (supplierId?: string, poToEdit?: PurchaseOrder) => void;
  onOpenReceiveGrn: (po: PurchaseOrder) => void;
}

const STATUS_META: Record<PurchaseOrderStatus, { label: string; textClass: string }> = {
  draft: { label: 'Draft', textClass: 'text-slate-600 dark:text-slate-300' },
  sent: { label: 'Issued / Pending', textClass: 'text-blue-700 dark:text-blue-400' },
  partially_received: { label: 'Partial Delivery', textClass: 'text-amber-700 dark:text-amber-400' },
  received: { label: 'Completed', textClass: 'text-emerald-700 dark:text-emerald-400' },
  cancelled: { label: 'Cancelled', textClass: 'text-red-700 dark:text-red-400' },
};

export const PurchaseOrdersConsole: React.FC<PurchaseOrdersConsoleProps> = ({
  currency,
  onOpenCreatePo,
  onOpenReceiveGrn,
}) => {
  const {
    purchaseOrders,
    goodsReceivedNotes,
    can,
    updatePurchaseOrderStatus,
    deleteDraftPurchaseOrder,
  } = usePos();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PurchaseOrderStatus>('all');
  const [expandedPoId, setExpandedPoId] = useState<string | null>(null);

  const canCreatePo = can('createPurchaseOrders') || can('manageSuppliers');
  const canReceive = can('receiveGoods') || can('manageSuppliers');

  const kpis = useMemo(() => {
    let openCount = 0;
    let partialCount = 0;
    let receivedValue = 0;
    purchaseOrders.forEach((po) => {
      if (po.status === 'draft' || po.status === 'sent') openCount += 1;
      if (po.status === 'partially_received') partialCount += 1;
    });
    goodsReceivedNotes.forEach((g) => {
      receivedValue += Number(g.totalReceivedValue || 0);
    });
    return {
      totalPos: purchaseOrders.length,
      openCount,
      partialCount,
      totalGrns: goodsReceivedNotes.length,
      receivedValue,
    };
  }, [purchaseOrders, goodsReceivedNotes]);

  const filteredPos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      if (statusFilter !== 'all' && po.status !== statusFilter) return false;
      if (!q) return true;
      return (
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.locationName.toLowerCase().includes(q)
      );
    });
  }, [purchaseOrders, searchQuery, statusFilter]);

  const grnsByPoId = useMemo(() => {
    const map = new Map<string, typeof goodsReceivedNotes>();
    goodsReceivedNotes.forEach((g) => {
      const list = map.get(g.purchaseOrderId) || [];
      list.push(g);
      map.set(g.purchaseOrderId, list);
    });
    return map;
  }, [goodsReceivedNotes]);

  return (
    <div className="flex flex-col gap-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Open Orders
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {kpis.openCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {kpis.totalPos} total POs logged
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Partial Deliveries
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {kpis.partialCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Awaiting remaining stock
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            GRNs Posted
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {kpis.totalGrns}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Goods Received Notes
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Received Stock Value
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1 truncate">
            {currency} {kpis.receivedValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Weighted COGS updated
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by PO #, supplier, or branch..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            aria-label="Filter Purchase Orders by status"
            className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="sent">Issued / Pending</option>
            <option value="partially_received">Partial Delivery</option>
            <option value="received">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          {canCreatePo && (
            <button
              type="button"
              onClick={() => onOpenCreatePo()}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Purchase Order</span>
            </button>
          )}
        </div>
      </div>

      {/* List */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredPos.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center">
            <FileText className="w-8 h-8 text-slate-400 mb-2.5" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {purchaseOrders.length === 0
                ? 'No Purchase Orders created yet'
                : 'No Purchase Orders match your filters'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mt-1">
              Issue Purchase Orders to vendors, receive full or partial deliveries via Goods Received Notes, and automatically update weighted-average unit costs.
            </p>
            {canCreatePo && purchaseOrders.length === 0 && (
              <button
                type="button"
                onClick={() => onOpenCreatePo()}
                className="mt-4 min-h-[42px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Purchase Order</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredPos.map((po) => {
              const isExpanded = expandedPoId === po.id;
              const statusMeta = STATUS_META[po.status] || STATUS_META.draft;
              const orderedUnits = po.items.reduce((s, l) => s + Number(l.orderedQty || 0), 0);
              const receivedUnits = po.items.reduce((s, l) => s + Number(l.receivedQty || 0), 0);
              const poGrns = grnsByPoId.get(po.id) || [];
              const canReceiveThisPo =
                canReceive && (po.status === 'sent' || po.status === 'partially_received');

              return (
                <div key={po.id} className="transition-colors">
                  <div className="p-3.5 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <button
                      type="button"
                      onClick={() => setExpandedPoId(isExpanded ? null : po.id)}
                      className="flex items-start sm:items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <span className="mt-0.5 sm:mt-0 text-slate-400 shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span className="font-bold font-mono text-sm text-slate-900 dark:text-white">
                            #{po.poNumber}
                          </span>
                          <span className={`text-xs font-semibold ${statusMeta.textClass}`}>
                            {statusMeta.label}
                          </span>
                          <span className="text-xs text-slate-500">
                            · {po.locationName}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {po.supplierName}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {po.items.length} SKUs ({receivedUnits} / {orderedUnits} units received)
                          </span>
                          {poGrns.length > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                {poGrns.length} GRN{poGrns.length === 1 ? '' : 's'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 pl-7 lg:pl-0">
                      <div className="text-left lg:text-right mr-1">
                        <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                          {currency} {po.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(po.createdAt).toLocaleDateString()}
                        </div>
                      </div>

                      {po.status === 'draft' && canCreatePo && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenCreatePo(po.supplierId, po)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePurchaseOrderStatus(po.id, 'sent')}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Issue Order</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteDraftPurchaseOrder(po.id)}
                            aria-label={`Delete draft ${po.poNumber}`}
                            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}

                      {canReceiveThisPo && (
                        <button
                          type="button"
                          onClick={() => onOpenReceiveGrn(po)}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Truck className="w-4 h-4" />
                          <span>Receive GRN</span>
                        </button>
                      )}

                      {po.status === 'sent' && canCreatePo && (
                        <button
                          type="button"
                          onClick={() => updatePurchaseOrderStatus(po.id, 'cancelled')}
                          aria-label={`Cancel ${po.poNumber}`}
                          title="Cancel Purchase Order"
                          className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 cursor-pointer"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-4 sm:px-8 pb-4 pt-2 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      {/* Ordered Items Summary */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 text-slate-500">
                              <th className="py-2 px-3 font-semibold">Line Item</th>
                              <th className="py-2 px-2 font-semibold text-right">Ordered</th>
                              <th className="py-2 px-2 font-semibold text-right">Received</th>
                              <th className="py-2 px-2 font-semibold text-right">Unit Cost</th>
                              <th className="py-2 px-3 font-semibold text-right">Line Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {po.items.map((line) => (
                              <tr key={line.productId}>
                                <td className="py-2 px-3">
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {line.productName}
                                  </span>
                                  <span className="ml-2 font-mono text-[11px] text-slate-500">
                                    {line.sku}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {line.orderedQty}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                  {line.receivedQty}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {currency} {line.unitCost.toFixed(2)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                                  {currency} {line.lineTotal.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Associated GRNs */}
                      {poGrns.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <PackageCheck className="w-4 h-4 text-emerald-600" />
                            <span>Goods Received Notes ({poGrns.length})</span>
                          </div>
                          {poGrns.map((grn) => (
                            <div
                              key={grn.id}
                              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  <span className="font-mono">#{grn.grnNumber}</span>
                                  {grn.supplierInvoiceRef && (
                                    <span className="text-slate-500 font-normal ml-2">
                                      Ref: {grn.supplierInvoiceRef}
                                    </span>
                                  )}
                                </div>
                                <div className="text-slate-500">
                                  Received {new Date(grn.receivedAt).toLocaleString()} by{' '}
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {grn.receivedByName}
                                  </span>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {grn.items.map((gi) => (
                                  <div
                                    key={gi.productId}
                                    className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 rounded px-2.5 py-1.5"
                                  >
                                    <span className="truncate font-medium text-slate-800 dark:text-slate-200 mr-2">
                                      {gi.productName} (+{gi.receivedQty})
                                    </span>
                                    <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                                      COGS: {gi.previousBuyingPrice.toFixed(2)} →{' '}
                                      <strong className="text-slate-900 dark:text-white">
                                        {gi.newWeightedBuyingPrice.toFixed(2)}
                                      </strong>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
