"use client";

import { SessionProvider, signIn, signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CsPwaInstallPrompt } from "@/components/cs-pwa-install-prompt";
import { ensureDepositAlertUnlockedOnGesture, playLoudDepositAlert } from "@/lib/deposit-alert-sound";
import { csReportCatalog } from "@/lib/cs/reports-catalog";
import { formatDepositPaidClock } from "@/lib/cs/order-window";
import {
  canPickOrderShippingCompany,
  csUsernameFromSessionEmail,
} from "@/lib/cs/order-shipping-access";

import { CsProfileGate } from "./cs-profile-gate";

function BellIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M12 3a5 5 0 0 0-5 5v2.3c0 .7-.2 1.4-.6 2L5.2 14.5A1.5 1.5 0 0 0 6.5 17h11a1.5 1.5 0 0 0 1.3-2.5L17.6 12.3c-.4-.6-.6-1.3-.6-2V8a5 5 0 0 0-5-5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M10 17a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

type PendingDeposit = {
  id: number;
  wooOrderNumber: string;
  wooOrderId: number;
  customerName: string;
  phone: string;
  depositAmount: number | null;
  depositPayMethod?: string | null;
  depositFromNumber?: string | null;
  depositInstapayName?: string | null;
  depositToPhone?: string | null;
  depositToMethod?: string | null;
  depositPaidAt?: string | null;
  assignedAgent?: { id: number; name: string } | null;
};

type PendingDiscount = {
  id: number;
  wooOrderNumber: string;
  wooOrderId: number;
  customerName: string;
  phone: string;
  total?: string;
  discountAmount: number | null;
  discountApprovalRequestedAt?: string | null;
  assignedAgent?: { id: number; name: string } | null;
};

type NotifPayload = {
  handedToCarrier: Array<{ id: number; wooOrderNumber: string }>;
  confirmDelivery: Array<{ id: number; wooOrderNumber: string }>;
  followUpDue: Array<{ id: number; wooOrderNumber: string }>;
  depositDecisions?: Array<{
    id: number;
    wooOrderNumber: string;
    decision: "approved" | "rejected";
    depositAmount?: number | null;
  }>;
  discountDecisions?: Array<{
    id: number;
    wooOrderNumber: string;
    decision: "approved" | "rejected";
    discountAmount?: number | null;
  }>;
  pendingDeposits?: PendingDeposit[];
  pendingDiscounts?: PendingDiscount[];
  pendingItemAdds?: Array<{
    id: number;
    confirmationId: number;
    wooOrderNumber: string;
    kind: "add" | "remove";
    productName: string;
    lineTotal: number;
  }>;
  stockAlerts?: Array<{
    id: number;
    productId: number;
    productName: string;
    model?: string | null;
    stockQuantity: number;
    threshold: number;
  }>;
  scInbox?: Array<{
    id: number;
    kind: string;
    customerName: string;
    customerPhone: string;
    productName: string;
    centerName: string;
    statusLabel: string;
  }>;
  customerReturnWaybills?: Array<{
    trackingNumber: string;
    confirmationId: number | null;
    wooOrderNumber: string;
    productName: string;
  }>;
  pendingMaintenance?: Array<{
    trackingNumber: string;
    confirmationId: number | null;
    wooOrderNumber: string;
    productName: string;
    productId: number | null;
  }>;
  pendingMaintenanceReceived?: Array<{
    id: number;
    title: string;
    day: string;
    actualCount: number;
    systemCount: number | null;
    agentId: number;
    agentName: string | null;
    createdAt: string;
  }>;
  dutyBriefing?: {
    date: string;
    primary: Array<{ catalogKey: string; name: string }>;
    backup: Array<{ catalogKey: string; name: string }>;
    href: string;
  } | null;
  totals: {
    handedToCarrier: number;
    confirmDelivery: number;
    followUpDue: number;
    depositDecisions?: number;
    discountDecisions?: number;
    pendingDeposits?: number;
    pendingDiscounts?: number;
    pendingItemAdds?: number;
    scInbox?: number;
    stockAlerts?: number;
    customerReturnWaybills?: number;
    pendingMaintenance?: number;
    pendingMaintenanceReceived?: number;
    dutyBriefing?: number;
    all: number;
  };
};

const METHOD_LABEL: Record<string, string> = {
  wallet: "محفظة",
  instapay: "انستا",
};

const CS_VARS = {
  ["--cs-white" as string]: "#FFFFFF",
  ["--cs-gray" as string]: "#E5E5E5",
  ["--cs-gold" as string]: "#FCA311",
  ["--cs-navy" as string]: "#14213D",
  ["--cs-black" as string]: "#000000",
} as Record<string, string>;

const pendingDepositIdsKey = "sokany:cs-admin-pending-deposit-ids";
const pendingDiscountIdsKey = "sokany:cs-admin-pending-discount-ids";

function scInboxDismissKind(kind: string) {
  if (kind === "exchange") return "sc_exchange";
  if (kind === "return") return "sc_return";
  return "sc_intake";
}

function NotifDismissButton({
  onDismiss,
}: {
  onDismiss: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="تجاهل الإشعار"
      title="تجاهل"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }}
      className="grid size-7 shrink-0 place-items-center rounded-full bg-black/5 text-sm font-extrabold text-[#14213D]/70 hover:bg-red-100 hover:text-red-700"
    >
      ×
    </button>
  );
}

