/**
 * Display-only Temima money breakdown (صادر / ديبوزت / خصم / صافي).
 * Does not write ledger rows — mirrors existing balance math for UI alignment.
 */

import {
  hasWaybillTotal,
  parseMoneyAmount,
  waybillOrSettlementCollectSplit,
} from "@/lib/cs/order-window";

export type TemimaDisplayMoneyRow = {
  customerSnapshot: unknown;
  depositAmount?: unknown;
  depositPaid?: boolean | null;
  depositApprovalStatus?: string | null;
  orderTotalDelta?: unknown;
  discountApprovalStatus?: string | null;
  settlementDepositOverride?: number | null;
};

export type TemimaDisplayMoney = {
  /** بضاعة قبل الخصم المعتمد */
  issued: number;
  /** مقدم نقدي/فوري فقط (من غير خصم السعر) */
  cashDeposit: number;
  /** خصم معتمد */
  approvedDiscount: number;
  /** ديبوزت المدموج الحالي في الدفتر = نقدي + خصم */
  prepaidTotal: number;
  /** متبقي التحصيل */
  net: number;
};

function money(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function temimaApprovedDiscountOf(row: {
  orderTotalDelta?: unknown;
  discountApprovalStatus?: string | null;
}) {
  const approved = String(row.discountApprovalStatus || "").toLowerCase() === "approved";
  const delta = Number(row.orderTotalDelta);
  if (!approved || !Number.isFinite(delta) || delta >= 0) return 0;
  return money(Math.abs(delta));
}

export function temimaIssueNet(amount: number, deposit: number) {
  return Math.max(0, money(amount) - Math.min(money(amount), Math.max(0, money(deposit))));
}

export function balanceDepositOf(baseDeposit: number, discount: number, issued: number) {
  return Math.min(Math.max(0, money(issued)), Math.max(0, money(baseDeposit) + Math.max(0, money(discount))));
}

/** Split the ledger's merged prepaid into cash vs approved discount for display. */
export function splitPrepaidForDisplay(prepaidTotal: number, approvedDiscount: number): {
  cashDeposit: number;
  approvedDiscount: number;
  prepaidTotal: number;
} {
  const prepaid = Math.max(0, money(prepaidTotal));
  const discount = Math.min(prepaid, Math.max(0, money(approvedDiscount)));
  return {
    prepaidTotal: prepaid,
    approvedDiscount: discount,
    cashDeposit: money(prepaid - discount),
  };
}

function collectAlreadyPostDiscount(row: TemimaDisplayMoneyRow, post: number, discount: number) {
  const snap = (row.customerSnapshot || {}) as {
    waybillTotal?: unknown;
    wooTotal?: unknown;
    total?: unknown;
  };
  if (!hasWaybillTotal(snap)) return true;
  const waybill = parseMoneyAmount(snap.waybillTotal);
  const woo = parseMoneyAmount(snap.wooTotal ?? snap.total);
  if (waybill === 0 && discount > 0 && (post <= 0.02 || (woo > 0 && discount + 0.02 >= woo))) return true;
  if (woo > 0 && waybill + 0.02 < woo) return true;
  return false;
}

function goodsValueOf(row: TemimaDisplayMoneyRow) {
  const override =
    row.settlementDepositOverride == null ? null : Number(row.settlementDepositOverride);
  const split = waybillOrSettlementCollectSplit({
    customerSnapshot: row.customerSnapshot,
    depositAmount: row.depositAmount,
    depositPaid: row.depositPaid,
    depositApprovalStatus: row.depositApprovalStatus,
    orderTotalDelta: row.orderTotalDelta,
    discountApprovalStatus: row.discountApprovalStatus,
    settlementDepositOverride:
      override != null && Number.isFinite(override) ? override : null,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  return money(split.deposit + split.net);
}

export function preDiscountGoodsOf(row: TemimaDisplayMoneyRow) {
  const post = goodsValueOf(row);
  const discount = temimaApprovedDiscountOf(row);
  if (discount <= 0) return post;
  if (!collectAlreadyPostDiscount(row, post, discount)) return post;
  const restored = money(post + discount);
  const snap = (row.customerSnapshot || {}) as { wooTotal?: unknown; total?: unknown };
  const woo = parseMoneyAmount(snap.wooTotal ?? snap.total);
  return money(Math.max(restored, woo > 0 ? woo : 0));
}

/** Live display breakdown for a confirmation / queue row (no DB writes). */
export function temimaDisplayMoneyOf(row: TemimaDisplayMoneyRow): TemimaDisplayMoney {
  const issued = preDiscountGoodsOf(row);
  const approvedDiscount = temimaApprovedDiscountOf(row);
  const live = waybillOrSettlementCollectSplit({
    customerSnapshot: row.customerSnapshot,
    depositAmount: row.depositAmount,
    depositPaid: row.depositPaid,
    depositApprovalStatus: row.depositApprovalStatus,
    orderTotalDelta: row.orderTotalDelta,
    discountApprovalStatus: row.discountApprovalStatus,
    settlementDepositOverride:
      row.settlementDepositOverride != null && Number.isFinite(Number(row.settlementDepositOverride))
        ? Number(row.settlementDepositOverride)
        : null,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  const baseDeposit = money(live.deposit);
  const prepaidTotal = balanceDepositOf(baseDeposit, approvedDiscount, issued > 0 ? issued : baseDeposit + approvedDiscount);
  const parts = splitPrepaidForDisplay(prepaidTotal, approvedDiscount);
  return {
    issued,
    cashDeposit: parts.cashDeposit,
    approvedDiscount: parts.approvedDiscount,
    prepaidTotal: parts.prepaidTotal,
    net: temimaIssueNet(issued, parts.prepaidTotal),
  };
}

/** Display breakdown when issued + merged prepaid are already known (ledger movement row). */
export function temimaDisplayMoneyFromIssued(input: {
  issued: number;
  prepaidTotal: number;
  approvedDiscount: number;
}): TemimaDisplayMoney {
  const issued = Math.max(0, money(input.issued));
  const prepaidTotal = Math.min(issued, Math.max(0, money(input.prepaidTotal)));
  const parts = splitPrepaidForDisplay(prepaidTotal, input.approvedDiscount);
  return {
    issued,
    cashDeposit: parts.cashDeposit,
    approvedDiscount: parts.approvedDiscount,
    prepaidTotal: parts.prepaidTotal,
    net: temimaIssueNet(issued, parts.prepaidTotal),
  };
}