function CsNotificationsBell() {
  const { data: session } = useSession();
  const isCsAdmin = Boolean(session?.user?.csIsAdmin) || session?.user?.csRole === "admin";
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [data, setData] = useState<NotifPayload | null>(null);
  const [selectedDeposit, setSelectedDeposit] = useState<PendingDeposit | null>(null);
  const [selectedDiscount, setSelectedDiscount] = useState<PendingDiscount | null>(null);
  const [decideBusy, setDecideBusy] = useState(false);
  const [decideMessage, setDecideMessage] = useState("");
  const seenDepositIdsRef = useRef<Set<number>>(new Set());
  const seenDiscountIdsRef = useRef<Set<number>>(new Set());
  const knownPendingRef = useRef<Set<number>>(new Set());
  const knownPendingDiscountsRef = useRef<Set<number>>(new Set());
  const knownMaintenanceReceivedRef = useRef<Set<number>>(new Set());
  const pendingInitializedRef = useRef(false);
  const pendingDiscountsInitializedRef = useRef(false);
  const pendingMaintenanceReceivedInitializedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/cs/notifications");
      if (!res.ok) return;
      const json = (await res.json()) as NotifPayload;

      // Agent: sound on deposit decisions + push status into any open call-sheet.
      const decisions = json.depositDecisions || [];
      const freshDecisions = decisions.filter((d) => !seenDepositIdsRef.current.has(d.id));
      if (freshDecisions.length > 0) {
        playLoudDepositAlert();
        for (const d of freshDecisions) {
          seenDepositIdsRef.current.add(d.id);
          try {
            window.dispatchEvent(
              new CustomEvent("cs:deposit-decision", {
                detail: {
                  confirmationId: d.id,
                  decision: d.decision,
                  depositAmount: d.depositAmount ?? null,
                },
              }),
            );
          } catch {
            // ignore
          }
        }
      }

      // Agent: sound on discount decisions + push status into any open call-sheet.
      const discountDecisions = json.discountDecisions || [];
      const freshDiscountDecisions = discountDecisions.filter((d) => !seenDiscountIdsRef.current.has(d.id));
      if (freshDiscountDecisions.length > 0) {
        playLoudDepositAlert();
        for (const d of freshDiscountDecisions) {
          seenDiscountIdsRef.current.add(d.id);
          try {
            window.dispatchEvent(
              new CustomEvent("cs:discount-decision", {
                detail: {
                  confirmationId: d.id,
                  decision: d.decision,
                  discountAmount: d.discountAmount ?? null,
                },
              }),
            );
          } catch {
            // ignore
          }
        }
      }

      // CS admin: sound on new pending deposit approval requests
      const pending = json.pendingDeposits || [];
      const pendingIds = new Set(pending.map((d) => d.id));
      if (!pendingInitializedRef.current) {
        knownPendingRef.current = pendingIds;
        pendingInitializedRef.current = true;
        try {
          window.localStorage.setItem(pendingDepositIdsKey, JSON.stringify([...pendingIds]));
        } catch {
          // ignore
        }
      } else {
        const freshPending = [...pendingIds].filter((id) => !knownPendingRef.current.has(id));
        if (freshPending.length > 0) {
          playLoudDepositAlert();
        }
        knownPendingRef.current = pendingIds;
        try {
          window.localStorage.setItem(pendingDepositIdsKey, JSON.stringify([...pendingIds]));
        } catch {
          // ignore
        }
      }

      // CS admin: sound on new pending discount approval requests
      const pendingDiscounts = json.pendingDiscounts || [];
      const pendingDiscountIds = new Set(pendingDiscounts.map((d) => d.id));
      if (!pendingDiscountsInitializedRef.current) {
        knownPendingDiscountsRef.current = pendingDiscountIds;
        pendingDiscountsInitializedRef.current = true;
        try {
          window.localStorage.setItem(pendingDiscountIdsKey, JSON.stringify([...pendingDiscountIds]));
        } catch {
          // ignore
        }
      } else {
        const freshDiscounts = [...pendingDiscountIds].filter((id) => !knownPendingDiscountsRef.current.has(id));
        if (freshDiscounts.length > 0) {
          playLoudDepositAlert();
        }
        knownPendingDiscountsRef.current = pendingDiscountIds;
        try {
          window.localStorage.setItem(pendingDiscountIdsKey, JSON.stringify([...pendingDiscountIds]));
        } catch {
          // ignore
        }
      }

      // CS admin: sound on new maintenance received-count notices
      const pendingMaintenanceReceived = json.pendingMaintenanceReceived || [];
      const pendingMaintenanceReceivedIds = new Set(pendingMaintenanceReceived.map((d) => d.id));
      if (!pendingMaintenanceReceivedInitializedRef.current) {
        knownMaintenanceReceivedRef.current = pendingMaintenanceReceivedIds;
        pendingMaintenanceReceivedInitializedRef.current = true;
      } else {
        const freshReceived = [...pendingMaintenanceReceivedIds].filter(
          (id) => !knownMaintenanceReceivedRef.current.has(id),
        );
        if (freshReceived.length > 0) {
          playLoudDepositAlert();
        }
        knownMaintenanceReceivedRef.current = pendingMaintenanceReceivedIds;
      }

      setData(json);
      setSelectedDeposit((prev) => {
        if (!prev) return null;
        return pending.find((d) => d.id === prev.id) || null;
      });
      setSelectedDiscount((prev) => {
        if (!prev) return null;
        return pendingDiscounts.find((d) => d.id === prev.id) || null;
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    try {
      const raw = window.localStorage.getItem(pendingDepositIdsKey);
      if (raw) {
        const arr = JSON.parse(raw) as number[];
        if (Array.isArray(arr)) knownPendingRef.current = new Set(arr.filter((n) => Number.isInteger(n)));
      }
    } catch {
      // ignore
    }
    try {
      const raw = window.localStorage.getItem(pendingDiscountIdsKey);
      if (raw) {
        const arr = JSON.parse(raw) as number[];
        if (Array.isArray(arr)) knownPendingDiscountsRef.current = new Set(arr.filter((n) => Number.isInteger(n)));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    ensureDepositAlertUnlockedOnGesture();
    void load();
    const id = window.setInterval(() => void load(), 60000);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (selectedDeposit || selectedDiscount) {
          setSelectedDeposit(null);
          setSelectedDiscount(null);
          setDecideMessage("");
        } else {
          setOpen(false);
        }
      }
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, selectedDeposit, selectedDiscount]);

  const total = data?.totals.all || 0;
  const depositDecisions = data?.depositDecisions || [];
  const discountDecisions = data?.discountDecisions || [];
  const pendingDeposits = data?.pendingDeposits || [];
  const pendingDiscounts = data?.pendingDiscounts || [];
  const pendingItemAdds = data?.pendingItemAdds || [];
  const pendingMaintenanceReceived = data?.pendingMaintenanceReceived || [];
  const scInbox = data?.scInbox || [];
  const stockAlerts = data?.stockAlerts || [];
  const customerReturnWaybills = data?.customerReturnWaybills || [];
  const pendingMaintenance = data?.pendingMaintenance || [];
  const handedToCarrier = data?.handedToCarrier || [];
  const confirmDelivery = data?.confirmDelivery || [];
  const followUpDue = data?.followUpDue || [];
  const dutyBriefing = data?.dutyBriefing || null;
  const otherCount =
    pendingItemAdds.length +
    scInbox.length +
    stockAlerts.length +
    customerReturnWaybills.length +
    pendingMaintenance.length +
    depositDecisions.length +
    discountDecisions.length +
    handedToCarrier.length +
    confirmDelivery.length +
    followUpDue.length +
    (dutyBriefing ? 1 : 0);
  const alertActive = isCsAdmin
    ? pendingDeposits.length > 0 ||
      pendingDiscounts.length > 0 ||
      pendingItemAdds.length > 0 ||
      pendingMaintenanceReceived.length > 0 ||
      scInbox.length > 0 ||
      Boolean(dutyBriefing)
    : depositDecisions.length > 0 ||
      discountDecisions.length > 0 ||
      total > 0 ||
      scInbox.length > 0 ||
      Boolean(dutyBriefing);

  function broadcastDepositDecision(row: {
    id: number;
    decision: "approved" | "rejected";
    depositAmount?: number | null;
  }) {
    try {
      window.dispatchEvent(
        new CustomEvent("cs:deposit-decision", {
          detail: {
            confirmationId: row.id,
            decision: row.decision,
            depositAmount: row.depositAmount ?? null,
          },
        }),
      );
    } catch {
      // ignore
    }
  }

  function broadcastDiscountDecision(row: {
    id: number;
    decision: "approved" | "rejected";
    discountAmount?: number | null;
  }) {
    try {
      window.dispatchEvent(
        new CustomEvent("cs:discount-decision", {
          detail: {
            confirmationId: row.id,
            decision: row.decision,
            discountAmount: row.discountAmount ?? null,
          },
        }),
      );
    } catch {
      // ignore
    }
  }

  async function markDepositSeenIds(ids: number[]) {
    const unique = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
    if (!unique.length) return;
    try {
      await fetch("/api/cs/notifications/deposit-seen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: unique }),
      });
      setData((prev) => {
        if (!prev) return prev;
        const depositDecisions = (prev.depositDecisions || []).filter((row) => !unique.includes(row.id));
        return {
          ...prev,
          depositDecisions,
          totals: bumpTotals(prev, { depositDecisions: depositDecisions.length }),
        };
      });
    } catch {
      // ignore
    }
  }

  async function markDiscountSeenIds(ids: number[]) {
    const unique = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
    if (!unique.length) return;
    try {
      await fetch("/api/cs/notifications/discount-seen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: unique }),
      });
      setData((prev) => {
        if (!prev) return prev;
        const discountDecisions = (prev.discountDecisions || []).filter((row) => !unique.includes(row.id));
        return {
          ...prev,
          discountDecisions,
          totals: bumpTotals(prev, { discountDecisions: discountDecisions.length }),
        };
      });
    } catch {
      // ignore
    }
  }

  function openPanel() {
    setOpen(true);
    // Do not mark deposit decisions seen on open — that hid first approve from the agent.
  }

  function bumpTotals(
    prev: NotifPayload,
    patch: Partial<NotifPayload["totals"]>,
  ): NotifPayload["totals"] {
    const next = { ...prev.totals, ...patch };
    const all = Math.max(
      0,
        (next.pendingDeposits || 0) +
        (next.pendingDiscounts || 0) +
        (next.pendingItemAdds || 0) +
        (next.pendingMaintenanceReceived || 0) +
        (next.scInbox || 0) +
        (next.customerReturnWaybills || 0) +
        (next.pendingMaintenance || 0) +
        (next.depositDecisions || 0) +
        (next.discountDecisions || 0) +
        (next.stockAlerts || 0) +
        (next.handedToCarrier || 0) +
        (next.confirmDelivery || 0) +
        (next.followUpDue || 0) +
        (next.dutyBriefing || 0),
    );
    return { ...next, all };
  }

  async function dismissNotif(kind: string, refKey: string) {
    setData((prev) => {
      if (!prev) return prev;
      if (kind === "deposit") {
        const pendingDeposits = (prev.pendingDeposits || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          pendingDeposits,
          totals: bumpTotals(prev, { pendingDeposits: pendingDeposits.length }),
        };
      }
      if (kind === "discount") {
        const pendingDiscounts = (prev.pendingDiscounts || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          pendingDiscounts,
          totals: bumpTotals(prev, { pendingDiscounts: pendingDiscounts.length }),
        };
      }
      if (kind === "maintenance_received") {
        const pendingMaintenanceReceived = (prev.pendingMaintenanceReceived || []).filter(
          (row) => String(row.id) !== refKey,
        );
        return {
          ...prev,
          pendingMaintenanceReceived,
          totals: bumpTotals(prev, { pendingMaintenanceReceived: pendingMaintenanceReceived.length }),
        };
      }
      if (kind === "item_add") {
        const pendingItemAdds = (prev.pendingItemAdds || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          pendingItemAdds,
          totals: bumpTotals(prev, { pendingItemAdds: pendingItemAdds.length }),
        };
      }
      if (kind === "sc_intake" || kind === "sc_return" || kind === "sc_exchange") {
        const scInbox = (prev.scInbox || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          scInbox,
          totals: bumpTotals(prev, { scInbox: scInbox.length }),
        };
      }
      if (kind === "customer_return_waybill") {
        const customerReturnWaybills = (prev.customerReturnWaybills || []).filter(
          (row) => String(row.trackingNumber) !== refKey,
        );
        return {
          ...prev,
          customerReturnWaybills,
          totals: bumpTotals(prev, { customerReturnWaybills: customerReturnWaybills.length }),
        };
      }
      if (kind === "maintenance") {
        const pendingMaintenance = (prev.pendingMaintenance || []).filter(
          (row) => `${row.trackingNumber}:${row.productId ?? "r"}` !== refKey,
        );
        return {
          ...prev,
          pendingMaintenance,
          totals: bumpTotals(prev, { pendingMaintenance: pendingMaintenance.length }),
        };
      }
      if (kind === "deposit_decision") {
        const depositDecisions = (prev.depositDecisions || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          depositDecisions,
          totals: bumpTotals(prev, { depositDecisions: depositDecisions.length }),
        };
      }
      if (kind === "discount_decision") {
        const discountDecisions = (prev.discountDecisions || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          discountDecisions,
          totals: bumpTotals(prev, { discountDecisions: discountDecisions.length }),
        };
      }
      if (kind === "stock_alert") {
        const stockAlerts = (prev.stockAlerts || []).filter((row) => String(row.id) !== refKey);
        return {
          ...prev,
          stockAlerts,
          totals: bumpTotals(prev, { stockAlerts: stockAlerts.length }),
        };
      }
      if (kind === "duty_briefing") {
        return {
          ...prev,
          dutyBriefing: null,
          totals: bumpTotals(prev, { dutyBriefing: 0 }),
        };
      }
      return prev;
    });
    if (kind === "deposit") {
      setSelectedDeposit((prev) => (prev && String(prev.id) === refKey ? null : prev));
    }
    if (kind === "discount") {
      setSelectedDiscount((prev) => (prev && String(prev.id) === refKey ? null : prev));
    }
    try {
      await fetch("/api/cs/notifications/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, refKey }),
      });
    } catch {
      // ignore — local hide already applied
    }
  }

  async function decideDeposit(decision: "approved" | "rejected") {
    if (!selectedDeposit) return;
    setDecideBusy(true);
    setDecideMessage("");
    try {
      const res = await fetch(`/api/cs/deposit-approvals/${selectedDeposit.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await res.json().catch(() => null)) as { message?: string; detail?: string } | null;
      if (!res.ok) {
        const base = body?.message || "تعذر حفظ القرار.";
        setDecideMessage(body?.detail ? `${base} (${body.detail})` : base);
        setDecideBusy(false);
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const nextPending = (prev.pendingDeposits || []).filter((d) => d.id !== selectedDeposit.id);
        const discounts = prev.pendingDiscounts?.length || 0;
        const itemAdds = prev.pendingItemAdds?.length || 0;
        const stock = prev.stockAlerts?.length || 0;
        return {
          ...prev,
          pendingDeposits: nextPending,
          totals: {
            ...prev.totals,
            pendingDeposits: nextPending.length,
            all: nextPending.length + discounts + itemAdds + stock,
          },
        };
      });
      knownPendingRef.current.delete(selectedDeposit.id);
      setDecideMessage(decision === "approved" ? "تمت الموافقة." : "تم الرفض.");
      setDecideBusy(false);
      window.setTimeout(() => {
        setSelectedDeposit(null);
        setDecideMessage("");
      }, 700);
    } catch {
      setDecideMessage("تعذر حفظ القرار.");
      setDecideBusy(false);
    }
  }

  async function decideDiscount(decision: "approved" | "rejected") {
    if (!selectedDiscount) return;
    setDecideBusy(true);
    setDecideMessage("");
    try {
      const res = await fetch(`/api/cs/discount-approvals/${selectedDiscount.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await res.json().catch(() => null)) as { message?: string; detail?: string } | null;
      if (!res.ok) {
        const base = body?.message || "تعذر حفظ القرار.";
        setDecideMessage(body?.detail ? `${base} (${body.detail})` : base);
        setDecideBusy(false);
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const nextPending = (prev.pendingDiscounts || []).filter((d) => d.id !== selectedDiscount.id);
        const deposits = prev.pendingDeposits?.length || 0;
        const itemAdds = prev.pendingItemAdds?.length || 0;
        const stock = prev.stockAlerts?.length || 0;
        return {
          ...prev,
          pendingDiscounts: nextPending,
          totals: {
            ...prev.totals,
            pendingDiscounts: nextPending.length,
            all: deposits + nextPending.length + itemAdds + stock,
          },
        };
      });
      knownPendingDiscountsRef.current.delete(selectedDiscount.id);
      broadcastDiscountDecision({
        id: selectedDiscount.id,
        decision,
        discountAmount: selectedDiscount.discountAmount ?? null,
      });
      setDecideMessage(decision === "approved" ? "تمت الموافقة على الخصم." : "تم رفض الخصم.");
      setDecideBusy(false);
      window.setTimeout(() => {
        setSelectedDiscount(null);
        setDecideMessage("");
      }, 700);
    } catch {
      setDecideMessage("تعذر حفظ القرار.");
      setDecideBusy(false);
    }
  }

  const panel =
    open && mounted ? (
      <div className="fixed inset-0 z-[9999]" dir="rtl">
        <button
          type="button"
          className="absolute inset-0 bg-black/50"
          aria-label="إغلاق الإشعارات"
          onClick={() => {
            setSelectedDeposit(null);
            setSelectedDiscount(null);
            setOpen(false);
          }}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="قائمة الإشعارات"
          className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-2xl border border-[var(--cs-navy)]/15 bg-white text-[var(--cs-navy)] shadow-2xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[min(36rem,85vh)] sm:w-[26rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-black/10 px-4 py-3">
            <p className="text-sm font-extrabold">
              {selectedDeposit
                ? `طلب تأكيد ديبوزت #${selectedDeposit.wooOrderNumber}`
                : selectedDiscount
                  ? `طلب خصم #${selectedDiscount.wooOrderNumber}`
                  : isCsAdmin
                    ? "إشعارات الأدمن"
                    : "تنبيهات المتابعة"}
            </p>
            <button
              type="button"
              onClick={() => {
                if (selectedDeposit || selectedDiscount) {
                  setSelectedDeposit(null);
                  setSelectedDiscount(null);
                  setDecideMessage("");
                } else {
                  setOpen(false);
                }
              }}
              className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-bold text-zinc-700 hover:bg-zinc-200"
            >
              {selectedDeposit || selectedDiscount ? "رجوع" : "إغلاق"}
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
            {selectedDeposit ? (
              <div className="space-y-3">
                <dl className="grid gap-2 rounded-xl bg-emerald-50 p-3 sm:grid-cols-2">
                  <div>
                    <dt className="font-bold text-zinc-500">العميل</dt>
                    <dd className="font-extrabold">{selectedDeposit.customerName || "—"}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">الهاتف</dt>
                    <dd dir="ltr" className="font-extrabold">
                      {selectedDeposit.phone || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">قيمة المقدم</dt>
                    <dd className="font-extrabold text-emerald-700">{selectedDeposit.depositAmount ?? "—"} ج.م</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">الوكيلة</dt>
                    <dd className="font-extrabold">{selectedDeposit.assignedAgent?.name || "—"}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">وقت الدفع</dt>
                    <dd className="font-extrabold">
                      {selectedDeposit.depositPaidAt
                        ? formatDepositPaidClock(selectedDeposit.depositPaidAt)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">الدفع من</dt>
                    <dd className="font-extrabold">
                      {METHOD_LABEL[selectedDeposit.depositPayMethod || ""] ||
                        selectedDeposit.depositPayMethod ||
                        "—"}{" "}
                      · <span dir="ltr">{selectedDeposit.depositFromNumber || "—"}</span>
                      {selectedDeposit.depositInstapayName ? ` · ${selectedDeposit.depositInstapayName}` : ""}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="font-bold text-zinc-500">الدفع إلى</dt>
                    <dd className="font-extrabold">
                      <span dir="ltr">{selectedDeposit.depositToPhone || "—"}</span> ·{" "}
                      {METHOD_LABEL[selectedDeposit.depositToMethod || ""] ||
                        selectedDeposit.depositToMethod ||
                        "—"}
                    </dd>
                  </div>
                </dl>
                {decideMessage ? (
                  <p className="rounded-lg bg-[var(--cs-gold)]/20 px-2 py-1.5 text-[11px] font-bold">{decideMessage}</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={decideBusy}
                    onClick={() => void decideDeposit("approved")}
                    className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    موافقة — العميل دفع
                  </button>
                  <button
                    type="button"
                    disabled={decideBusy}
                    onClick={() => void decideDeposit("rejected")}
                    className="flex-1 rounded-xl bg-red-700 px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    رفض — لم يدفع
                  </button>
                </div>
              </div>
            ) : selectedDiscount ? (
              <div className="space-y-3">
                <dl className="grid gap-2 rounded-xl bg-amber-50 p-3 sm:grid-cols-2">
                  <div>
                    <dt className="font-bold text-zinc-500">العميل</dt>
                    <dd className="font-extrabold">{selectedDiscount.customerName || "—"}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">الهاتف</dt>
                    <dd dir="ltr" className="font-extrabold">
                      {selectedDiscount.phone || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">قيمة الخصم</dt>
                    <dd className="font-extrabold text-amber-800">{selectedDiscount.discountAmount ?? "—"} ج.م</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">إجمالي الأوردر</dt>
                    <dd className="font-extrabold">{selectedDiscount.total || "—"} ج.م</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">الوكيلة</dt>
                    <dd className="font-extrabold">{selectedDiscount.assignedAgent?.name || "—"}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-zinc-500">الأوردر</dt>
                    <dd className="font-extrabold">
                      <Link
                        href={`/cs/orders/${selectedDiscount.id}`}
                        className="underline"
                        onClick={() => setOpen(false)}
                      >
                        #{selectedDiscount.wooOrderNumber}
                      </Link>
                    </dd>
                  </div>
                </dl>
                {decideMessage ? (
                  <p className="rounded-lg bg-[var(--cs-gold)]/20 px-2 py-1.5 text-[11px] font-bold">{decideMessage}</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={decideBusy}
                    onClick={() => void decideDiscount("approved")}
                    className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    موافقة على الخصم
                  </button>
                  <button
                    type="button"
                    disabled={decideBusy}
                    onClick={() => void decideDiscount("rejected")}
                    className="flex-1 rounded-xl bg-red-700 px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    رفض الخصم
                  </button>
                </div>
              </div>
            ) : !data || total === 0 ? (
              <p className="text-slate-500">لا توجد تنبيهات حالياً.</p>
            ) : isCsAdmin ? (
              <div className="space-y-4">
                {dutyBriefing ? (
                  <div>
                    <p className="font-extrabold text-[#14213D]">مهام اليوم</p>
                    <div className="mt-1 flex items-stretch gap-1 rounded-lg bg-[#deba83]/25 px-3 py-2.5 text-right font-bold">
                      <a href={dutyBriefing.href} className="min-w-0 flex-1 hover:underline">
                        <span className="block">أساسي: {dutyBriefing.primary.map((t) => t.name).join(" · ") || "—"}</span>
                        <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                          فرعي: {dutyBriefing.backup.map((t) => t.name).join(" · ") || "—"}
                          {" · افتح التقرير اليومي"}
                        </span>
                      </a>
                      <NotifDismissButton
                        onDismiss={() => void dismissNotif("duty_briefing", dutyBriefing.date)}
                      />
                    </div>
                  </div>
                ) : null}
                {pendingMaintenanceReceived.length ? (
                  <div>
                    <p className="font-extrabold text-[#14213D]">
                      مرتجعات مستلمة ({pendingMaintenanceReceived.length})
                    </p>
                    <ul className="mt-1 space-y-1.5">
                      {pendingMaintenanceReceived.map((row) => (
                        <li
                          key={`pmr-${row.id}`}
                          className="flex items-stretch gap-1 rounded-lg bg-[#14213D]/8 px-3 py-2.5 text-right font-bold"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block">{row.title || `مرتجعات مستلمة · ${row.actualCount}`}</span>
                            <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                              {row.day || "اليوم"}
                              {row.systemCount != null ? ` · السيستم ${row.systemCount}` : ""}
                              {row.agentName ? ` · ${row.agentName}` : ""}
                              {" · ادّي الكود لموظف الشحن"}
                            </span>
                          </div>
                          <NotifDismissButton
                            onDismiss={() => void dismissNotif("maintenance_received", String(row.id))}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {pendingDeposits.length ? (
                  <div>
                    <p className="font-extrabold text-emerald-700">طلب تأكيد ديبوزت ({pendingDeposits.length})</p>
                    <ul className="mt-1 space-y-1.5">
                      {pendingDeposits.map((o) => (
                        <li key={`pd-${o.id}`} className="flex items-stretch gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDiscount(null);
                              setSelectedDeposit(o);
                              setDecideMessage("");
                            }}
                            className="min-w-0 flex-1 rounded-lg bg-emerald-50 px-3 py-2.5 text-right font-bold hover:bg-emerald-100"
                          >
                            <span className="block">طلب تأكيد ديبوزت #{o.wooOrderNumber}</span>
                            <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                              {o.customerName || "عميل"} · {o.depositAmount ?? "?"} ج.م
                              {o.assignedAgent?.name ? ` · ${o.assignedAgent.name}` : ""}
                            </span>
                          </button>
                          <NotifDismissButton onDismiss={() => void dismissNotif("deposit", String(o.id))} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {pendingDiscounts.length ? (
                  <div>
                    <p className="font-extrabold text-amber-800">طلب خصم ({pendingDiscounts.length})</p>
                    <ul className="mt-1 space-y-1.5">
                      {pendingDiscounts.map((o) => (
                        <li key={`pdisc-${o.id}`} className="flex items-stretch gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDeposit(null);
                              setSelectedDiscount(o);
                              setDecideMessage("");
                            }}
                            className="min-w-0 flex-1 rounded-lg bg-amber-50 px-3 py-2.5 text-right font-bold hover:bg-amber-100"
                          >
                            <span className="block">طلب خصم #{o.wooOrderNumber}</span>
                            <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                              {o.customerName || "عميل"} · {o.discountAmount ?? "?"} ج.م
                              {o.assignedAgent?.name ? ` · ${o.assignedAgent.name}` : ""}
                            </span>
                          </button>
                          <NotifDismissButton onDismiss={() => void dismissNotif("discount", String(o.id))} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {pendingItemAdds.length ? (
                  <div>
                    <p className="font-extrabold text-[#14213D]">تعديل أصناف ({pendingItemAdds.length})</p>
                    <ul className="mt-1 space-y-1.5">
                      {pendingItemAdds.map((row) => (
                        <li key={`item-${row.id}`} className="flex items-stretch gap-1 rounded-lg bg-[#F8F4EA] px-2 py-1.5 text-right text-xs font-bold">
                          <Link href={`/cs/orders/${row.confirmationId}`} className="min-w-0 flex-1 block py-0.5" onClick={() => setOpen(false)}>
                            #{row.wooOrderNumber} · {row.kind === "remove" ? "إلغاء" : "إضافة"} {row.productName} · {row.lineTotal} ج.م
                          </Link>
                          <NotifDismissButton onDismiss={() => void dismissNotif("item_add", String(row.id))} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {scInbox.length ? (
                  <div>
                    <p className="font-extrabold text-[#14213D]">مراكز الصيانة ({scInbox.length})</p>
                    <ul className="mt-1 space-y-1.5">
                      {scInbox.map((row) => (
                        <li key={`sc-${row.id}`} className="flex items-stretch gap-1">
                          <Link
                            href={`/cs/centers/desk?ticket=${row.id}`}
                            className="min-w-0 flex-1 block rounded-lg bg-[#F8F4EA] px-3 py-2.5 text-right font-bold hover:bg-[#efe6d4]"
                            onClick={() => setOpen(false)}
                          >
                            <span className="block">{row.statusLabel} · {row.customerName}</span>
                            <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                              {row.centerName} · {row.productName} · <span dir="ltr">{row.customerPhone}</span>
                            </span>
                          </Link>
                          <NotifDismissButton
                            onDismiss={() => void dismissNotif(scInboxDismissKind(row.kind), String(row.id))}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.stockAlerts && data.stockAlerts.length ? (
                  <div>
                    <p className="font-bold text-amber-600">حد الأدنى للمخزون ({data.totals.stockAlerts || 0})</p>
                    <ul className="mt-1 space-y-1">
                      {data.stockAlerts.slice(0, 12).map((o) => (
                        <li key={`s-${o.id}`} className="flex items-stretch gap-1">
                          <Link
                            href="/cs/transfers?low=1"
                            className="min-w-0 flex-1 block rounded-lg bg-amber-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            {o.productName}
                            {o.model ? ` · ${o.model}` : ""} ({o.stockQuantity}/{o.threshold})
                          </Link>
                          <NotifDismissButton onDismiss={() => void dismissNotif("stock_alert", String(o.id))} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                {dutyBriefing ? (
                  <div>
                    <p className="font-extrabold text-[#14213D]">مهام اليوم</p>
                    <div className="mt-1 flex items-stretch gap-1 rounded-lg bg-[#deba83]/25 px-3 py-2.5 text-right font-bold">
                      <Link href={dutyBriefing.href} className="min-w-0 flex-1 hover:underline" onClick={() => setOpen(false)}>
                        <span className="block">أساسي: {dutyBriefing.primary.map((t) => t.name).join(" · ") || "—"}</span>
                        <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                          فرعي: {dutyBriefing.backup.map((t) => t.name).join(" · ") || "—"}
                          {" · افتح التقرير اليومي"}
                        </span>
                      </Link>
                      <NotifDismissButton
                        onDismiss={() => void dismissNotif("duty_briefing", dutyBriefing.date)}
                      />
                    </div>
                  </div>
                ) : null}
                {scInbox.length ? (
                  <div>
                    <p className="font-extrabold text-[#14213D]">مراكز الصيانة ({scInbox.length})</p>
                    <ul className="mt-1 space-y-1.5">
                      {scInbox.map((row) => (
                        <li key={`sc-${row.id}`} className="flex items-stretch gap-1">
                          <Link
                            href={`/cs/centers/desk?ticket=${row.id}`}
                            className="min-w-0 flex-1 block rounded-lg bg-[#F8F4EA] px-3 py-2.5 text-right font-bold hover:bg-[#efe6d4]"
                            onClick={() => setOpen(false)}
                          >
                            <span className="block">{row.statusLabel} · {row.customerName}</span>
                            <span className="mt-0.5 block text-[10px] font-bold text-zinc-600">
                              {row.centerName} · {row.productName} · <span dir="ltr">{row.customerPhone}</span>
                            </span>
                          </Link>
                          <NotifDismissButton
                            onDismiss={() => void dismissNotif(scInboxDismissKind(row.kind), String(row.id))}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {depositDecisions.length ? (
                  <div>
                    <p className="font-bold text-emerald-700">قرارات الديبوزت ({depositDecisions.length})</p>
                    <ul className="mt-1 space-y-1">
                      {depositDecisions.slice(0, 8).map((o) => (
                        <li key={`dep-${o.id}`} className="flex items-stretch gap-1">
                          <Link
                            href={`/cs/orders/${o.id}`}
                            className="min-w-0 flex-1 block rounded-lg bg-emerald-50 px-2 py-1.5 font-bold underline"
                            onClick={() => {
                              broadcastDepositDecision(o);
                              void markDepositSeenIds([o.id]);
                              setOpen(false);
                            }}
                          >
                            {o.decision === "approved" ? "تمت الموافقة" : "تم الرفض"} على ديبوزت #{o.wooOrderNumber}
                          </Link>
                          <NotifDismissButton
                            onDismiss={() => {
                              broadcastDepositDecision(o);
                              void markDepositSeenIds([o.id]);
                              void dismissNotif("deposit_decision", String(o.id));
                            }}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {discountDecisions.length ? (
                  <div>
                    <p className="font-bold text-amber-700">قرارات الخصم ({discountDecisions.length})</p>
                    <ul className="mt-1 space-y-1">
                      {discountDecisions.slice(0, 8).map((o) => (
                        <li key={`disc-${o.id}`} className="flex items-stretch gap-1">
                          <Link
                            href={`/cs/orders/${o.id}`}
                            className="min-w-0 flex-1 block rounded-lg bg-amber-50 px-2 py-1.5 font-bold underline"
                            onClick={() => {
                              broadcastDiscountDecision(o);
                              void markDiscountSeenIds([o.id]);
                              setOpen(false);
                            }}
                          >
                            {o.decision === "approved" ? "تمت الموافقة" : "تم الرفض"} على خصم #{o.wooOrderNumber}
                          </Link>
                          <NotifDismissButton
                            onDismiss={() => {
                              broadcastDiscountDecision(o);
                              void markDiscountSeenIds([o.id]);
                              void dismissNotif("discount_decision", String(o.id));
                            }}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.stockAlerts && data.stockAlerts.length ? (
                  <div>
                    <p className="font-bold text-amber-600">مخزون تحت الحد ({data.totals.stockAlerts || 0})</p>
                    <ul className="mt-1 space-y-1">
                      {data.stockAlerts.slice(0, 8).map((o) => (
                        <li key={`s-${o.id}`} className="flex items-stretch gap-1">
                          <Link
                            href="/cs/transfers?low=1"
                            className="min-w-0 flex-1 block rounded-lg bg-amber-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            {o.productName}
                            {o.model ? ` · ${o.model}` : ""} ({o.stockQuantity}/{o.threshold})
                          </Link>
                          <NotifDismissButton onDismiss={() => void dismissNotif("stock_alert", String(o.id))} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.customerReturnWaybills && data.customerReturnWaybills.length ? (
                  <div>
                    <p className="font-bold text-[#B45309]">
                      بوليصة عودة للعميل ({data.totals.customerReturnWaybills || 0})
                    </p>
                    <ul className="mt-1 space-y-1">
                      {data.customerReturnWaybills.slice(0, 8).map((o) => (
                        <li key={`crw-${o.trackingNumber}`} className="flex items-stretch gap-1">
                          <Link
                            href={
                              o.confirmationId
                                ? `/cs/orders/${o.confirmationId}`
                                : "/cs/maintenance?hub=inspect"
                            }
                            className="min-w-0 flex-1 block rounded-lg bg-amber-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            مطلوب بوليصة ليعود للعميل · #{o.wooOrderNumber}
                            {o.productName ? ` · ${o.productName}` : ""}
                          </Link>
                          <NotifDismissButton
                            onDismiss={() => void dismissNotif("customer_return_waybill", String(o.trackingNumber))}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.pendingMaintenance && data.pendingMaintenance.length ? (
                  <div>
                    <p className="font-bold text-[#E6B325]">
                      بانتظار فني الصيانة ({data.totals.pendingMaintenance || 0})
                    </p>
                    <ul className="mt-1 space-y-1">
                      {data.pendingMaintenance.slice(0, 8).map((o) => (
                        <li key={`pm-${o.trackingNumber}-${o.productId ?? "r"}`} className="flex items-stretch gap-1">
                          <Link
                            href="/cs/maintenance?hub=tech"
                            className="min-w-0 flex-1 block rounded-lg bg-yellow-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            #{o.wooOrderNumber}
                            {o.productName ? ` · ${o.productName}` : ""}
                          </Link>
                          <NotifDismissButton
                            onDismiss={() =>
                              void dismissNotif("maintenance", `${o.trackingNumber}:${o.productId ?? "r"}`)
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.handedToCarrier.length ? (
                  <div>
                    <p className="font-bold text-[var(--cs-gold)]">تسليم لشركة الشحن ({data.totals.handedToCarrier})</p>
                    <ul className="mt-1 space-y-1">
                      {data.handedToCarrier.slice(0, 8).map((o) => (
                        <li key={`h-${o.id}`}>
                          <Link
                            href={`/cs/orders/${o.id}`}
                            className="block rounded-lg bg-zinc-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            #{o.wooOrderNumber}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.confirmDelivery.length ? (
                  <div>
                    <p className="font-bold text-[var(--cs-navy)]">تأكيد التسليم للعميل ({data.totals.confirmDelivery})</p>
                    <ul className="mt-1 space-y-1">
                      {data.confirmDelivery.slice(0, 8).map((o) => (
                        <li key={`d-${o.id}`}>
                          <Link
                            href={`/cs/orders/${o.id}`}
                            className="block rounded-lg bg-zinc-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            #{o.wooOrderNumber}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {data.followUpDue.length ? (
                  <div>
                    <p className="font-bold text-[var(--cs-black)]">متابعة بعد 5 أيام ({data.totals.followUpDue})</p>
                    <ul className="mt-1 space-y-1">
                      {data.followUpDue.slice(0, 8).map((o) => (
                        <li key={`f-${o.id}`}>
                          <Link
                            href={`/cs/orders/${o.id}`}
                            className="block rounded-lg bg-zinc-50 px-2 py-1.5 underline"
                            onClick={() => setOpen(false)}
                          >
                            #{o.wooOrderNumber}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>
          {!selectedDeposit && !selectedDiscount ? (
            <div className="flex shrink-0 gap-2 border-t border-black/10 px-4 py-3">
              <Link
                href="/cs"
                className="flex-1 rounded-full bg-[var(--cs-navy)] px-3 py-2 text-center text-xs font-extrabold text-white"
                onClick={() => setOpen(false)}
              >
                الأوردرات
              </Link>
              <Link
                href="/cs/transfers"
                className="flex-1 rounded-full bg-[var(--cs-gold)] px-3 py-2 text-center text-xs font-extrabold text-black"
                onClick={() => setOpen(false)}
              >
                التحويلات
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    ) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (open) {
            setSelectedDeposit(null);
            setSelectedDiscount(null);
            setOpen(false);
          } else {
            openPanel();
          }
        }}
        className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold ${
          alertActive
            ? "animate-pulse bg-[#FCA311] text-black"
            : "border border-black/10 bg-zinc-50 text-[#14213D] hover:bg-zinc-100"
        }`}
        aria-label="جرس الإشعارات"
        aria-expanded={open}
      >
        <BellIcon className="h-5 w-5 shrink-0" />
        <span>إشعارات</span>
        {pendingDeposits.length > 0 ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#0D9488] px-1.5 text-[11px] font-extrabold text-white">
            ديبوزت {pendingDeposits.length}
          </span>
        ) : null}
        {pendingDiscounts.length > 0 ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#FCA311] px-1.5 text-[11px] font-extrabold text-black">
            خصم {pendingDiscounts.length}
          </span>
        ) : null}
        {pendingMaintenanceReceived.length > 0 ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#14213D] px-1.5 text-[11px] font-extrabold text-white">
            مرتجع {pendingMaintenanceReceived.length}
          </span>
        ) : null}
        {otherCount > 0 ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#8A8FA3] px-1.5 text-[11px] font-extrabold text-white">
            أخرى {otherCount}
          </span>
        ) : null}
      </button>
      {mounted ? createPortal(panel, document.body) : null}
    </>
  );
}

type CsNavMenuItem = {
  id: string;
  href: string;
  label: string;
  title?: string;
  active?: boolean;
};

function CsNavMenu({
  id,
  label,
  active,
  open,
  onOpenChange,
  items,
  menuWidth = 208,
  navClass,
}: {
  id: string;
  label: string;
  active: boolean;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  items: CsNavMenuItem[];
  menuWidth?: number;
  navClass: (active: boolean) => string;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearTimers() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    hoverTimer.current = null;
    closeTimer.current = null;
  }

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const margin = 8;
    function place() {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const left = Math.max(margin, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - margin));
      setPos({ top: rect.bottom + 4, left });
    }
    place();
    const frame = window.requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, menuWidth]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      onOpenChange(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, onOpenChange]);

  useEffect(() => () => clearTimers(), []);

  if (!items.length) return null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={navClass(active || open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={`cs-nav-menu-${id}`}
        onClick={() => {
          clearTimers();
          onOpenChange(!open);
        }}
        onMouseEnter={() => {
          clearTimers();
          hoverTimer.current = setTimeout(() => onOpenChange(true), 120);
        }}
        onMouseLeave={() => {
          clearTimers();
          closeTimer.current = setTimeout(() => onOpenChange(false), 160);
        }}
      >
        {label}
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={menuRef}
              id={`cs-nav-menu-${id}`}
              role="menu"
              dir="rtl"
              className="fixed z-[80] max-h-[70vh] overflow-y-auto rounded-xl bg-white p-1 text-sm font-bold text-[#14213D] shadow-lg ring-1 ring-black/10"
              style={{ top: pos.top, left: pos.left, width: menuWidth }}
              onMouseEnter={() => {
                clearTimers();
                onOpenChange(true);
              }}
              onMouseLeave={() => {
                clearTimers();
                closeTimer.current = setTimeout(() => onOpenChange(false), 160);
              }}
            >
              {items.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  role="menuitem"
                  title={item.title}
                  onClick={() => onOpenChange(false)}
                  className={`block rounded-lg px-3 py-2 hover:bg-[#F5F5F0] ${
                    item.active ? "bg-[#FCA311]/20 text-[#14213D]" : ""
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function CsHeader() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  useEffect(() => {
    setOpenMenuId(null);
  }, [pathname]);
  const agentName = session?.user?.name?.trim() || "مسؤول خدمة العملاء";
  const roles = session?.user?.csRoles?.length
    ? session.user.csRoles
    : session?.user?.csRole
      ? [session.user.csRole]
      : [];
  const isSupervisor = roles.includes("supervisor") || roles.includes("admin") || Boolean(session?.user?.csIsSupervisor);
  const isAdmin = roles.includes("admin") || Boolean(session?.user?.csIsAdmin);
  const isTransfers = roles.includes("transfers") || Boolean(session?.user?.csIsTransfers);
  const isShipping = roles.includes("shipping");
  const isAccounting = roles.includes("accounting") || roles.includes("admin") || Boolean(session?.user?.csIsAdmin);
  const isMaintenance = roles.includes("maintenance") || roles.includes("admin") || Boolean(session?.user?.csIsAdmin);
  const isMaintenanceTech = roles.includes("maintenance_tech") || roles.includes("admin") || Boolean(session?.user?.csIsAdmin);
  const canMaintenanceHub = isMaintenance || isMaintenanceTech || isAccounting;
  const isCourierSupervisor = roles.includes("courier_supervisor");
  const isCourier = roles.includes("courier");
  const isMonaCourier = roles.includes("mona_courier");
  const isScManager = roles.includes("sc_manager") || isAdmin;
  const isScStaff = roles.includes("sc_staff");
  const canScCenters = isAdmin || isScManager || isScStaff;
  const isHomeConfirm = roles.includes("home_confirm");
  const isStaff = roles.includes("staff");
  const canSeeOrders = roles.some(
    (role) =>
      role === "agent" ||
      role === "supervisor" ||
      role === "admin" ||
      role === "accounting" ||
      role === "home_confirm",
  );
  const isHomeConfirmOnly =
    isHomeConfirm &&
    !roles.includes("agent") &&
    !roles.includes("supervisor") &&
    !roles.includes("admin");
  const isStaffOnly =
    isStaff &&
    !canSeeOrders &&
    !isTransfers &&
    !isShipping &&
    !isMaintenance &&
    !isMaintenanceTech &&
    !isCourier &&
    !isCourierSupervisor &&
    !isMonaCourier &&
    !isScManager &&
    !isScStaff &&
    !isAdmin;
  const isTransfersOnly = isTransfers && !canSeeOrders && !isShipping;
  const canSettlement = isShipping || isSupervisor || isAdmin;
  /** حسابات رصيد/شحن تميمة: مش لسيد تميمة (shipping فقط) — للأدمن/المشرف/الحسابات. */
  const canTemimaLedgerAccounts = isSupervisor || isAdmin || isAccounting;
  const eidName = agentName.replace(/\s+/g, "");
  const isEidCourier = isMonaCourier && eidName.includes("عيد") && !eidName.includes("بورسعيد");
  const canPickShippingCompany = canPickOrderShippingCompany({
    isAdmin,
    username: csUsernameFromSessionEmail(session?.user?.email),
  });
  const canTemimaShippingValue = canTemimaLedgerAccounts || isEidCourier || canPickShippingCompany;
  const canTransfers = isTransfers || isSupervisor || isAdmin || Boolean(session?.user?.csCanAccessTransfers);
  const showOrdersQueue = (roles.length ? canSeeOrders : !isTransfersOnly && !isShipping) || isCourierSupervisor;
  const canBosta = isAdmin || (isSupervisor && !isCourierSupervisor);
  const canMonaAccounts = (isSupervisor || isAdmin) && !isCourierSupervisor;
  const canReportsMenu =
    isSupervisor ||
    isAdmin ||
    isAccounting ||
    isScManager ||
    canSettlement ||
    canTransfers ||
    canMaintenanceHub ||
    isMonaCourier;
  const reportLinks = csReportCatalog({
    isSupervisor,
    isAdmin,
    isAccounting,
    isScManager,
    canSettlement,
    canTransfers,
    canMaintenanceHub,
    canBosta,
    canMonaAccounts,
    isMonaCourier,
    isCourierSupervisor,
    canSeeOrders,
  });

  const navClass = (active: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 whitespace-nowrap ${
      active ? "bg-[var(--cs-gold)] text-black" : "bg-white/10 hover:bg-white/20"
    }`;

  const setMenuOpen = useCallback((id: string, next: boolean) => {
    setOpenMenuId((prev) => {
      if (next) return id;
      return prev === id ? null : prev;
    });
  }, []);

  const ordersItems: CsNavMenuItem[] = [
    ...(showOrdersQueue
      ? [{ id: "orders", href: "/cs", label: "الأوردرات", active: pathname === "/cs" }]
      : []),
    ...(isSupervisor
      ? [{ id: "assign", href: "/cs/assign", label: "توزيع", active: pathname.startsWith("/cs/assign") }]
      : []),
  ];

  const shippingItems: CsNavMenuItem[] = [
    ...((isAdmin || (isSupervisor && !isCourierSupervisor))
      ? [
          {
            id: "temima",
            href: "/cs/temima",
            label: "شيت سيد تميمة",
            active: pathname.startsWith("/cs/temima"),
          },
        ]
      : []),
    ...((isAdmin || isCourierSupervisor)
      ? [
          {
            id: "couriers",
            href: "/cs/couriers",
            label: "توزيع المناديب",
            active: pathname.startsWith("/cs/couriers"),
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            id: "courier",
            href: "/cs/courier",
            label: "المندوب",
            active: pathname === "/cs/courier" || pathname.startsWith("/cs/courier/"),
          },
        ]
      : []),
    ...(canMonaAccounts
      ? [
          {
            id: "mona-accounts",
            href: "/cs/mona-accounts",
            label: "مناديب المشرفة",
            active: pathname.startsWith("/cs/mona-accounts"),
          },
        ]
      : []),
    ...(canBosta
      ? [{ id: "bosta", href: "/cs/bosta", label: "لوحة بوسطة", active: pathname.startsWith("/cs/bosta") }]
      : []),
    ...(isAdmin
      ? [
          {
            id: "carriers",
            href: "/cs/carriers",
            label: "شركات الشحن",
            active: pathname.startsWith("/cs/carriers"),
          },
        ]
      : []),
  ];

  const maintenanceItems: CsNavMenuItem[] = [
    ...(canMaintenanceHub
      ? [
          {
            id: "maintenance",
            href: "/cs/maintenance",
            label: isMaintenanceTech && !isMaintenance && !isAccounting ? "فني الصيانة" : "الصيانة",
            active: pathname.startsWith("/cs/maintenance"),
          },
        ]
      : []),
    ...(canScCenters
      ? [
          {
            id: "centers",
            href: "/cs/centers",
            label: "مراكز الصيانة",
            active: pathname.startsWith("/cs/centers") && !pathname.startsWith("/cs/centers/desk"),
          },
          {
            id: "desk",
            href: "/cs/centers/desk",
            label: "الاستقبال",
            active: pathname.startsWith("/cs/centers/desk"),
          },
        ]
      : []),
  ];

  const accountsItems: CsNavMenuItem[] = [
    ...(canTransfers
      ? [
          {
            id: "transfers",
            href: "/cs/transfers",
            label: "التحويلات",
            active: pathname.startsWith("/cs/transfers"),
          },
        ]
      : []),
    ...(canTemimaLedgerAccounts
      ? [
          {
            id: "temima-balance",
            href: "/cs/settlement/temima-balance",
            label: "رصيد تميمة",
            active: pathname.startsWith("/cs/settlement/temima-balance"),
          },
        ]
      : []),
    ...(canTemimaShippingValue
      ? [
          {
            id: "temima-shipping",
            href: "/cs/settlement/temima-shipping",
            label: "قيمة شحن أوردرات",
            active: pathname.startsWith("/cs/settlement/temima-shipping"),
          },
        ]
      : []),
    ...(isAdmin
      ? [{ id: "users", href: "/cs/users", label: "المستخدمون", active: pathname.startsWith("/cs/users") }]
      : []),
  ];

  const reportsItems: CsNavMenuItem[] = reportLinks.map((item) => ({
    id: item.id,
    href: item.href,
    label: item.label,
    title: item.description,
    active: pathname === item.href || pathname.startsWith(`${item.href}?`),
  }));

  const tasksItems: CsNavMenuItem[] = [
    {
      id: "my-tasks",
      href: "/cs/my-tasks",
      label: "المهام الأساسية",
      active: pathname.startsWith("/cs/my-tasks"),
    },
    {
      id: "daily-report",
      href: "/cs/daily-report",
      label: "تقريري اليومي",
      active: pathname.startsWith("/cs/daily-report"),
    },
    ...((isSupervisor || isAdmin)
      ? [
          {
            id: "job-map",
            href: "/cs/job-map",
            label: "عرض المهام",
            active: pathname.startsWith("/cs/job-map"),
          },
          {
            id: "job-matrix",
            href: "/cs/job-matrix",
            label: "مصفوفة المهام",
            active: pathname.startsWith("/cs/job-matrix"),
          },
        ]
      : []),
  ];

  return (
    <header
      className="sticky top-0 z-50 overflow-visible border-b border-black/20 px-3 py-2.5 shadow-md sm:px-4 sm:py-3"
      style={{ background: "var(--cs-navy)" }}
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-2 text-white sm:gap-3">
        <div className="flex items-center justify-between gap-3 overflow-visible">
          <div className="min-w-0">
            <p className="truncate text-base font-extrabold tracking-tight sm:text-lg">مرحباً، {agentName}</p>
            <p className="text-[11px] text-white/70 sm:text-xs">
              {isCourierSupervisor
                ? "مشرف مناديب · توزيع أوردرات اليوم"
                : isStaffOnly
                  ? "موظف تشغيل · التقرير اليومي"
                : isHomeConfirmOnly
                  ? "تأكيدات منزل · أوردراتك"
                : isMonaCourier && !canSeeOrders
                  ? "مندوب المشرفة · أوردراتك"
                  : isCourier && !canSeeOrders
                  ? "مندوب · أوردراتك"
                  : isTransfersOnly
                ? "التحويلات · مخزون الموقع وحد الطلب"
                : isShipping
                  ? "حساب شحن · شيت سيد تميمة"
                  : isScManager && !canSeeOrders
                    ? "مدير مراكز الصيانة"
                    : isScStaff && !canSeeOrders
                      ? "موظف مراكز الصيانة"
                  : isAccounting && !isMaintenance && !isMaintenanceTech
                    ? "حسابات · كل الأوردرات"
                    : canMaintenanceHub && !canSeeOrders && !isTransfers && !isShipping
                      ? isMaintenanceTech && !isMaintenance
                        ? "فني الصيانة · المسلم للصيانة"
                        : "الصيانة · المرتجعات"
                      : "خدمة العملاء · الأوردرات والتحويلات"}
            </p>
          </div>
          <div className="shrink-0 overflow-visible">
            {/* Bell for ops roles + all staff (daily duty briefing). */}
            {isAdmin || isShipping || isMaintenanceTech || isScManager || isStaffOnly || !isCourier ? (
              <CsNotificationsBell />
            ) : null}
          </div>
        </div>
        <div className="-mx-1 flex flex-wrap items-center gap-2 px-1 pb-0.5 text-sm font-bold">
          <CsNavMenu
            id="orders"
            label="الأوردرات"
            active={pathname === "/cs" || pathname.startsWith("/cs/assign")}
            open={openMenuId === "orders"}
            onOpenChange={(next) => setMenuOpen("orders", next)}
            items={ordersItems}
            navClass={navClass}
          />
          <CsNavMenu
            id="shipping"
            label="شحن"
            active={
              pathname.startsWith("/cs/temima") ||
              pathname.startsWith("/cs/couriers") ||
              pathname === "/cs/courier" ||
              pathname.startsWith("/cs/courier/") ||
              pathname.startsWith("/cs/mona-accounts") ||
              pathname.startsWith("/cs/bosta") ||
              pathname.startsWith("/cs/carriers")
            }
            open={openMenuId === "shipping"}
            onOpenChange={(next) => setMenuOpen("shipping", next)}
            items={shippingItems}
            navClass={navClass}
          />
          <CsNavMenu
            id="maintenance"
            label="صيانة"
            active={pathname.startsWith("/cs/maintenance") || pathname.startsWith("/cs/centers")}
            open={openMenuId === "maintenance"}
            onOpenChange={(next) => setMenuOpen("maintenance", next)}
            items={maintenanceItems}
            navClass={navClass}
          />
          <CsNavMenu
            id="accounts"
            label="الحسابات"
            active={
              pathname.startsWith("/cs/transfers") ||
              pathname.startsWith("/cs/settlement") ||
              pathname.startsWith("/cs/users")
            }
            open={openMenuId === "accounts"}
            onOpenChange={(next) => setMenuOpen("accounts", next)}
            items={accountsItems}
            navClass={navClass}
          />
          {canReportsMenu ? (
            <CsNavMenu
              id="reports"
              label="تقارير"
              active={pathname.startsWith("/cs/reports") || openMenuId === "reports"}
              open={openMenuId === "reports"}
              onOpenChange={(next) => setMenuOpen("reports", next)}
              items={reportsItems}
              menuWidth={224}
              navClass={navClass}
            />
          ) : null}
          {isCourierSupervisor ? null : (
            <CsNavMenu
              id="tasks"
              label="المهام الأساسية"
              active={
                pathname.startsWith("/cs/my-tasks") ||
                pathname.startsWith("/cs/daily-report") ||
                pathname.startsWith("/cs/job-map") ||
                pathname.startsWith("/cs/job-matrix")
              }
              open={openMenuId === "tasks"}
              onOpenChange={(next) => setMenuOpen("tasks", next)}
              items={tasksItems}
              navClass={navClass}
            />
          )}
          {isCourier && !isCourierSupervisor ? (
            <Link href="/cs/couriers" className={navClass(pathname.startsWith("/cs/couriers"))}>
              أوردراتي
            </Link>
          ) : null}
          {isMonaCourier ? (
            <Link href="/cs/mona" className={navClass(pathname.startsWith("/cs/mona"))}>
              أوردراتي
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/cs/login" })}
            className="shrink-0 rounded-full bg-black/50 px-3 py-1.5 hover:bg-black/70"
          >
            خروج
          </button>
        </div>
      </div>
    </header>
  );
}

export function CsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/cs/login") {
    return (
      <div
        className="min-h-screen text-white"
        style={{ ...CS_VARS, background: "linear-gradient(160deg, #000000 0%, #14213D 55%, #000000 120%)" }}
      >
        {children}
        <CsPwaInstallPrompt />
      </div>
    );
  }

  if (pathname.startsWith("/cs/print/")) {
    return (
      <SessionProvider>
        <div className="bg-white text-black">{children}</div>
      </SessionProvider>
    );
  }

  return (
    <SessionProvider>
      <div
        className="cs-app min-h-screen text-[var(--cs-navy)]"
        dir="rtl"
        style={{ ...CS_VARS, background: "var(--cs-gray)" }}
      >
        <CsHeader />
        <main className="mx-auto max-w-7xl p-3 sm:p-6">{children}</main>
        <CsProfileGate />
        <CsPwaInstallPrompt />
      </div>
    </SessionProvider>
  );
}

export function CsLoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(event.currentTarget);
    const username = String(formData.get("username") || "").trim();
    const result = await signIn("cs-credentials", {
      email: username,
      password: formData.get("password"),
      redirect: false,
      callbackUrl: "/cs",
    });

    setLoading(false);

    if (result?.error) {
      setError("بيانات الدخول غير صحيحة.");
      return;
    }

    router.push("/cs");
    router.refresh();
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name") || "").trim();
    const username = String(formData.get("username") || "").trim();
    const password = String(formData.get("password") || "");
    const confirm = String(formData.get("confirm") || "");
    const department = String(formData.get("department") || "").trim();
    const workLocation = String(formData.get("workLocation") || "").trim();

    if (password !== confirm) {
      setLoading(false);
      setError("كلمتا المرور غير متطابقتين.");
      return;
    }

    const res = await fetch("/api/cs/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, username, password, department, workLocation }),
    });
    const data = (await res.json()) as { message?: string };

    if (!res.ok) {
      setLoading(false);
      setError(data.message || "تعذر إنشاء الحساب.");
      return;
    }

    const result = await signIn("cs-credentials", {
      email: username,
      password,
      redirect: false,
      callbackUrl: "/cs/my-tasks",
    });

    setLoading(false);

    if (result?.error) {
      setError("تم إنشاء الحساب لكن فشل الدخول. جرّب تبويب الدخول.");
      setMode("login");
      return;
    }

    router.push("/cs/my-tasks");
    router.refresh();
  }

  const inputClass =
    "rounded-xl border border-white/20 bg-black/40 px-4 py-3 outline-none focus:ring-2 focus:ring-[var(--cs-gold)]";

  return (
    <div className="mx-auto mt-12 w-full max-w-md px-4" style={CS_VARS}>
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl bg-white/10 p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError("");
          }}
          className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
            mode === "login" ? "bg-[var(--cs-gold)] text-black" : "text-white/80"
          }`}
        >
          دخول
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("register");
            setError("");
          }}
          className={`rounded-xl px-3 py-2 text-sm font-extrabold ${
            mode === "register" ? "bg-[var(--cs-gold)] text-black" : "text-white/80"
          }`}
        >
          إنشاء حساب
        </button>
      </div>

      {mode === "login" ? (
        <form
          onSubmit={handleLogin}
          className="grid gap-4 rounded-3xl border border-white/15 bg-[#14213D]/80 p-7 shadow-2xl backdrop-blur-md"
        >
          <div>
            <p className="text-sm font-bold text-[var(--cs-gold)]">Tooliano CS</p>
            <h1 className="mt-1 text-3xl font-extrabold">دخول خدمة العملاء</h1>
            <p className="mt-2 text-sm text-white/70">اليوزرنيم وكلمة المرور فقط.</p>
          </div>
          <label className="grid gap-2 text-sm font-bold">
            اليوزرنيم
            <input name="username" type="text" required autoComplete="username" className={inputClass} dir="ltr" />
          </label>
          <label className="grid gap-2 text-sm font-bold">
            كلمة المرور
            <input name="password" type="password" required className={inputClass} />
          </label>
          {error ? <p className="rounded-xl bg-red-500/25 px-3 py-2 text-sm text-red-100">{error}</p> : null}
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[var(--cs-gold)] px-4 py-3 text-sm font-extrabold text-black disabled:opacity-60"
          >
            {loading ? "جاري الدخول..." : "دخول"}
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleRegister}
          className="grid gap-4 rounded-3xl border border-white/15 bg-[#14213D]/80 p-7 shadow-2xl backdrop-blur-md"
        >
          <div>
            <p className="text-sm font-bold text-[var(--cs-gold)]">Tooliano CS</p>
            <h1 className="mt-1 text-3xl font-extrabold">إنشاء حساب موظف</h1>
            <p className="mt-2 text-sm text-white/70">لكل الموظفين: اسم + يوزرنيم + باسورد + القسم ومكان العمل.</p>
          </div>
          <label className="grid gap-2 text-sm font-bold">
            الاسم الظاهر
            <input name="name" type="text" required minLength={2} className={inputClass} placeholder="مثال: سارة" />
          </label>
          <label className="grid gap-2 text-sm font-bold">
            اليوزرنيم
            <input
              name="username"
              type="text"
              required
              minLength={2}
              autoComplete="username"
              className={inputClass}
              dir="ltr"
              placeholder="sara"
            />
          </label>
          <label className="grid gap-2 text-sm font-bold">
            القسم
            <select name="department" required className={inputClass} defaultValue="">
              <option value="" disabled>
                اختر القسم
              </option>
              <option value="خدمة عملاء">خدمة عملاء</option>
              <option value="مودريشن">مودريشن</option>
              <option value="إدخال فواتير ومراجعة طلبات">إدخال فواتير ومراجعة طلبات</option>
              <option value="تغليف">تغليف</option>
              <option value="شحن وتسليمات">شحن وتسليمات</option>
              <option value="مخازن">مخازن</option>
              <option value="مساندة">مساندة</option>
              <option value="أخرى">أخرى</option>
            </select>
          </label>
          <label className="grid gap-2 text-sm font-bold">
            مكان العمل
            <select name="workLocation" required className={inputClass} defaultValue="">
              <option value="" disabled>
                اختر المكان
              </option>
              <option value="المصنع">المصنع</option>
              <option value="المخازن">المخازن</option>
              <option value="المنزل">المنزل</option>
            </select>
          </label>
          <label className="grid gap-2 text-sm font-bold">
            كلمة المرور
            <input name="password" type="password" required minLength={6} className={inputClass} />
          </label>
          <label className="grid gap-2 text-sm font-bold">
            تأكيد كلمة المرور
            <input name="confirm" type="password" required minLength={6} className={inputClass} />
          </label>
          {error ? <p className="rounded-xl bg-red-500/25 px-3 py-2 text-sm text-red-100">{error}</p> : null}
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[var(--cs-gold)] px-4 py-3 text-sm font-extrabold text-black disabled:opacity-60"
          >
            {loading ? "جاري الإنشاء..." : "إنشاء الحساب والدخول"}
          </button>
        </form>
      )}
    </div>
  );
}
