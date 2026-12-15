"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";

import {
  CS_CHECKLIST_ITEMS,
  CS_FOLLOWUP_ITEMS,
  SHIPPING_COMPANY_LABEL,
  type CsChecklistAnswerInput,
  validateChecklistAnswers,
} from "@/lib/cs/checklist";
import { CsFulfillmentPanel } from "../fulfillment-panel";
import { effectivePaymentState, formatCairoOrderDateTime, paymentStateBadge } from "@/lib/cs/order-window";
import { BostaPlaceSelect } from "@/components/cs/bosta-place-select";
import {
  encodeBostaCityNote,
  encodeBostaDistrictNote,
  parseBostaCityId,
  parseBostaDistrictId,
} from "@/lib/cs/bosta-place-ids";
import { governorateAddressConflict } from "@/lib/cs/place-conflict";
import { OrderSalahiaChip } from "@/components/cs/order-salahia";
import {
  NumberedNotesField,
  appendNumberedNoteLine,
  focusNotesEnd,
  initialNumberedNotes,
  shouldActivateNumberedNote,
} from "@/components/cs/numbered-notes-field";
import { ReturnTrackDrawer } from "@/components/cs/return-track-line";
import {
  BOSTA_TRACK_STAGES,
  bostaTrackMarker,
  getBostaStatusLabelAr,
  normalizeBostaStatus,
  type BostaTrackEvent,
} from "@/lib/shipping/bosta-zones";
const DEPOSIT_TO_OPTIONS = [
  { phone: "01000260262", method: "wallet" as const, label: "01000260262 — محفظة" },
  { phone: "01000260262", method: "instapay" as const, label: "01000260262 — انستا" },
  { phone: "01037333490", method: "wallet" as const, label: "01037333490 — محفظة" },
  { phone: "01037333490", method: "instapay" as const, label: "01037333490 — انستا" },
];

type DepositMethod = "wallet" | "instapay" | "";

type Snapshot = {
  customerName?: string;
  phone?: string;
  phone2?: string;
  address?: string;
  governorate?: string;
  area?: string;
  paymentMethod?: string;
  paymentMethodId?: string | null;
  paymentState?: "awaiting_payment" | "paid" | "cod";
  datePaid?: string | null;
  total?: string;
  waybillTotal?: string;
  currency?: string;
  number?: string;
  status?: string;
  wooStatus?: string;
  trackingNumber?: string | null;
  freeShippingHint?: string;
  dateCreated?: string;
  items?: Array<{ name: string; quantity: number; total: string; sku?: string }>;
  fulfillmentKind?: string;
  parentConfirmationId?: number;
  parentWooOrderNumber?: string;
  homeConfirmNote?: string | null;
  customerNote?: string | null;
};

type AnswerState = {
  confirmed: boolean;
  value: string;
  note: string;
  yesNo: "" | "yes" | "no";
};

type Props = {
  confirmationId: number;
  status: string;
  snapshot: Snapshot | null;
  initialAnswers: Array<{ itemKey: string; confirmed: boolean; value: string | null; note: string | null }>;
  followUp?: {
    handedToCarrier: boolean;
    deliveredToCustomer: boolean;
    customerFollowUp: boolean;
  };
  shippingCompany?: string | null;
  temimaShippingLabel?: string | null;
  sokanyWaybill?: boolean;
  trackingNumber?: string | null;
  bostaStatus?: string | null;
  bostaShippingFee?: number | null;
  bostaSyncedAt?: string | null;
  bostaSyncError?: string | null;
  waybillPrinted?: boolean;
  depositAmount?: number | null;
  depositPaid?: boolean;
  depositPayMethod?: string | null;
  depositFromNumber?: string | null;
  depositInstapayName?: string | null;
  depositToPhone?: string | null;
  depositToMethod?: string | null;
  depositPaidAt?: string | null;
  depositProofUrl?: string | null;
  depositApprovalStatus?: string | null;
  discountApprovalStatus?: string | null;
  postCancel?: {
    invoice: "before" | "after" | "";
    systemNo: string | null;
    refundPaid: boolean;
    at: string | null;
  };
  confirmedAt?: string | null;
  confirmationEditedAt?: string | null;
  orderTotalDelta?: number | null;
  canApproveItems?: boolean;
  canEditSavedInfo?: boolean;
  /** Temima sheet day for this order is frozen (print lock or freeze button). */
  temimaSheetFrozen?: boolean;
  maintenanceTechNote?: string | null;
  fulfillmentKind?: string | null;
  parentConfirmationId?: number | null;
  hasReturnChildren?: boolean;
};

function makeDepositToKey(phone: string, method: string) {
  return `${phone}:${method}`;
}

function parseDepositToKey(key: string): { phone: string; method: DepositMethod } {
  const [phone = "", method = ""] = key.split(":");
  if (method === "wallet" || method === "instapay") return { phone, method };
  return { phone: "", method: "" };
}

function splitOrderTotalDelta(value: number | null | undefined): {
  sign: "plus" | "minus";
  amount: string;
} {
  if (value == null || !Number.isFinite(value) || value === 0) return { sign: "plus", amount: "" };
  return { sign: value < 0 ? "minus" : "plus", amount: String(Math.abs(value)) };
}

function parseDepositPaidParts(iso: string | null | undefined): {
  day: string;
  hour: string;
  minute: string;
  period: "morning" | "evening" | "";
} {
  if (!iso) return { day: "", hour: "", minute: "", period: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { day: "", hour: "", minute: "", period: "" };
  const hour24 = d.getHours();
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    day: String(d.getDate()),
    hour: String(hour12),
    minute: pad(d.getMinutes()),
    period: hour24 < 12 ? "morning" : "evening",
  };
}

/** Build ISO from day-of-month + 12-hour clock (صباحاً / مساءً) using the current year and month. */
function buildPaidAtIsoFromDayTime(
  dayStr: string,
  hourStr: string,
  minuteStr: string,
  period: "morning" | "evening" | "",
): { ok: true; iso: string } | { ok: false; message: string } {
  const day = Number(dayStr);
  const hour12 = Number(hourStr);
  const minute = Number(minuteStr);
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return { ok: false, message: "أدخل يوم الدفع (1–31)." };
  }
  if (!String(hourStr || "").trim() || !String(minuteStr || "").trim()) {
    return { ok: false, message: "أدخل ساعة ودقيقة الدفع." };
  }
  if (!Number.isInteger(hour12) || hour12 < 1 || hour12 > 12 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return { ok: false, message: "وقت الدفع غير صالح." };
  }
  if (period !== "morning" && period !== "evening") {
    return { ok: false, message: "اختَر صباحاً أو مساءً." };
  }
  const hour24 = period === "morning" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const candidate = new Date(year, month, day, hour24, minute, 0, 0);
  if (candidate.getMonth() !== month || candidate.getDate() !== day) {
    return { ok: false, message: "اليوم غير موجود في الشهر الحالي." };
  }
  return { ok: true, iso: candidate.toISOString() };
}

function buildInitial(answers: Props["initialAnswers"], snapshot: Snapshot | null): Record<string, AnswerState> {
  const map: Record<string, AnswerState> = {};
  for (const item of [...CS_CHECKLIST_ITEMS, ...CS_FOLLOWUP_ITEMS]) {
    const existing = answers.find((a) => a.itemKey === item.key);
    let value = existing?.value || "";
    let yesNo: "" | "yes" | "no" = "";
    if (item.type === "yes_no_extra") {
      if (value === "no") yesNo = "no";
      else if (value === "yes" || existing?.note) yesNo = "yes";
    }
    if (!value) {
      if (item.key === "customer_name") value = snapshot?.customerName || "";
      if (item.key === "address_complete") value = snapshot?.address || "";
      if (item.key === "governorate_confirm") value = snapshot?.governorate || "";
      if (item.key === "area_confirm") value = snapshot?.area || "";
      if (item.key === "primary_phone") value = snapshot?.phone || "";
      if (item.key === "invoice_total") {
        // Prefer post-discount waybillTotal when present (e.g. after admin approval).
        const amount = String(snapshot?.waybillTotal || snapshot?.total || "").trim();
        value = `${amount} ${snapshot?.currency || "EGP"}`.trim();
      }
    }
    map[item.key] = {
      confirmed: Boolean(existing?.confirmed),
      value,
      note: existing?.note || "",
      yesNo,
    };
  }
  return map;
}

function formatTrackAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ar-EG", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function currentTrackEvent(status: string, events: BostaTrackEvent[]) {
  const key = normalizeBostaStatus(status);
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (normalizeBostaStatus(events[index]?.status) === key) return events[index];
  }
  return events.length ? events[events.length - 1] : null;
}

function BostaTrackLine({
  status,
  events,
  trackingNumber,
  hideEvents,
}: {
  status: string;
  events: BostaTrackEvent[];
  trackingNumber: string;
  hideEvents: boolean;
}) {
  const shownEvents = hideEvents ? [] : events;
  const marker = bostaTrackMarker(status, shownEvents);
  const spot = shownEvents.length ? currentTrackEvent(status, shownEvents) : null;
  const liveLabel = status ? getBostaStatusLabelAr(status) : "";
  const spotText = spot
    ? [spot.place, spot.at ? formatTrackAt(spot.at) : ""].filter(Boolean).join(" · ")
    : "";

  return (
    <section className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/15">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-extrabold text-[#14213D]">تتبع بوسطة</p>
        {trackingNumber.trim() ? (
          <p className="text-xs font-bold text-[#14213D]/70" dir="ltr">
            {trackingNumber.trim()}
          </p>
        ) : null}
      </div>
      {!trackingNumber.trim() ? (
        <p className="mt-2 text-sm font-bold text-[#14213D]/70">لسه مفيش بوليصة</p>
      ) : (
        <>
          <div className="relative mt-3 overflow-x-auto pb-1">
          <div className="pointer-events-none absolute inset-x-8 top-3.5 h-0.5 bg-[#14213D]/15" />
          <ol className="relative flex gap-1">
            {BOSTA_TRACK_STAGES.map((label, index) => {
              const done = marker.exception
                ? marker.reached >= 0 && index <= marker.reached
                : marker.active >= 0 && index < marker.active;
              const current = index === marker.active;
              return (
                <li key={label} className="flex min-w-24 flex-1 flex-col items-center text-center">
                  <span
                    className={`relative z-10 grid size-7 place-items-center rounded-full text-[11px] font-extrabold ${
                      current
                        ? "bg-[#FCA311] text-black ring-2 ring-[#14213D]"
                        : done
                          ? "bg-[#14213D] text-white"
                          : "bg-[#E5E5E5] text-[#14213D]/40"
                    }`}
                  >
                    {done ? "✓" : index + 1}
                  </span>
                  <span
                    className={`mt-1 text-[10px] font-extrabold leading-4 ${
                      current || done ? "text-[#14213D]" : "text-[#14213D]/40"
                    }`}
                  >
                    {label}
                  </span>
                  {current ? (
                    <span className="mt-1 text-[10px] font-bold leading-4 text-[#14213D]">
                      الآن
                      {liveLabel && liveLabel !== label ? ` · ${liveLabel}` : ""}
                      {spotText ? ` · ${spotText}` : ""}
                    </span>
                  ) : null}
                </li>
              );
            })}
            {marker.exception ? (
              <li className="flex min-w-28 flex-1 flex-col items-center text-center">
                <span className="relative z-10 grid size-7 place-items-center rounded-full bg-red-700 text-[11px] font-extrabold text-white ring-2 ring-red-900">
                  !
                </span>
                <span className="mt-1 text-[10px] font-extrabold leading-4 text-red-800">{liveLabel}</span>
                <span className="mt-1 text-[10px] font-bold leading-4 text-red-800">
                  الآن{spotText ? ` · ${spotText}` : ""}
                </span>
              </li>
            ) : null}
          </ol>
          </div>
          {!hideEvents && events.length ? (
            <ol className="mt-3 grid gap-1 border-t border-[#14213D]/10 pt-2 text-xs font-bold text-[#14213D]">
              {events.map((event, index) => (
                <li key={`${event.at}-${event.status}-${index}`} className="flex flex-wrap justify-between gap-2">
                  <span>
                    {event.label}
                    {event.place ? ` — ${event.place}` : ""}
                  </span>
                  {event.at ? (
                    <span className="text-[#14213D]/60" dir="ltr">
                      {formatTrackAt(event.at)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
        </>
      )}
    </section>
  );
}

export function CsCallSheet({
  confirmationId,
  status,
  snapshot: initialSnapshot,
  initialAnswers,
  followUp,
  shippingCompany,
  temimaShippingLabel = null,
  sokanyWaybill = false,
  trackingNumber: initialTracking,
  bostaStatus: initialBostaStatus,
  bostaShippingFee: initialBostaFee,
  bostaSyncedAt: initialBostaSyncedAt,
  bostaSyncError: initialBostaError,
  waybillPrinted: initialWaybillPrinted,
  depositAmount: initialDepositAmount,
  depositPaid: initialDepositPaid,
  depositPayMethod: initialDepositPayMethod,
  depositFromNumber: initialDepositFromNumber,
  depositInstapayName: initialDepositInstapayName,
  depositToPhone: initialDepositToPhone,
  depositToMethod: initialDepositToMethod,
  depositPaidAt: initialDepositPaidAt,
  depositApprovalStatus: initialDepositApprovalStatus,
  discountApprovalStatus: initialDiscountApprovalStatus,
  postCancel,
  confirmedAt,
  confirmationEditedAt,
  orderTotalDelta: initialOrderTotalDelta,
  canApproveItems = false,
  canEditSavedInfo = false,
  temimaSheetFrozen = false,
  maintenanceTechNote = null,
  fulfillmentKind = null,
  parentConfirmationId: _parentConfirmationId = null,
  hasReturnChildren = false,
}: Props) {
  const [liveStatus, setLiveStatus] = useState(status);
  const confirmed = liveStatus === "CONFIRMED";
  const showFollowUp = confirmed || Boolean(postCancel?.at);
  const sheetLockedForViewer = temimaSheetFrozen && !canEditSavedInfo;
  const lockedShipping = String(shippingCompany || "").trim() || null;

  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [splitControls, setSplitControls] = useState<{
    canSplit: boolean;
    open: () => void;
    hasPackages: boolean;
    printBusy: boolean;
    printablePackages: Array<{ packageIndex: number; tracking: string; printed: boolean }>;
    printPackage: (packageIndex: number) => void;
    printAll: () => void;
  } | null>(null);
  const [createBostaControls, setCreateBostaControls] = useState<{
    canCreate: boolean;
    create: () => void;
    busy: boolean;
  } | null>(null);
  const [answers, setAnswers] = useState(() => {
    const base = buildInitial(initialAnswers, initialSnapshot);
    if (lockedShipping) {
      base.shipping_company.value = lockedShipping;
      base.shipping_company.confirmed = true;
    }
    return base;
  });
  const [fu, setFu] = useState({
    handedToCarrier: Boolean(followUp?.handedToCarrier),
    deliveredToCustomer: Boolean(followUp?.deliveredToCustomer),
    customerFollowUp: Boolean(followUp?.customerFollowUp),
  });
  const [trackingNumber, setTrackingNumber] = useState(
    () => String(initialTracking || initialSnapshot?.trackingNumber || "").trim(),
  );
  const [bostaStatus, setBostaStatus] = useState(initialBostaStatus || "");
  const [bostaFee, setBostaFee] = useState<number | null>(initialBostaFee ?? null);
  const [bostaSyncedAt, setBostaSyncedAt] = useState(initialBostaSyncedAt || "");
  const [bostaError, setBostaError] = useState(initialBostaError || "");
  const [bostaCod, setBostaCod] = useState<number | null>(null);
  const [bostaLastEvent, setBostaLastEvent] = useState("");
  const [bostaEvents, setBostaEvents] = useState<BostaTrackEvent[]>([]);

  useEffect(() => {
    setLiveStatus(status);
  }, [status, confirmationId]);

  useEffect(() => {
    if (lockedShipping !== "bosta") return;
    const ac = new AbortController();
    void fetch(`/api/cs/confirmations/${confirmationId}/bosta`, { method: "POST", signal: ac.signal })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          message?: string;
          trackingNumber?: string | null;
          bostaStatus?: string | null;
          bostaShippingFee?: number | null;
          bostaSyncedAt?: string | null;
          bostaSyncError?: string | null;
          cod?: number | null;
          lastEvent?: string | null;
          governorate?: string | null;
          events?: BostaTrackEvent[];
        };
        if (!res.ok) {
          setBostaEvents([]);
          setBostaError(data.message || data.bostaSyncError || "تعذر جلب بوليصة بوسطة.");
          return;
        }
        if (data.trackingNumber) setTrackingNumber(data.trackingNumber);
        if (data.bostaStatus) setBostaStatus(data.bostaStatus);
        if (data.bostaShippingFee !== undefined && data.bostaShippingFee !== null) setBostaFee(data.bostaShippingFee);
        if (data.bostaSyncedAt) setBostaSyncedAt(data.bostaSyncedAt);
        if (data.cod !== undefined && data.cod !== null) setBostaCod(data.cod);
        if (data.lastEvent) setBostaLastEvent(data.lastEvent);
        setBostaEvents(Array.isArray(data.events) ? data.events : []);
        const bostaGov = String(data.governorate || "").trim();
        if (bostaGov) {
          // Prefer site/Woo governorate; only adopt Bosta label when site value is unusable.
          let applied = false;
          setSnapshot((prev) => {
            if (!prev) return prev;
            const siteGov = String(prev.governorate || "").trim();
            const siteGovOk = Boolean(siteGov) && siteGov !== "غير محدد" && !/^EG-?\d/i.test(siteGov);
            if (siteGovOk) return prev;
            applied = true;
            return { ...prev, governorate: bostaGov };
          });
          if (applied) {
            setAnswers((prev) => ({
              ...prev,
              governorate_confirm: {
                confirmed: true,
                value: bostaGov,
                note: prev.governorate_confirm?.note || "",
                yesNo: prev.governorate_confirm?.yesNo || "",
              },
            }));
          }
        }
        setBostaError(data.bostaSyncError || "");
      })
        .catch((error: unknown) => {
        if (ac.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setBostaEvents([]);
        setBostaError("تعذر الاتصال لجلب بوليصة بوسطة.");
      });
    return () => ac.abort();
  }, [confirmationId, initialTracking, lockedShipping]);

  useEffect(() => {
    if (status === "CONFIRMED" || status === "FAILED_CONTACT" || status === "CANCELLED") return;
    const ac = new AbortController();
    void fetch(`/api/cs/confirmations/${confirmationId}/start`, { method: "POST", signal: ac.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { confirmation?: { customerSnapshot?: Snapshot | null } };
        if (data.confirmation?.customerSnapshot) setSnapshot(data.confirmation.customerSnapshot);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [confirmationId, status]);
  const [waybillPrinted, setWaybillPrinted] = useState(Boolean(initialWaybillPrinted));
  const [depositAmount, setDepositAmount] = useState(() => {
    if (initialDepositAmount === null || initialDepositAmount === undefined) return "";
    return String(initialDepositAmount);
  });
  const [depositApprovalStatus, setDepositApprovalStatus] = useState(() => {
    const s = String(initialDepositApprovalStatus || "").trim().toLowerCase();
    if (s === "pending" || s === "approved" || s === "rejected") return s;
    return initialDepositPaid ? "approved" : "none";
  });
  const depositDecisionLockRef = useRef<"approved" | "rejected" | null>(
    String(initialDepositApprovalStatus || "").trim().toLowerCase() === "approved" || initialDepositPaid
      ? "approved"
      : String(initialDepositApprovalStatus || "").trim().toLowerCase() === "rejected"
        ? "rejected"
        : null,
  );
  // Live sync: first admin approve must update the open sheet without remount/second request.
  useEffect(() => {
    function applyDepositDecision(status: string, amount?: number | null) {
      const next = String(status || "").trim().toLowerCase();
      if (next !== "pending" && next !== "approved" && next !== "rejected" && next !== "none") return;
      if ((next === "pending" || next === "none") && depositDecisionLockRef.current) return;
      if (next === "approved" || next === "rejected") depositDecisionLockRef.current = next;
      setDepositApprovalStatus((prev) => {
        if (prev !== next && next === "approved") setMessage("تمت الموافقة على الديبوزت.");
        if (prev !== next && next === "rejected") setMessage("تم رفض الديبوزت.");
        return next;
      });
      if (amount != null && Number.isFinite(Number(amount))) {
        setDepositAmount(String(amount));
      }
    }

    function onDepositDecision(event: Event) {
      const detail = (event as CustomEvent<{ confirmationId?: number; decision?: string; depositAmount?: number | null }>).detail;
      if (!detail || Number(detail.confirmationId) !== Number(confirmationId)) return;
      const decision = String(detail.decision || "").trim().toLowerCase();
      if (decision !== "approved" && decision !== "rejected") return;
      applyDepositDecision(decision, detail.depositAmount);
    }

    async function pullDepositStatus() {
      if (!confirmationId) return;
      try {
        const res = await fetch(`/api/cs/confirmations/${confirmationId}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          depositApprovalStatus?: string | null;
          depositPaid?: boolean | null;
          depositAmount?: number | null;
        };
        const status = String(data.depositApprovalStatus || "").trim().toLowerCase();
        if (status === "approved" || status === "rejected") {
          applyDepositDecision(status, data.depositAmount);
        } else if ((status === "pending" || status === "none") && !depositDecisionLockRef.current) {
          setDepositApprovalStatus(status);
        }
      } catch {
        // ignore transient poll errors
      }
    }

    window.addEventListener("cs:deposit-decision", onDepositDecision);
    const onVisible = () => {
      if (document.visibilityState === "visible") void pullDepositStatus();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);

    let timer: ReturnType<typeof setInterval> | null = null;
    if (depositApprovalStatus === "pending" && !depositDecisionLockRef.current) {
      void pullDepositStatus();
      timer = setInterval(() => void pullDepositStatus(), 4_000);
    }

    return () => {
      window.removeEventListener("cs:deposit-decision", onDepositDecision);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearInterval(timer);
    };
  }, [confirmationId, depositApprovalStatus]);
  const [depositPayMethod, setDepositPayMethod] = useState<DepositMethod>(() => {
    const m = String(initialDepositPayMethod || "").trim();
    return m === "wallet" || m === "instapay" ? m : "";
  });
  const [depositFromNumber, setDepositFromNumber] = useState(
    () => String(initialDepositFromNumber || "").trim(),
  );
  const [depositInstapayName, setDepositInstapayName] = useState(
    () => String(initialDepositInstapayName || "").trim(),
  );
  const [depositToKey, setDepositToKey] = useState(() => {
    const phone = String(initialDepositToPhone || "").trim();
    const method = String(initialDepositToMethod || "").trim();
    if (phone && (method === "wallet" || method === "instapay")) return makeDepositToKey(phone, method);
    return "";
  });
  const paidParts = parseDepositPaidParts(initialDepositPaidAt);
  const [depositPaidDay, setDepositPaidDay] = useState(() => paidParts.day);
  const [depositPaidHour, setDepositPaidHour] = useState(() => paidParts.hour);
  const [depositPaidMinute, setDepositPaidMinute] = useState(() => paidParts.minute);
  const [depositPaidPeriod, setDepositPaidPeriod] = useState<"morning" | "evening" | "">(() => paidParts.period);
  const [requestingApproval, setRequestingApproval] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [cancelledAfterSave, setCancelledAfterSave] = useState(
    () => status === "CANCELLED" || Boolean(postCancel?.at),
  );
  const [cancelReasonPrompt, setCancelReasonPrompt] = useState<null | {
    kind: "cancel" | "cancel_after_save";
  }>(null);
  const [cancelReasonText, setCancelReasonText] = useState("");
  const initialDelta = splitOrderTotalDelta(initialOrderTotalDelta);
  const [discountAmount, setDiscountAmount] = useState(() =>
    initialDelta.sign === "minus" ? initialDelta.amount : "",
  );
  const [discountApprovalStatus, setDiscountApprovalStatus] = useState(() => {
    const s = String(initialDiscountApprovalStatus || "").trim().toLowerCase();
    if (s === "pending" || s === "approved" || s === "rejected") return s;
    return initialDelta.sign === "minus" && initialDelta.amount ? "approved" : "none";
  });
  const [liveApprovedDiscountAmount, setLiveApprovedDiscountAmount] = useState(() => {
    if (initialDelta.sign === "minus" && initialDelta.amount) {
      const n = Number(initialDelta.amount);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    return null;
  });
  const discountDecisionLockRef = useRef<"approved" | "rejected" | null>(
    String(initialDiscountApprovalStatus || "").trim().toLowerCase() === "approved" ||
      (initialDelta.sign === "minus" && Boolean(initialDelta.amount))
      ? "approved"
      : String(initialDiscountApprovalStatus || "").trim().toLowerCase() === "rejected"
        ? "rejected"
        : null,
  );
  // Live sync: first admin approve must update the open sheet without remount/second request.
  useEffect(() => {
    function applyDiscountDecision(status: string, orderTotalDelta?: number | null) {
      const next = String(status || "").trim().toLowerCase();
      if (next !== "pending" && next !== "approved" && next !== "rejected" && next !== "none") return;
      if ((next === "pending" || next === "none") && discountDecisionLockRef.current) return;
      if (next === "approved" || next === "rejected") discountDecisionLockRef.current = next;
      setDiscountApprovalStatus((prev) => {
        if (prev !== next && next === "approved") setMessage("تمت الموافقة على الخصم.");
        if (prev !== next && next === "rejected") setMessage("تم رفض الخصم.");
        return next;
      });
      if (orderTotalDelta != null && Number.isFinite(Number(orderTotalDelta))) {
        const delta = Number(orderTotalDelta);
        if (delta < 0) {
          const amount = Math.abs(delta);
          setLiveApprovedDiscountAmount(amount);
          setDiscountAmount(String(amount));
        }
      }
    }

    function onDiscountDecision(event: Event) {
      const detail = (
        event as CustomEvent<{
          confirmationId?: number;
          decision?: string;
          discountAmount?: number | null;
          orderTotalDelta?: number | null;
        }>
      ).detail;
      if (!detail || Number(detail.confirmationId) !== Number(confirmationId)) return;
      const decision = String(detail.decision || "").trim().toLowerCase();
      if (decision !== "approved" && decision !== "rejected") return;
      const deltaFromAmount =
        detail.discountAmount != null && Number.isFinite(Number(detail.discountAmount))
          ? -Math.abs(Number(detail.discountAmount))
          : detail.orderTotalDelta;
      applyDiscountDecision(decision, deltaFromAmount);
    }

    async function pullDiscountStatus() {
      if (!confirmationId) return;
      try {
        const res = await fetch(`/api/cs/confirmations/${confirmationId}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          discountApprovalStatus?: string | null;
          orderTotalDelta?: number | null;
        };
        const status = String(data.discountApprovalStatus || "").trim().toLowerCase();
        if (status === "approved" || status === "rejected") {
          applyDiscountDecision(status, data.orderTotalDelta);
        } else if ((status === "pending" || status === "none") && !discountDecisionLockRef.current) {
          setDiscountApprovalStatus(status);
        }
      } catch {
        // ignore transient poll errors
      }
    }

    window.addEventListener("cs:discount-decision", onDiscountDecision);
    const onVisible = () => {
      if (document.visibilityState === "visible") void pullDiscountStatus();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);

    let timer: ReturnType<typeof setInterval> | null = null;
    if (discountApprovalStatus === "pending" && !discountDecisionLockRef.current) {
      void pullDiscountStatus();
      timer = setInterval(() => void pullDiscountStatus(), 4_000);
    }

    return () => {
      window.removeEventListener("cs:discount-decision", onDiscountDecision);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearInterval(timer);
    };
  }, [confirmationId, discountApprovalStatus]);
  const [requestingDiscountApproval, setRequestingDiscountApproval] = useState(false);
  const [extraPhoneOpen, setExtraPhoneOpen] = useState(() => {
    const extra = initialAnswers.find((a) => a.itemKey === "extra_phone");
    if (String(extra?.value || "").trim()) return true;
    const legacy = initialAnswers.find((a) => a.itemKey === "alt_phone");
    if (legacy && legacy.value !== "no" && String(legacy.note || "").trim()) return true;
    return Boolean(String(snapshot?.phone2 || "").trim());
  });
  const [extraPhone, setExtraPhone] = useState(() => {
    const extra = initialAnswers.find((a) => a.itemKey === "extra_phone");
    const fromExtra = String(extra?.value || "").trim();
    if (fromExtra) return fromExtra;
    const legacy = initialAnswers.find((a) => a.itemKey === "alt_phone");
    if (legacy && legacy.value !== "no") {
      const fromLegacy = String(legacy.note || "").trim();
      if (fromLegacy) return fromLegacy;
    }
    return String(snapshot?.phone2 || "").trim();
  });
  const [missing, setMissing] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [itemQuery, setItemQuery] = useState("");
  const [itemHits, setItemHits] = useState<Array<{ id: number; name: string; price: string; sku: string; displayCode: string }>>([]);
  const [itemQty, setItemQty] = useState("1");
  const [pendingAdds, setPendingAdds] = useState<
    Array<{
      id: number;
      kind: "add" | "remove";
      productName: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
      status: string;
      wooProductId: number;
    }>
  >([]);
  const [itemBusy, setItemBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sheetDayPrompt, setSheetDayPrompt] = useState<{
    message: string;
    finalize: boolean;
    failContact: boolean;
    cancelOrder: boolean;
  } | null>(null);

  const when = formatCairoOrderDateTime(snapshot?.dateCreated);
  const savedWhen = confirmedAt ? formatCairoOrderDateTime(confirmedAt) : null;
  const editedWhen = confirmationEditedAt ? formatCairoOrderDateTime(confirmationEditedAt) : null;
  const wooTotal = Number(String(snapshot?.total || "").replace(/,/g, ""));
  const discountAbs = Number(String(discountAmount).replace(/,/g, "").trim());
  const signedDelta =
    !String(discountAmount).trim() || !Number.isFinite(discountAbs) || discountAbs <= 0 ? 0 : -discountAbs;
  const adjustedTotal = Math.max(0, (Number.isFinite(wooTotal) ? wooTotal : 0) + signedDelta);
  const typedDeposit = Number(depositAmount.replace(/,/g, "").trim());
  const depositPayLabel =
    depositAmount.trim() !== "" && Number.isFinite(typedDeposit) && typedDeposit > 0
      ? typedDeposit + 0.001 >= adjustedTotal
        ? "مدفوع بالكامل"
        : "مدفوع جزئي"
      : null;
  const approvedDepositAmount =
    depositApprovalStatus === "approved" && Number.isFinite(typedDeposit) && typedDeposit > 0
      ? Math.min(adjustedTotal, typedDeposit)
      : 0;
  const collectibleTotal = Math.max(0, adjustedTotal - approvedDepositAmount);
  const displayOrderValue = approvedDepositAmount > 0 ? collectibleTotal : signedDelta === 0 ? snapshot?.total : adjustedTotal;
  // After save: keep recorded fields editable for all carriers (incl. Bosta).
  // Only freeze when Temima sheet is locked for non-admins.
  const lockRecorded = showFollowUp && sheetLockedForViewer;
  const paymentState = effectivePaymentState({
    paymentMethod: snapshot?.paymentMethod,
    paymentMethodId: snapshot?.paymentMethodId,
    wooStatus: snapshot?.wooStatus || snapshot?.status,
    datePaid: snapshot?.datePaid,
    paymentState: snapshot?.paymentState,
  });
  const payBadge = paymentStateBadge(paymentState);
  const canCancelAfterSave =
    showFollowUp &&
    !cancelledAfterSave &&
    !fu.handedToCarrier &&
    liveStatus === "CONFIRMED" &&
    !sheetLockedForViewer;

  // When discount is approved, keep invoice_total on the post-discount amount (unless agent typed a custom total).
  useEffect(() => {
    if (discountApprovalStatus !== "approved") return;
    if (!Number.isFinite(adjustedTotal)) return;
    const currency = snapshot?.currency || "EGP";
    const nextVal = `${adjustedTotal} ${currency}`.trim();
    setAnswers((prev) => {
      const currentRaw = String(prev.invoice_total?.value || "").trim();
      const current = Number(currentRaw.replace(/[^\d.]/g, ""));
      const woo = Number(String(snapshot?.total || "").replace(/[^\d.]/g, ""));
      if (
        currentRaw &&
        Number.isFinite(current) &&
        Number.isFinite(woo) &&
        Math.abs(current - woo) > 0.02 &&
        Math.abs(current - adjustedTotal) > 0.02
      ) {
        return prev;
      }
      if (currentRaw === nextVal) return prev;
      return {
        ...prev,
        invoice_total: {
          confirmed: true,
          value: nextVal,
          note: prev.invoice_total?.note || "",
          yesNo: prev.invoice_total?.yesNo || "",
        },
      };
    });
    setSnapshot((prev) => {
      if (!prev) return prev;
      const stamped = String(adjustedTotal);
      if (String(prev.waybillTotal || "") === stamped) return prev;
      return { ...prev, waybillTotal: stamped };
    });
  }, [discountApprovalStatus, adjustedTotal, snapshot?.currency, snapshot?.total]);

  const payloadAnswers: CsChecklistAnswerInput[] = useMemo(() => {
    const base = CS_CHECKLIST_ITEMS.map((item) => {
      const state = answers[item.key];
      if (item.key === "shipping_company" && lockedShipping) {
        return {
          itemKey: item.key,
          confirmed: true,
          value: lockedShipping,
          note: null,
          yesNo: null,
        };
      }
      return {
        itemKey: item.key,
        confirmed: state.confirmed,
        value: item.type === "yes_no_extra" ? state.yesNo || null : state.value || null,
        note: item.type === "yes_no_extra" ? state.note || null : state.note || null,
        yesNo: item.type === "yes_no_extra" ? state.yesNo || null : null,
      };
    });
    const phone = extraPhoneOpen ? extraPhone.trim() : "";
    base.push({
      itemKey: "extra_phone",
      confirmed: Boolean(phone),
      value: phone || null,
      note: null,
      yesNo: null,
    });
    return base;
  }, [answers, lockedShipping, extraPhone, extraPhoneOpen]);

  function update(key: string, patch: Partial<AnswerState>) {
    setAnswers((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  async function save(
    finalize: boolean,
    failContact = false,
    cancelOrder = false,
    sheetDayChoice?: "previous" | "today",
    cancelReason?: string,
  ) {
    if (saving) return;
    setSaving(true);
    setMessage("");
    if (sheetDayChoice) setSheetDayPrompt(null);
    const cancelReasonTrimmed = String(cancelReason || "").trim();
    if (cancelOrder && !cancelReasonTrimmed) {
      setSaving(false);
      setMessage("اكتب سبب الإلغاء.");
      return;
    }
    if (finalize && !failContact && !cancelOrder && !confirmed) {
      if (!lockedShipping) {
        setSaving(false);
        setMessage("يجب أن تحدد المشرفة شركة الشحن أولاً من قائمة الأوردرات.");
        setMissing(["shipping_company"]);
        return;
      }
      const validation = validateChecklistAnswers(payloadAnswers, {
        shippingCompany: lockedShipping,
      });
      setMissing(validation.missing);
      if (!validation.ok) {
        setSaving(false);
        setMessage(
          lockedShipping === "bosta" || lockedShipping === "eid" || lockedShipping === "momen"
            ? "لازم شركة الشحن تكون محددة قبل الحفظ النهائي."
            : "استكمل البنود الناقصة قبل الحفظ النهائي.",
        );
        return;
      }
    }

    const to = parseDepositToKey(depositToKey);

    let liveDepositStatus = depositApprovalStatus;
    let liveDepositAmount = Number(depositAmount.replace(/,/g, "").trim());
    let liveDiscountStatus = discountApprovalStatus;
    if (finalize && !failContact && !cancelOrder && !showFollowUp) {
      try {
        const liveRes = await fetch(`/api/cs/confirmations/${confirmationId}`, { cache: "no-store" });
        if (liveRes.ok) {
          const live = (await liveRes.json()) as {
            depositApprovalStatus?: string | null;
            depositAmount?: number | null;
          };
          const liveStatus = String(live.depositApprovalStatus || "").trim().toLowerCase();
          if (liveStatus === "approved" || liveStatus === "rejected" || liveStatus === "pending" || liveStatus === "none") {
            liveDepositStatus = liveStatus;
            if (liveStatus === "approved" || liveStatus === "rejected") {
              depositDecisionLockRef.current = liveStatus;
            }
            setDepositApprovalStatus(liveStatus);
          }
          if (live.depositAmount != null && Number.isFinite(Number(live.depositAmount))) {
            liveDepositAmount = Number(live.depositAmount);
            if (depositAmount.trim() === "") setDepositAmount(String(live.depositAmount));
          }
        }
      } catch {
        // Keep the local decision if the live read fails; the server still checks approval.
      }
      const typedDepositNow = Number(depositAmount.replace(/,/g, "").trim());
      const hasDeposit =
        (depositAmount.trim() !== "" && Number.isFinite(typedDepositNow) && typedDepositNow > 0) ||
        (liveDepositStatus === "approved" && Number.isFinite(liveDepositAmount) && liveDepositAmount > 0);
      if (hasDeposit) {
        const typedForMatch =
          depositAmount.trim() !== "" && Number.isFinite(typedDepositNow) && typedDepositNow > 0
            ? typedDepositNow
            : liveDepositAmount;
        const matchesApproved =
          liveDepositStatus === "approved" &&
          Number.isFinite(liveDepositAmount) &&
          Math.abs(liveDepositAmount - typedForMatch) < 0.001;
        if (!matchesApproved) {
          setSaving(false);
          setMessage(
            liveDepositStatus === "approved"
              ? "اطلب الموافقة على قيمة الديبوزت الجديدة."
              : "لا يُحفظ الأوردر قبل موافقة الديبوزت.",
          );
          return;
        }
      }
      let liveDiscountAmount =
        liveApprovedDiscountAmount != null && Number.isFinite(liveApprovedDiscountAmount)
          ? liveApprovedDiscountAmount
          : null;
      try {
        const liveDiscRes = await fetch(`/api/cs/confirmations/${confirmationId}`, { cache: "no-store" });
        if (liveDiscRes.ok) {
          const live = (await liveDiscRes.json()) as {
            discountApprovalStatus?: string | null;
            orderTotalDelta?: number | null;
          };
          const liveStatus = String(live.discountApprovalStatus || "").trim().toLowerCase();
          if (
            liveStatus === "approved" ||
            liveStatus === "rejected" ||
            liveStatus === "pending" ||
            liveStatus === "none"
          ) {
            liveDiscountStatus = liveStatus;
            if (liveStatus === "approved" || liveStatus === "rejected") {
              discountDecisionLockRef.current = liveStatus;
            }
            setDiscountApprovalStatus(liveStatus);
          }
          if (live.orderTotalDelta != null && Number.isFinite(Number(live.orderTotalDelta))) {
            const delta = Number(live.orderTotalDelta);
            if (delta < 0) {
              liveDiscountAmount = Math.abs(delta);
              setLiveApprovedDiscountAmount(liveDiscountAmount);
              if (discountAmount.trim() === "") setDiscountAmount(String(liveDiscountAmount));
            }
          }
        }
      } catch {
        // Keep the local decision if the live read fails; the server still checks approval.
      }
      const typedDiscount = Number(discountAmount.replace(/,/g, "").trim());
      const hasDiscount =
        (discountAmount.trim() !== "" && Number.isFinite(typedDiscount) && typedDiscount > 0) ||
        (liveDiscountStatus === "approved" &&
          liveDiscountAmount != null &&
          Number.isFinite(liveDiscountAmount) &&
          liveDiscountAmount > 0);
      if (hasDiscount) {
        const typedForMatch =
          discountAmount.trim() !== "" && Number.isFinite(typedDiscount) && typedDiscount > 0
            ? typedDiscount
            : liveDiscountAmount ?? 0;
        const matchesApproved =
          liveDiscountStatus === "approved" &&
          liveDiscountAmount != null &&
          Number.isFinite(liveDiscountAmount) &&
          liveDiscountAmount > 0 &&
          Math.abs(liveDiscountAmount - typedForMatch) < 0.001;
        if (!matchesApproved) {
          setSaving(false);
          setMessage(
            liveDiscountStatus === "approved"
              ? "اطلب الموافقة على قيمة الخصم الجديدة."
              : "لا يُحفظ الأوردر قبل موافقة الخصم.",
          );
          return;
        }
      }
    }

    const res = await fetch(`/api/cs/confirmations/${confirmationId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: payloadAnswers,
        finalize: showFollowUp ? false : finalize,
        failContact,
        cancelOrder,
        failReason: failContact ? "لم يرد" : cancelOrder ? cancelReasonTrimmed : undefined,
        trackingNumber,
        waybillPrinted,
        depositAmount:
          depositAmount.trim() !== ""
            ? depositAmount.trim()
            : liveDepositStatus === "approved" && Number.isFinite(liveDepositAmount) && liveDepositAmount > 0
              ? String(liveDepositAmount)
              : null,
        depositPayMethod: depositPayMethod || null,
        depositFromNumber: depositFromNumber.trim() || null,
        depositInstapayName: depositPayMethod === "instapay" ? depositInstapayName.trim() || null : null,
        depositToPhone: to.phone || null,
        depositToMethod: to.method || null,
        orderTotalDelta:
          liveDiscountStatus === "approved" && signedDelta < 0
            ? signedDelta
            : discountAmount.trim() === ""
              ? null
              : undefined,
        followUp: showFollowUp ? fu : undefined,
        sheetDayChoice,
      }),
    });
    const data = (await res.json()) as {
      message?: string;
      missing?: string[];
      needsSheetDayChoice?: boolean;
      bostaMessage?: string | null;
      trackingNumber?: string | null;
      bostaStatus?: string | null;
      bostaShippingFee?: number | null;
      bostaSyncedAt?: string | null;
      bostaSyncError?: string | null;
      cod?: number | null;
      lastEvent?: string | null;
    };
    setSaving(false);

    if (data.needsSheetDayChoice) {
      setSheetDayPrompt({
        message: data.message || "الشيت كان مقفول على الأوردر في يوم سابق.",
        finalize,
        failContact,
        cancelOrder,
      });
      return;
    }

    if (!res.ok) {
      setMissing(data.missing || []);
      setMessage(data.message || "تعذر الحفظ.");
      return;
    }

    if (data.trackingNumber) {
      setTrackingNumber(data.trackingNumber);
      setSnapshot((prev) => (prev ? { ...prev, trackingNumber: data.trackingNumber } : prev));
    }
    if (data.bostaStatus) setBostaStatus(data.bostaStatus);
    if (data.bostaShippingFee !== undefined && data.bostaShippingFee !== null) setBostaFee(data.bostaShippingFee);
    if (data.bostaSyncedAt) setBostaSyncedAt(data.bostaSyncedAt);
    if (data.bostaSyncError !== undefined) setBostaError(data.bostaSyncError || "");
    if (data.cod !== undefined && data.cod !== null) setBostaCod(data.cod);
    if (data.lastEvent) setBostaLastEvent(data.lastEvent);
    // Save succeeded even if an existing Bosta update warned — create AWB is a separate action.
    if (data.bostaMessage || data.trackingNumber) setWaybillPrinted(false);
    const bostaNote = data.bostaSyncError
      ? ` تنبيه بوسطة: ${data.bostaMessage || data.bostaSyncError}`
      : data.bostaMessage
        ? ` ${data.bostaMessage}`
        : "";

    if (showFollowUp) {
      if (cancelledAfterSave) {
        setCancelledAfterSave(false);
        setLiveStatus("CONFIRMED");
        setMessage(("تم إرجاع الأوردر بعد الإلغاء." ) + bostaNote);
        return;
      }
      setMessage((data.bostaSyncError ? "تم حفظ المتابعة." : data.bostaMessage || "تم حفظ المتابعة.") + bostaNote);
      return;
    }

    setMessage(
      (finalize
        ? failContact
          ? "تم تسجيل: لم يرد."
          : cancelOrder
            ? "تم تسجيل: لاغى."
            : "تم تأكيد الطلب."
        : "تم حفظ المسودة.") + bostaNote,
    );
    if (finalize && (failContact || cancelOrder)) {
      window.location.href = "/cs";
      return;
    }
    if (finalize && !failContact && !cancelOrder) {
      setLiveStatus("CONFIRMED");
    }
  }

  function openCancelReasonPrompt(kind: "cancel" | "cancel_after_save") {
    if (saving) return;
    if (kind === "cancel_after_save" && !canCancelAfterSave) return;
    setCancelReasonText("");
    setCancelReasonPrompt({ kind });
    setMessage("");
  }

  async function confirmCancelReason() {
    if (saving || !cancelReasonPrompt) return;
    const reason = cancelReasonText.trim();
    if (!reason) {
      setMessage("اكتب سبب الإلغاء.");
      return;
    }
    const kind = cancelReasonPrompt.kind;
    setCancelReasonPrompt(null);
    if (kind === "cancel") {
      await save(true, false, true, undefined, reason);
      return;
    }
    setSaving(true);
    setMessage("");
    const res = await fetch(`/api/cs/confirmations/${confirmationId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cancelAfterSave: true, failReason: reason }),
    });
    const data = (await res.json()) as { message?: string };
    setSaving(false);
    if (!res.ok) {
      setMessage(data.message || "تعذر الإلغاء بعد الحفظ.");
      return;
    }
    setCancelledAfterSave(true);
    setMessage("تم الإلغاء بعد الحفظ.");
    window.setTimeout(() => {
      window.location.href = "/cs";
    }, 600);
  }

  const inputCls =
    "w-full rounded-lg border border-[#E5E5E5] bg-white px-2 py-1.5 text-xs font-bold text-[#14213D]";
  const compactBtn = "rounded-lg px-2.5 py-1 text-[11px] font-extrabold";
  useEffect(() => {
    let stop = false;
    void fetch(`/api/cs/confirmations/${confirmationId}/item-add`)
      .then((res) => res.json())
      .then((data: { adds?: typeof pendingAdds }) => {
        if (!stop) setPendingAdds(data.adds || []);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [confirmationId]);

  useEffect(() => {
    const query = itemQuery.trim();
    if (query.length < 2) {
      setItemHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void fetch(`/api/products/search?q=${encodeURIComponent(query)}`)
        .then((res) => res.json())
        .then((data: { products?: Array<{ id: number; name: string; price: string; sku?: string; displayCode?: string }> }) => {
          setItemHits(
            (data.products || []).map((product) => ({
              id: product.id,
              name: product.name,
              price: String(product.price || "0"),
              sku: product.sku || "",
              displayCode: product.displayCode || product.sku || "",
            })),
          );
        })
        .catch(() => setItemHits([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [itemQuery]);

  async function requestItem(body: {
    kind: "add" | "remove";
    wooProductId: number;
    productName: string;
    quantity: number;
    unitPrice: number;
  }) {
    setItemBusy(true);
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/item-add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { message?: string; adds?: typeof pendingAdds };
    setItemBusy(false);
    setMessage(data.message || (res.ok ? "اتبعت الطلب." : "تعذر إرسال الطلب."));
    if (!res.ok) return;
    const listed = await fetch(`/api/cs/confirmations/${confirmationId}/item-add`);
    const next = (await listed.json()) as { adds?: typeof pendingAdds };
    setPendingAdds(next.adds || []);
    setItemQuery("");
    setItemHits([]);
  }

  async function decideItem(id: number, decision: "approved" | "rejected") {
    setItemBusy(true);
    const res = await fetch(`/api/cs/item-adds/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    const data = (await res.json()) as { message?: string };
    setItemBusy(false);
    setMessage(data.message || (res.ok ? "تم." : "تعذر حفظ القرار."));
    if (res.ok && decision === "approved") window.location.reload();
    if (res.ok && decision === "rejected") {
      setPendingAdds((rows) => rows.map((row) => (row.id === id ? { ...row, status: "rejected" } : row)));
    }
  }

  const checklistVisible = CS_CHECKLIST_ITEMS.filter((item) => item.key !== "shipping_company");

  function infoCards(locked: boolean) {
    return checklistVisible.map((item) => {
          if (item.key === "area_confirm") return null;
          const state = answers[item.key];
          const isMissing =
            missing.includes(item.key) ||
            (item.key === "governorate_confirm" && missing.includes("area_confirm"));
          const isPlacePair = item.key === "governorate_confirm";
          return (
            <div
              key={item.key}
              className={`flex cursor-pointer flex-col rounded-xl bg-white p-1.5 shadow-sm ring-2 ${
                isMissing ? "ring-red-500" : "ring-[#E5E5E5]"
              } ${isPlacePair ? "sm:col-span-2" : ""}`}
              onClick={(event) => {
                if (locked) return;
                const target = event.target as HTMLElement;
                if (target.closest("input, textarea, select, button, a, label")) return;
                update(item.key, { confirmed: !state.confirmed });
                if (isPlacePair) {
                  update("area_confirm", {
                    confirmed: !answers.area_confirm?.confirmed,
                  });
                }
              }}
            >
              <label className="flex items-center justify-between gap-1">
                <span className="min-w-0 text-xs font-extrabold leading-4 text-[#14213D]">
                  {isPlacePair ? "تأكيد المحافظة والمنطقة (بوسطة)" : item.label}
                </span>
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-[#FCA311]"
                  checked={
                    isPlacePair
                      ? Boolean(state.confirmed && answers.area_confirm?.confirmed)
                      : state.confirmed
                  }
                  disabled={locked}
                  onChange={(e) => {
                    update(item.key, { confirmed: e.target.checked });
                    if (isPlacePair) update("area_confirm", { confirmed: e.target.checked });
                  }}
                />
              </label>
              {item.help && item.type !== "confirm_only" && !isPlacePair ? (
                <p className="mt-0.5 line-clamp-1 text-[10px] leading-4 text-[#14213D]/60">{item.help}</p>
              ) : null}
              <div className="mt-1 space-y-1">
                {isPlacePair ? (
                  <BostaPlaceSelect
                    disabled={locked}
                    selectClassName={inputCls}
                    governorate={answers.governorate_confirm?.value || ""}
                    area={answers.area_confirm?.value || ""}
                    cityId={parseBostaCityId(answers.governorate_confirm?.note)}
                    districtId={parseBostaDistrictId(answers.area_confirm?.note)}
                    onChange={(next) => {
                      update("governorate_confirm", {
                        value: next.governorate,
                        confirmed: Boolean(next.governorate.trim()),
                        note: encodeBostaCityNote(next.cityId),
                      });
                      update("area_confirm", {
                        value: next.area,
                        confirmed: Boolean(next.area.trim()),
                        note: encodeBostaDistrictNote(next.districtId),
                      });
                    }}
                  />
                ) : null}
                {isPlacePair &&
                governorateAddressConflict({
                  governorate: answers.governorate_confirm?.value || snapshot?.governorate,
                  address: answers.address_complete?.value || snapshot?.address,
                }).conflict ? (
                  <p className="text-[10px] font-bold text-red-700">
                    {
                      governorateAddressConflict({
                        governorate: answers.governorate_confirm?.value || snapshot?.governorate,
                        address: answers.address_complete?.value || snapshot?.address,
                      }).message
                    }
                  </p>
                ) : null}
                {isPlacePair ? null : item.key === "address_complete" ? (
                  <textarea
                    disabled={locked}
                    rows={Math.min(4, Math.max(1, Math.ceil(state.value.trim().length / 36) || 1))}
                    dir={/[\u0600-\u06FF]/.test(state.value) ? "rtl" : "ltr"}
                    value={state.value}
                    onChange={(e) => update(item.key, { value: e.target.value })}
                    className={`${inputCls} resize-none leading-5`}
                  />
                ) : item.type === "confirm_text" ? (
                  <>
                    <div className="flex items-center gap-1">
                      <input
                        disabled={locked}
                        value={state.value}
                        onChange={(e) => update(item.key, { value: e.target.value })}
                        className={`${inputCls} flex-1`}
                      />
                      {item.key === "primary_phone" && !locked ? (
                        <button
                          type="button"
                          aria-label={extraPhoneOpen ? "إزالة التليفون الإضافي" : "إضافة تليفون آخر"}
                          onClick={() => {
                            if (extraPhoneOpen) {
                              setExtraPhoneOpen(false);
                              setExtraPhone("");
                            } else {
                              setExtraPhoneOpen(true);
                            }
                          }}
                          className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#14213D] text-sm font-extrabold text-white"
                        >
                          {extraPhoneOpen ? "−" : "+"}
                        </button>
                      ) : null}
                    </div>
                    {item.key === "primary_phone" && extraPhoneOpen ? (
                      <input
                        disabled={locked}
                        dir="ltr"
                        value={extraPhone}
                        onChange={(e) => setExtraPhone(e.target.value)}
                        placeholder="تليفون آخر"
                        className={inputCls}
                      />
                    ) : null}
                  </>
                ) : null}
                {item.type === "choice" ? (
                  <select
                    disabled={locked}
                    value={state.value}
                    onChange={(e) =>
                      update(item.key, { value: e.target.value, confirmed: Boolean(e.target.value) })
                    }
                    className={inputCls}
                  >
                    <option value="">اختر...</option>
                    {(item.choices || []).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : null}
                {item.type === "yes_no_extra" ? (
                  <>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => update(item.key, { yesNo: "yes", confirmed: false })}
                        className={`flex-1 rounded-lg py-1 text-xs font-extrabold disabled:opacity-70 ${
                          state.yesNo === "yes" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
                        }`}
                      >
                        نعم
                      </button>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => update(item.key, { yesNo: "no", confirmed: true, note: "" })}
                        className={`flex-1 rounded-lg py-1 text-xs font-extrabold disabled:opacity-70 ${
                          state.yesNo === "no" ? "bg-black text-white" : "bg-[#E5E5E5] text-[#14213D]"
                        }`}
                      >
                        لا
                      </button>
                    </div>
                    {state.yesNo === "yes" ? (
                      <input
                        disabled={locked}
                        value={state.note}
                        onChange={(e) => update(item.key, { note: e.target.value })}
                        placeholder="بديل"
                        className={inputCls}
                      />
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>
          );
        });
  }

  function discountCard(locked: boolean) {
    const canSendDiscount =
      !locked &&
      !requestingDiscountApproval &&
      discountApprovalStatus !== "pending" &&
      Boolean(discountAmount.trim()) &&
      Number(discountAmount.replace(/,/g, "")) > 0;

    async function sendDiscountApproval() {
      setRequestingDiscountApproval(true);
      setMessage("");
      const res = await fetch(`/api/cs/confirmations/${confirmationId}/discount-approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discountAmount: discountAmount.trim() }),
      });
      const data = (await res.json()) as {
        message?: string;
        status?: string;
        discountAmount?: number;
      };
      setRequestingDiscountApproval(false);
      if (!res.ok) {
        setMessage(data.message || "تعذر إرسال طلب الخصم.");
        return;
      }
      const status = String(data.status || "").trim().toLowerCase();
      if (status === "approved") {
        discountDecisionLockRef.current = "approved";
        setDiscountApprovalStatus("approved");
        const amount = Number(data.discountAmount);
        if (Number.isFinite(amount) && amount > 0) {
          setLiveApprovedDiscountAmount(amount);
          setDiscountAmount(String(amount));
        }
        setMessage("الخصم معتمد بنفس القيمة.");
        return;
      }
      discountDecisionLockRef.current = null;
      setDiscountApprovalStatus("pending");
      setMessage("تم إرسال طلب الخصم للأدمن.");
    }

    async function cancelPendingDiscount() {
      setRequestingDiscountApproval(true);
      setMessage("");
      const res = await fetch(`/api/cs/confirmations/${confirmationId}/discount-approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const data = (await res.json()) as { message?: string };
      setRequestingDiscountApproval(false);
      if (!res.ok) {
        setMessage(data.message || "تعذر إلغاء طلب الخصم.");
        return;
      }
      discountDecisionLockRef.current = null;
      setLiveApprovedDiscountAmount(null);
      setDiscountApprovalStatus("none");
      setDiscountAmount("");
      setMessage("اتلغى طلب الخصم. تقدر تحفظ من غير خصم.");
    }

    return (
      <div className="flex h-full flex-col justify-between rounded-xl bg-[#FCA311]/15 p-1.5 shadow-sm ring-2 ring-inset ring-[#FCA311]">
        <div>
          <p className="text-xs font-extrabold text-[#14213D]">خصم</p>
          <p className="mt-0.5 text-[10px] font-bold text-[#14213D]/60">اختياري — بموافقة الأدمن</p>
          <input
            disabled={locked}
            dir="ltr"
            inputMode="decimal"
            value={discountAmount}
            onChange={(e) => {
              setDiscountAmount(e.target.value.replace(/[^\d.]/g, ""));
              if (discountApprovalStatus === "approved" || discountApprovalStatus === "rejected") {
                discountDecisionLockRef.current = null;
                setLiveApprovedDiscountAmount(null);
                setDiscountApprovalStatus("none");
              }
            }}
            placeholder="قيمة الخصم"
            className={`${inputCls} mt-1`}
          />
          <p className="mt-1 text-[10px] font-bold text-[#14213D]/70">
            بعد الخصم: {Number.isFinite(adjustedTotal) ? adjustedTotal : "—"} ج.م
          </p>
          <div className="mt-1 rounded-lg bg-white/70 px-2 py-1 text-[10px] font-bold text-[#14213D]">
            {discountApprovalStatus === "pending"
              ? "بانتظار موافقة الأدمن"
              : discountApprovalStatus === "approved"
                ? "معتمد"
                : discountApprovalStatus === "rejected"
                  ? "مرفوض"
                  : "لم يُطلب موافقة بعد"}
          </div>
        </div>
        <div className="mt-2 grid gap-1">
          <button
            type="button"
            disabled={!canSendDiscount}
            onClick={() => void sendDiscountApproval()}
            className="w-full rounded-lg bg-[#FCA311] px-2 py-1.5 text-[11px] font-extrabold text-black disabled:opacity-50"
          >
            {requestingDiscountApproval
              ? "جاري التحميل"
              : discountApprovalStatus === "pending"
                ? "بانتظار الرد…"
                : "طلب موافقه"}
          </button>
          {discountApprovalStatus === "pending" ? (
            <button
              type="button"
              disabled={locked || requestingDiscountApproval}
              onClick={() => void cancelPendingDiscount()}
              className="w-full rounded-lg bg-white px-2 py-1 text-[10px] font-extrabold text-[#14213D] ring-1 ring-[#14213D]/20 disabled:opacity-50"
            >
              إلغاء طلب الخصم
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  function depositCard() {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => setDepositOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setDepositOpen(true);
          }
        }}
        className="flex h-full cursor-pointer flex-col justify-between rounded-xl bg-[#0D9488]/15 p-1.5 shadow-sm ring-2 ring-inset ring-[#0D9488]"
      >
        <div className="flex items-start justify-between gap-1">
          <p className="text-xs font-extrabold text-[#14213D]">طلب ديبوزت</p>
          <span className="grid size-6 place-items-center rounded-md bg-[#0D9488] text-sm font-extrabold text-white">
            ↗
          </span>
        </div>
        <p className={`mt-1 text-[11px] font-extrabold ${depositPayLabel ? "text-[#0D9488]" : "text-[#14213D]/50"}`}>
          {depositPayLabel || "اختياري"}
        </p>
      </div>
    );
  }

  function bostaShipmentCard() {
    return (
      <div className="flex flex-col rounded-xl bg-[#14213D] p-1.5 text-white shadow-sm ring-2 ring-inset ring-[#FCA311]">
        <p className="text-xs font-extrabold text-[#FCA311]">شحنة بوسطة</p>
        <input
          dir="ltr"
          value={trackingNumber}
          onChange={(e) => setTrackingNumber(e.target.value)}
          placeholder="رقم التراك"
          className={`mt-1 ${inputCls} text-[#14213D]`}
        />
        <p
          className="mt-1 text-[10px] font-bold leading-4"
          title={bostaSyncedAt ? `آخر تحديث ${new Date(bostaSyncedAt).toLocaleString("ar-EG")}` : undefined}
        >
          {bostaStatus ? getBostaStatusLabelAr(bostaStatus) : "لسه مفيش بوليصة"}
          {" · "}
          شحن {bostaFee == null ? "—" : `${bostaFee.toLocaleString("ar-EG")}`}
          {" · "}
          تحصيل {bostaCod == null ? "—" : `${bostaCod.toLocaleString("ar-EG")}`}
          {bostaLastEvent ? ` · ${bostaLastEvent}` : ""}
        </p>
        {bostaError ? <p className="mt-1 text-[10px] font-bold text-[#FCA311]">{bostaError}</p> : null}
      </div>
    );
  }

  function depositFields(locked: boolean) {
    if (!depositOpen) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/40 p-4">
        <div className="max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-hidden rounded-2xl bg-[#F4FFFC] p-3 shadow-lg ring-2 ring-[#0D9488]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-extrabold text-[#14213D]">طلب ديبوزت</p>
            <button
              type="button"
              onClick={() => setDepositOpen(false)}
              aria-label="تصغير كارت الديبوزت"
              className="grid size-8 place-items-center rounded-md bg-[#14213D] text-sm font-extrabold text-white"
            >
              ↙
            </button>
          </div>
          <p className="mt-1 text-xs text-[#14213D]/60">
            اختياري. لو اتسجلت قيمة، الحفظ النهائي بعد موافقة الأدمن.
            {depositPayLabel ? ` · ${depositPayLabel}` : ""}
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-[10px] font-bold text-[#14213D]/70">الدفع من</p>
            <div className="mt-0.5 flex flex-wrap gap-1">
              <button
                type="button"
                disabled={locked}
                onClick={() => setDepositPayMethod("wallet")}
                className={`${compactBtn} disabled:opacity-70 ${
                  depositPayMethod === "wallet" ? "bg-[#0D9488] text-white" : "bg-white text-[#14213D]"
                }`}
              >
                محفظة
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => setDepositPayMethod("instapay")}
                className={`${compactBtn} disabled:opacity-70 ${
                  depositPayMethod === "instapay" ? "bg-[#0D9488] text-white" : "bg-white text-[#14213D]"
                }`}
              >
                انستا
              </button>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-bold text-[#14213D]/70">من رقم</label>
            <input
              dir="ltr"
              disabled={locked}
              value={depositFromNumber}
              onChange={(e) => setDepositFromNumber(e.target.value)}
              placeholder="رقم العميل"
              className={inputCls}
            />
          </div>
          {depositPayMethod === "instapay" ? (
            <div>
              <label className="text-[10px] font-bold text-[#14213D]/70">اسم حساب انستا</label>
              <input
                disabled={locked}
                value={depositInstapayName}
                onChange={(e) => setDepositInstapayName(e.target.value)}
                placeholder="اختياري"
                className={inputCls}
              />
            </div>
          ) : null}
          <div>
            <label className="text-[10px] font-bold text-[#14213D]/70">الدفع إلى</label>
            <select
              disabled={locked}
              value={depositToKey}
              onChange={(e) => setDepositToKey(e.target.value)}
              className={inputCls}
              dir="ltr"
            >
              <option value="">اختر...</option>
              {DEPOSIT_TO_OPTIONS.map((opt) => (
                <option key={makeDepositToKey(opt.phone, opt.method)} value={makeDepositToKey(opt.phone, opt.method)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold text-[#14213D]/70">قيمة المقدم</label>
            <input
              dir="ltr"
              disabled={locked}
              inputMode="decimal"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              placeholder="0"
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-[#14213D]/70">يوم الدفع (1–31)</label>
            <input
              dir="ltr"
              disabled={locked}
              inputMode="numeric"
              min={1}
              max={31}
              value={depositPaidDay}
              onChange={(e) => setDepositPaidDay(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
              placeholder="اليوم"
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-[#14213D]/70">ساعة ودقيقة الدفع</label>
            <div className="mt-0.5 flex items-center gap-1">
              <input
                dir="ltr"
                disabled={locked}
                inputMode="numeric"
                value={depositPaidHour}
                onChange={(e) => setDepositPaidHour(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
                placeholder="ساعة"
                className={inputCls}
              />
              <span className="text-xs font-extrabold text-[#14213D]">:</span>
              <input
                dir="ltr"
                disabled={locked}
                inputMode="numeric"
                value={depositPaidMinute}
                onChange={(e) => setDepositPaidMinute(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
                placeholder="دقيقة"
                className={inputCls}
              />
            </div>
            <div className="mt-1 flex gap-1">
              <button
                type="button"
                disabled={locked}
                onClick={() => setDepositPaidPeriod("morning")}
                className={`${compactBtn} flex-1 disabled:opacity-70 ${
                  depositPaidPeriod === "morning" ? "bg-[#0D9488] text-white" : "bg-white text-[#14213D]"
                }`}
              >
                صباحاً
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => setDepositPaidPeriod("evening")}
                className={`${compactBtn} flex-1 disabled:opacity-70 ${
                  depositPaidPeriod === "evening" ? "bg-[#0D9488] text-white" : "bg-white text-[#14213D]"
                }`}
              >
                مساءً
              </button>
            </div>
          </div>
          <div className="rounded-lg bg-white/70 px-2 py-1 text-[10px] font-bold text-[#14213D]">
            {depositApprovalStatus === "pending"
              ? "بانتظار موافقة الأدمن"
              : depositApprovalStatus === "approved"
                ? "معتمد — العميل دفع"
                : depositApprovalStatus === "rejected"
                  ? "مرفوض — العميل لم يدفع"
                  : "لم يُطلب موافقة بعد"}
          </div>
          <button
            type="button"
            disabled={locked || requestingApproval || depositApprovalStatus === "pending"}
            onClick={() => {
              void (async () => {
                setRequestingApproval(true);
                setMessage("");
                const to = parseDepositToKey(depositToKey);
                const paidAt = buildPaidAtIsoFromDayTime(
                  depositPaidDay,
                  depositPaidHour,
                  depositPaidMinute,
                  depositPaidPeriod,
                );
                if (!paidAt.ok) {
                  setMessage(paidAt.message);
                  setRequestingApproval(false);
                  return;
                }
                const res = await fetch(`/api/cs/confirmations/${confirmationId}/deposit-approval`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    depositAmount: depositAmount.trim() === "" ? null : depositAmount.trim(),
                    depositPayMethod: depositPayMethod || null,
                    depositFromNumber: depositFromNumber.trim() || null,
                    depositInstapayName: depositPayMethod === "instapay" ? depositInstapayName.trim() || null : null,
                    depositToPhone: to.phone || null,
                    depositToMethod: to.method || null,
                    depositPaidAt: paidAt.iso,
                    depositProofUrl: null,
                  }),
                });
                const data = (await res.json()) as { message?: string; status?: string };
                setRequestingApproval(false);
                if (!res.ok) {
                  setMessage(data.message || "تعذر إرسال طلب الموافقة.");
                  return;
                }
                if (String(data.status || "").trim().toLowerCase() === "approved") {
                  depositDecisionLockRef.current = "approved";
                  setDepositApprovalStatus("approved");
                  setMessage(data.message || "الديبوزت معتمد بالفعل.");
                  return;
                }
                depositDecisionLockRef.current = null;
                setDepositApprovalStatus("pending");
                setMessage("تم إرسال طلب الموافقة للأدمن.");
              })();
            }}
            className="w-full rounded-lg bg-[#0D9488] px-2 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-50 sm:col-span-2 lg:col-span-3"
          >
            {requestingApproval ? "جاري التحميل" : depositApprovalStatus === "pending" ? "بانتظار الرد…" : "طلب موافقه"}
          </button>
          </div>
        </div>
      </div>
    );
  }

  const deskPhone = String(answers.primary_phone?.value || snapshot?.phone || "").trim();
  const deskPhone2 = String(extraPhone || snapshot?.phone2 || "").trim();
  const deskCallHref = egyptianTelHref(deskPhone || deskPhone2);

  async function dialCustomerFromApp(event: MouseEvent<HTMLAnchorElement>) {
    if (!deskCallHref) return;
    event.preventDefault();
    try {
      await fetch(`/api/cs/confirmations/${confirmationId}/start`, { method: "POST" });
    } catch {
      // Still open the dialer even if logging the call hour fails.
    }
    window.location.href = deskCallHref;
  }

  return (
    <div className="flex flex-col gap-3 p-3" dir="rtl">
      {maintenanceTechNote ? (
        <div className="rounded-2xl bg-[#FFF8E7] px-3 py-2 text-sm font-bold text-[#14213D] ring-1 ring-[#FCA311]/40">
          <span className="font-extrabold">ملاحظة فني الصيانة: </span>
          {maintenanceTechNote}
        </div>
      ) : null}
      {(() => {
        const snapKind = String(snapshot?.fulfillmentKind || "").trim();
        const kind = String(fulfillmentKind || snapKind || "").trim();
        const isReturnLike = kind === "return" || kind === "exchange" || hasReturnChildren;
        // Always ask the API for return-like orders and parents with return children;
        // for other cards let API hide via applicable:false (covers Bosta warehouse captures).
        return (
          <ReturnTrackDrawer
            confirmationId={confirmationId}
            trackingNumber={trackingNumber || snapshot?.trackingNumber || null}
            forceShow={isReturnLike ? true : undefined}
          />
        );
      })()}
      {cancelReasonPrompt ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 text-[#14213D] shadow-lg">
            <p className="text-base font-extrabold">
              {cancelReasonPrompt.kind === "cancel_after_save" ? "إلغاء بعد الحفظ" : "لاغى"}
            </p>
            <p className="mt-1 text-sm font-bold text-[#14213D]/70">اكتب سبب الإلغاء قبل التأكيد.</p>
            <textarea
              value={cancelReasonText}
              onChange={(event) => setCancelReasonText(event.target.value)}
              rows={4}
              placeholder="سبب الإلغاء"
              className="mt-3 w-full rounded-xl border border-[#E5E5E5] bg-[#F5F5F0] px-3 py-2 text-sm font-bold text-[#14213D]"
              autoFocus
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving || !cancelReasonText.trim()}
                onClick={() => void confirmCancelReason()}
                className="rounded-xl bg-red-700 px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
              >
                {saving ? "جاري التحميل" : "تأكيد الإلغاء"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setCancelReasonPrompt(null);
                  setCancelReasonText("");
                }}
                className="rounded-xl bg-white px-3 py-2 text-sm font-extrabold text-[#14213D] ring-1 ring-[#E5E5E5]"
              >
                رجوع
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {sheetDayPrompt ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 text-[#14213D] shadow-lg">
            <p className="text-sm font-extrabold leading-6">{sheetDayPrompt.message}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void save(sheetDayPrompt.finalize, sheetDayPrompt.failContact, sheetDayPrompt.cancelOrder, "previous")
                }
                className="rounded-xl bg-[#14213D] px-3 py-2 text-xs font-extrabold text-white disabled:opacity-60"
              >
                التعديل في اليوم السابق
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void save(sheetDayPrompt.finalize, sheetDayPrompt.failContact, sheetDayPrompt.cancelOrder, "today")
                }
                className="rounded-xl bg-[#FCA311] px-3 py-2 text-xs font-extrabold text-black disabled:opacity-60"
              >
                إظهاره في اليوم الحالي
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setSheetDayPrompt(null)}
                className="rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-[#14213D] ring-1 ring-[#E5E5E5] disabled:opacity-60"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Link href="/cs" className="text-sm font-bold text-[#14213D] underline">
            رجوع
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 truncate text-xl font-extrabold text-[#14213D]">
            <span className="truncate">طلب #{snapshot?.number || confirmationId}</span>
            <OrderSalahiaChip confirmationId={confirmationId} />
          </h1>
          <p className="text-xs font-bold text-[#14213D]/60">
            {when.absolute} · {when.relative}
          </p>
          {lockedShipping === "bosta" && !showFollowUp ? (
            <p className="text-xs font-bold text-[#14213D]/70">
              بوسطة: احفظ أولًا عشان العنوان والتفاصيل تنزل على بوسطة، وبعدين اطبع البوليصة.
            </p>
          ) : null}
          {savedWhen ? (
            <p className="text-xs font-bold text-[#14213D]/70">حُفظ {savedWhen.absolute}</p>
          ) : null}
          {editedWhen ? (
            <p className="text-xs font-bold text-[#14213D]/70">عُدّل {editedWhen.absolute}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {!showFollowUp ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save(false)}
                className="rounded-xl bg-white px-3 py-2 text-sm font-extrabold text-[#14213D] ring-1 ring-[#E5E5E5] disabled:opacity-60"
              >
                {saving ? "جاري التحميل" : "مسودة"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save(true)}
                className="rounded-xl bg-[#FCA311] px-3 py-2 text-sm font-extrabold text-black disabled:opacity-60"
              >
                {saving ? "جاري التحميل" : "حفظ نهائي"}
              </button>
              {splitControls?.canSplit ? (
                <button
                  type="button"
                  onClick={() => splitControls.open()}
                  className="rounded-xl bg-[#FFF8E7] px-3 py-2 text-sm font-extrabold text-[#14213D] ring-1 ring-[#FCA311]/60"
                >
                  {splitControls.hasPackages ? "تعديل التقسيم" : "تقسيم البوليصة"}
                </button>
              ) : null}
              {splitControls?.printablePackages?.map((pkg) => (
                <button
                  key={`print-pkg-${pkg.packageIndex}`}
                  type="button"
                  disabled={splitControls.printBusy}
                  onClick={() => splitControls.printPackage(pkg.packageIndex)}
                  className="rounded-xl bg-[#059669] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  {splitControls.printBusy
                    ? "…"
                    : pkg.printed
                      ? `تم طباعة ح${pkg.packageIndex}`
                      : `طباعة ح${pkg.packageIndex}`}
                </button>
              ))}
              {splitControls && splitControls.printablePackages.length > 1 ? (
                <button
                  type="button"
                  disabled={splitControls.printBusy}
                  onClick={() => splitControls.printAll()}
                  className="rounded-xl bg-[#047857] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  طباعة كل البوالص
                </button>
              ) : null}
              {createBostaControls?.canCreate ? (
                <button
                  type="button"
                  disabled={createBostaControls.busy}
                  onClick={() => createBostaControls.create()}
                  className="rounded-xl bg-[#059669] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  {createBostaControls.busy ? "جاري الإنشاء…" : "إنشاء بوليصة"}
                </button>
              ) : null}
              <button
                type="button"
                disabled={saving}
                onClick={() => void save(true, true)}
                className="rounded-xl bg-black px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
              >
                {saving ? "جاري التحميل" : "لم يرد"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => openCancelReasonPrompt("cancel")}
                className="rounded-xl bg-red-700 px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
              >
                {saving ? "جاري التحميل" : "لاغى"}
              </button>
            </>
          ) : (
            <>
              {canCancelAfterSave ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => openCancelReasonPrompt("cancel_after_save")}
                  className="rounded-xl bg-red-700 px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  {saving ? "جاري التحميل" : "إلغاء بعد الحفظ"}
                </button>
              ) : null}
              {splitControls?.canSplit ? (
                <button
                  type="button"
                  onClick={() => splitControls.open()}
                  className="rounded-xl bg-[#FFF8E7] px-3 py-2 text-sm font-extrabold text-[#14213D] ring-1 ring-[#FCA311]/60"
                >
                  {splitControls.hasPackages ? "تعديل التقسيم" : "تقسيم البوليصة"}
                </button>
              ) : null}
              {splitControls?.printablePackages?.map((pkg) => (
                <button
                  key={`print-pkg-fu-${pkg.packageIndex}`}
                  type="button"
                  disabled={splitControls.printBusy}
                  onClick={() => splitControls.printPackage(pkg.packageIndex)}
                  className="rounded-xl bg-[#059669] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  {splitControls.printBusy
                    ? "…"
                    : pkg.printed
                      ? `تم طباعة ح${pkg.packageIndex}`
                      : `طباعة ح${pkg.packageIndex}`}
                </button>
              ))}
              {splitControls && splitControls.printablePackages.length > 1 ? (
                <button
                  type="button"
                  disabled={splitControls.printBusy}
                  onClick={() => splitControls.printAll()}
                  className="rounded-xl bg-[#047857] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  طباعة كل البوالص
                </button>
              ) : null}
              {createBostaControls?.canCreate ? (
                <button
                  type="button"
                  disabled={createBostaControls.busy}
                  onClick={() => createBostaControls.create()}
                  className="rounded-xl bg-[#059669] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  {createBostaControls.busy ? "جاري الإنشاء…" : "إنشاء بوليصة"}
                </button>
              ) : null}
              {cancelledAfterSave ? (
                <span className="rounded-xl bg-red-100 px-3 py-2 text-sm font-extrabold text-red-800">
                  ملغى بعد الحفظ — احفظي لإرجاعه
                </span>
              ) : null}
              {sheetLockedForViewer ? (
                <span className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-extrabold text-amber-900">
                  الشيت متقفّل — للأدمن فقط
                </span>
              ) : null}
              <button
                type="button"
                disabled={saving || sheetLockedForViewer}
                onClick={() => void save(false)}
                className="rounded-xl bg-[#14213D] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
              >
                {saving ? "جاري التحميل" : cancelledAfterSave ? "حفظ وإرجاع" : "حفظ المتابعة"}
              </button>
            </>
          )}
        </div>
      </div>

      <section className="shrink-0 rounded-2xl bg-[#14213D] px-4 py-3 text-sm text-white">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="font-extrabold">{answers.customer_name?.value || snapshot?.customerName}</span>
          <span className="grid gap-1 rounded bg-white/15 px-2 py-1 font-extrabold" dir="ltr">
            <span>{deskPhone || "—"}</span>
            {deskPhone2 && deskPhone2 !== deskPhone ? <span className="text-white/90">{deskPhone2}</span> : null}
          </span>
          {deskCallHref ? (
            <a
              href={deskCallHref}
              onClick={(event) => void dialCustomerFromApp(event)}
              className="rounded-xl bg-[#FCA311] px-4 py-2 text-sm font-extrabold text-black"
            >
              اتصال
            </a>
          ) : (
            <span className="rounded-xl bg-white/20 px-4 py-2 text-sm font-extrabold text-white/70">لا يوجد رقم</span>
          )}
          <span className="rounded bg-[#FCA311] px-2 py-0.5 font-extrabold text-black">
            {typeof displayOrderValue === "number"
              ? displayOrderValue.toLocaleString("en-US", { maximumFractionDigits: 2 })
              : displayOrderValue}{" "}
            {snapshot?.currency || "EGP"}
          </span>
          {depositPayLabel ? (
            <span className="rounded bg-[#0D9488] px-2 py-0.5 font-extrabold text-white">{depositPayLabel}</span>
          ) : null}
          {payBadge ? (
            <span className={`rounded px-2 py-0.5 font-extrabold ${payBadge.className}`}>{payBadge.label}</span>
          ) : null}
          <span>{snapshot?.paymentMethod}</span>
          {lockedShipping ? (
            <span className="rounded bg-white/15 px-2 py-0.5">
              شحن: {SHIPPING_COMPANY_LABEL[lockedShipping] || lockedShipping}
            </span>
          ) : (
            <span className="rounded bg-black/40 px-2 py-0.5 text-[#FCA311]">شحن: لم تُحدد المشرفة بعد</span>
          )}
          {temimaShippingLabel ? (
            <span className="rounded bg-[#FCA311] px-2 py-0.5 font-extrabold text-black">{temimaShippingLabel}</span>
          ) : null}
          {trackingNumber || snapshot?.trackingNumber ? (
            <span dir="ltr">تتبع: {trackingNumber || snapshot?.trackingNumber}</span>
          ) : null}
        </div>
        <p className="mt-2 text-[11px] font-bold text-white/80">
          فعّلي السبيكر وارجعي للتطبيق عشان تكمّلي تسجيل بيانات العميل أثناء المكالمة.
        </p>
        <div className="mt-1 grid gap-1 text-xs text-white/90 sm:grid-cols-3">
          <span className="truncate">الشارع: {answers.address_complete?.value || snapshot?.address || "—"}</span>
          <span className="truncate">المحافظة: {answers.governorate_confirm?.value || snapshot?.governorate || "—"}</span>
          <span className="truncate">المنطقة: {answers.area_confirm?.value || snapshot?.area || "—"}</span>
        </div>
        <p className="mt-1 line-clamp-1 text-xs text-white/80">
          {(snapshot?.items || []).map((i) => `${i.quantity}×${i.name}`).join(" · ")}
        </p>
      </section>

      {message ? (
        <p
          className={`shrink-0 rounded-xl px-3 py-2 text-sm font-bold ${
            missing.length ? "bg-red-50 text-red-700" : "bg-[#FCA311]/30 text-[#14213D]"
          }`}
        >
          {message}
        </p>
      ) : null}

      <div className="grid items-stretch gap-3 lg:grid-cols-2">
        <div className="order-1 flex h-full min-h-0 flex-col gap-2 p-1 lg:order-2">
      {!showFollowUp ? (
        <div className="grid min-h-0 flex-1 content-stretch gap-2 sm:grid-cols-2 lg:auto-rows-fr lg:grid-cols-3">
          {infoCards(false)}
          {discountCard(false)}
          {lockedShipping === "bosta" ? bostaShipmentCard() : null}
        </div>
      ) : (
        <div className="grid content-start gap-2 sm:grid-cols-2">
          <label
            className={`flex flex-col justify-between rounded-2xl bg-white p-3 shadow ring-2 ring-[#E5E5E5] ${
              sheetLockedForViewer ? "pointer-events-none opacity-60" : "cursor-pointer"
            }`}
          >
            <span className="text-sm font-extrabold text-[#14213D]">تم التسليم لشركة الشحن</span>
            <input
              type="checkbox"
              className="mt-4 size-6 accent-[#FCA311]"
              checked={fu.handedToCarrier}
              disabled={sheetLockedForViewer}
              onChange={(e) => setFu((p) => ({ ...p, handedToCarrier: e.target.checked }))}
            />
          </label>
          <label
            className={`flex flex-col justify-between rounded-2xl bg-white p-3 shadow ring-2 ring-[#E5E5E5] ${
              sheetLockedForViewer ? "pointer-events-none opacity-60" : "cursor-pointer"
            }`}
          >
            <span className="text-sm font-extrabold text-[#14213D]">تم التسليم للعميل</span>
            <p className="mt-1 text-sm text-[#14213D]/60">من التتبع أو تأكيد الاستلام</p>
            <input
              type="checkbox"
              className="mt-4 size-6 accent-[#FCA311]"
              checked={fu.deliveredToCustomer}
              disabled={sheetLockedForViewer}
              onChange={(e) => setFu((p) => ({ ...p, deliveredToCustomer: e.target.checked }))}
            />
          </label>
          <label
            className={`flex flex-col justify-between rounded-2xl bg-white p-3 shadow ring-2 ring-[#E5E5E5] ${
              sheetLockedForViewer ? "pointer-events-none opacity-60" : "cursor-pointer"
            }`}
          >
            <span className="text-sm font-extrabold text-[#14213D]">متابعة العميل</span>
            <input
              type="checkbox"
              className="mt-4 size-6 accent-[#FCA311]"
              checked={fu.customerFollowUp}
              disabled={sheetLockedForViewer}
              onChange={(e) => setFu((p) => ({ ...p, customerFollowUp: e.target.checked }))}
            />
          </label>
        </div>
      )}

      <CsFulfillmentPanel
        confirmationId={confirmationId}
        snapshot={snapshot}
        shippingCompany={lockedShipping}
        sokanyWaybill={sokanyWaybill}
        confirmed={confirmed}
        trackingNumber={trackingNumber}
        waybillPrinted={waybillPrinted}
        answers={payloadAnswers}
        shippingMissing={missing.includes("shipping_company")}
        leadingSlot={!showFollowUp ? depositCard() : null}
        trailingSlot={showFollowUp && lockedShipping === "bosta" ? bostaShipmentCard() : null}
        hideInlineSplitButton
        onMessage={setMessage}
        onTrackingChange={(value) => {
          setTrackingNumber(value);
          setSnapshot((prev) => (prev ? { ...prev, trackingNumber: value } : prev));
        }}
        onWaybillPrinted={() => setWaybillPrinted(true)}
        onSplitControlsChange={setSplitControls}
        onCreateBostaControlsChange={setCreateBostaControls}
      />
      </div>

      <section className="order-2 flex h-full flex-col gap-3 rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/15 lg:order-1">
        <div className="grid gap-2 border-b border-[#14213D]/10 pb-3">
          <input
            value={itemQuery}
            onChange={(event) => setItemQuery(event.target.value)}
            placeholder="ابحث باسم الصنف أو رقم الموديل"
            className={inputCls}
          />
          {itemHits.length ? (
            <div className="grid max-h-48 gap-1 overflow-auto">
              {itemHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  disabled={itemBusy}
                  onClick={() =>
                    void requestItem({
                      kind: "add",
                      wooProductId: hit.id,
                      productName: hit.name,
                      quantity: Math.max(1, Number(itemQty) || 1),
                      unitPrice: Number(String(hit.price).replace(/[^\d.]/g, "")) || 0,
                    })
                  }
                  className="rounded-lg bg-[#F5F5F0] px-2 py-1.5 text-right text-sm font-bold text-[#14213D]"
                >
                  {hit.name}
                  {hit.displayCode ? ` · ${hit.displayCode}` : ""} · {hit.price}
                </button>
              ))}
            </div>
          ) : null}
          <label className="flex items-center gap-2 text-xs font-bold text-[#14213D]">
            الكمية
            <input
              value={itemQty}
              onChange={(event) => setItemQty(event.target.value.replace(/\D/g, "").slice(0, 3))}
              inputMode="numeric"
              className="h-7 w-16 rounded border border-[#E5E5E5] px-2 text-xs"
            />
          </label>
        </div>
        <div className="max-h-72 overflow-auto">
          <table className="w-full border-collapse text-right text-sm text-[#14213D]">
            <thead className="sticky top-0 z-10 bg-[#F8F4EA] text-xs font-extrabold">
              <tr>
                {["الصنف", "الكمية", "السعر", "القيمة", ""].map((head) => (
                  <th key={head || "act"} className="border-b border-[#14213D]/10 px-2 py-1">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(snapshot?.items || []).map((item, index) => {
                const quantity = Number(item.quantity || 1);
                const line = Number(String(item.total || "0").replace(/[^\d.]/g, "")) || 0;
                const price = quantity ? line / quantity : line;
                return (
                  <tr key={`${item.name}-${index}`} className="border-b border-[#14213D]/10">
                    <td className="px-2 py-1">{item.name}</td>
                    <td className="px-2 py-1">{quantity}</td>
                    <td className="px-2 py-1">{price.toLocaleString("ar-EG")}</td>
                    <td className="px-2 py-1 font-extrabold">{line.toLocaleString("ar-EG")}</td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        disabled={itemBusy}
                        onClick={() =>
                          void requestItem({
                            kind: "remove",
                            wooProductId: 0,
                            productName: item.name,
                            quantity,
                            unitPrice: price,
                          })
                        }
                        className="rounded bg-red-700 px-1.5 py-0.5 text-[10px] font-extrabold text-white disabled:opacity-50"
                      >
                        إلغاء
                      </button>
                    </td>
                  </tr>
                );
              })}
              {pendingAdds
                .filter((row) => row.status === "pending")
                .map((row) => (
                  <tr key={`pending-${row.id}`} className="border-b border-amber-200 bg-amber-50">
                    <td className="px-2 py-1">
                      {row.kind === "remove" ? "إلغاء: " : "إضافة: "}
                      {row.productName}
                      <span className="mr-1 text-[10px] font-bold text-amber-800">مسودة</span>
                    </td>
                    <td className="px-2 py-1">{row.quantity}</td>
                    <td className="px-2 py-1">{row.unitPrice.toLocaleString("ar-EG")}</td>
                    <td className="px-2 py-1">{row.lineTotal.toLocaleString("ar-EG")}</td>
                    <td className="px-2 py-1">
                      {canApproveItems ? (
                        <span className="flex gap-1">
                          <button
                            type="button"
                            disabled={itemBusy}
                            onClick={() => void decideItem(row.id, "approved")}
                            className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-extrabold text-white"
                          >
                            موافقة
                          </button>
                          <button
                            type="button"
                            disabled={itemBusy}
                            onClick={() => void decideItem(row.id, "rejected")}
                            className="rounded bg-[#14213D] px-1.5 py-0.5 text-[10px] font-extrabold text-white"
                          >
                            رفض
                          </button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <div className="min-h-24 shrink-0" />
        <div className="grid shrink-0 gap-1 rounded-xl bg-[#F8F4EA] p-3 text-sm font-extrabold text-[#14213D]">
          <p className="flex justify-between gap-2">
            <span>عدد القطع</span>
            <span>
              {(snapshot?.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0).toLocaleString("ar-EG")}
            </span>
          </p>
          <p className="flex justify-between gap-2">
            <span>إجمالي الأصناف</span>
            <span>
              {(snapshot?.items || [])
                .reduce((sum, item) => sum + (Number(String(item.total || "0").replace(/[^\d.]/g, "")) || 0), 0)
                .toLocaleString("ar-EG")}{" "}
              ج.م
            </span>
          </p>
          {approvedDepositAmount > 0 ? (
            <p className="flex justify-between gap-2">
              <span>إجمالي البضاعة</span>
              <span>
                {snapshot?.total} {snapshot?.currency || "EGP"}
              </span>
            </p>
          ) : null}
          <p className="flex justify-between gap-2">
            <span>قيمة الأوردر</span>
            <span>
              {approvedDepositAmount > 0 ? collectibleTotal : snapshot?.total} {snapshot?.currency || "EGP"}
            </span>
          </p>
        </div>
      </section>
      </div>
      {lockedShipping === "bosta" ? (
        <BostaTrackLine
          status={bostaStatus}
          events={bostaEvents}
          trackingNumber={trackingNumber}
          hideEvents={Boolean(bostaError)}
        />
      ) : null}
      {depositFields(false)}
      {showFollowUp ? (
        <section className="grid content-start gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {infoCards(lockRecorded)}
          {discountCard(false)}
          {depositCard()}
        </section>
      ) : null}
    </div>
  );
}

const HOME_STATUS_LABEL: Record<string, string> = {
  PENDING: "جديد",
  IN_PROGRESS: "جاري",
  CONFIRMED: "مؤكد",
  FAILED_CONTACT: "مؤجل",
  CANCELLED: "ملغي",
};

function egyptianTelHref(raw: string) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return `tel:+${digits.slice(2)}`;
  if (digits.startsWith("20") && digits.length >= 11) return `tel:+${digits}`;
  if (digits.startsWith("0")) return `tel:+20${digits.slice(1)}`;
  if (digits.length === 10) return `tel:+20${digits}`;
  return `tel:${digits}`;
}

const HOME_CUSTOMER_KEYS = [
  "customer_name",
  "address_complete",
  "governorate_confirm",
  "area_confirm",
  "address_landmarks",
  "primary_phone",
  "payment_preference",
] as const;

const HOME_INPUT =
  "w-full rounded-lg border border-[#E5E5E5] bg-white px-2 py-1.5 text-xs font-bold text-[#14213D]";

export function HomeConfirmCallSheet({
  confirmationId,
  status,
  snapshot,
  failReason,
  initialAnswers = [],
  trackingNumber = null,
}: {
  confirmationId: number;
  status: string;
  snapshot: Snapshot | null;
  failReason?: string | null;
  initialAnswers?: Array<{ itemKey: string; confirmed: boolean; value: string | null; note: string | null }>;
  trackingNumber?: string | null;
}) {
  const [notes, setNotes] = useState(() =>
    initialNumberedNotes(String(snapshot?.customerNote || snapshot?.homeConfirmNote || failReason || "")),
  );
  const homePaymentState = effectivePaymentState({
    paymentMethod: snapshot?.paymentMethod,
    paymentMethodId: snapshot?.paymentMethodId,
    wooStatus: snapshot?.wooStatus || snapshot?.status,
    datePaid: snapshot?.datePaid,
    paymentState: snapshot?.paymentState,
  });
  const homePayBadge = paymentStateBadge(homePaymentState);
  const [answers, setAnswers] = useState(() => {
    const base = buildInitial(initialAnswers, snapshot);
    if (!base.payment_preference?.value) {
      if (homePaymentState === "paid") base.payment_preference.value = "already_paid";
      else if (homePaymentState === "cod") base.payment_preference.value = "cod";
    }
    return base;
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const lastPhoneTap = useRef(0);
  const lastNotesTap = useRef(0);
  const when = formatCairoOrderDateTime(snapshot?.dateCreated);
  const items = snapshot?.items || [];
  const itemCount = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const phone = String(answers.primary_phone?.value || snapshot?.phone || "").trim();
  const callHref = egyptianTelHref(phone);
  const bostaTracking = String(trackingNumber || snapshot?.trackingNumber || "").trim();
  const homeFields = CS_CHECKLIST_ITEMS.filter((item) =>
    HOME_CUSTOMER_KEYS.includes(item.key as (typeof HOME_CUSTOMER_KEYS)[number]),
  );

  async function dialFromApp(event: MouseEvent<HTMLAnchorElement>) {
    if (!callHref) return;
    event.preventDefault();
    try {
      await fetch(`/api/cs/confirmations/${confirmationId}/start`, { method: "POST" });
    } catch {
      // Still open the dialer even if logging the call hour fails.
    }
    window.location.href = callHref;
  }

  function updateHomeField(key: string, patch: Partial<AnswerState>) {
    setAnswers((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  function addNumberedNoteLine() {
    setNotes((prev) => appendNumberedNoteLine(prev));
    window.requestAnimationFrame(() => focusNotesEnd(notesRef.current));
  }

  function onDoubleActivate(
    event: { preventDefault: () => void; type: string },
    lastTap: { current: number },
  ) {
    if (shouldActivateNumberedNote(event, lastTap)) addNumberedNoteLine();
  }

  async function save(kind: "confirm" | "postpone" | "cancel") {
    if (saving) return;
    setSaving(true);
    setMessage("");
    const payloadAnswers = HOME_CUSTOMER_KEYS.map((key) => {
      const item = CS_CHECKLIST_ITEMS.find((row) => row.key === key);
      const state = answers[key] || { confirmed: false, value: "", note: "", yesNo: "" as const };
      return {
        itemKey: key,
        confirmed: Boolean(state.confirmed),
        value: state.value || null,
        note: state.note || null,
        yesNo: item?.type === "yes_no_extra" ? state.yesNo || null : null,
      };
    });
    const res = await fetch(`/api/cs/confirmations/${confirmationId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: payloadAnswers,
        finalize: kind === "confirm",
        failContact: kind === "postpone",
        cancelOrder: kind === "cancel",
        failReason: notes.trim() || undefined,
      }),
    });
    const data = (await res.json()) as { message?: string };
    setSaving(false);
    if (!res.ok) {
      setMessage(data.message || "تعذر الحفظ.");
      return;
    }
    setMessage(kind === "confirm" ? "تم تأكيد الأوردر." : kind === "postpone" ? "تم تأجيل الأوردر." : "تم إلغاء الأوردر.");
    window.location.href = "/cs";
  }

  return (
    <div className="flex flex-col gap-3 p-3" dir="rtl">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Link href="/cs" className="text-sm font-bold text-[#14213D] underline">
            رجوع
          </Link>
          <h1 className="truncate text-xl font-extrabold text-[#14213D]">طلب #{snapshot?.number || confirmationId}</h1>
          <p className="text-xs font-bold text-[#14213D]/60">
            {when.absolute} · {when.relative} · {HOME_STATUS_LABEL[status] || status}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save("confirm")}
            className="rounded-xl bg-[#FCA311] px-3 py-2 text-sm font-extrabold text-black disabled:opacity-60"
          >
            {saving ? "جاري التحميل" : "تأكيد"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save("postpone")}
            className="rounded-xl bg-black px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
          >
            {saving ? "جاري التحميل" : "تأجيل"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save("cancel")}
            className="rounded-xl bg-red-700 px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
          >
            {saving ? "جاري التحميل" : "إلغاء"}
          </button>
        </div>
      </div>

      {message ? (
        <p className="shrink-0 rounded-xl bg-[#FCA311]/30 px-3 py-2 text-sm font-bold text-[#14213D]">{message}</p>
      ) : null}

      <section className="rounded-2xl bg-[#14213D] px-4 py-3 text-sm text-white">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-extrabold">{snapshot?.customerName || "—"}</span>
          <span
            dir="ltr"
            className="cursor-pointer select-none rounded bg-white/15 px-2 py-1 font-extrabold"
            title="دبل كليك يضيف سطر ملاحظة جديد"
            onDoubleClick={(event) => onDoubleActivate(event, lastPhoneTap)}
            onTouchEnd={(event) => onDoubleActivate(event, lastPhoneTap)}
          >
            {phone || "—"}
          </span>
          {callHref ? (
            <a
              href={callHref}
              onClick={(event) => void dialFromApp(event)}
              className="rounded-xl bg-[#FCA311] px-4 py-2 text-sm font-extrabold text-black"
            >
              اتصال
            </a>
          ) : (
            <span className="rounded-xl bg-white/20 px-4 py-2 text-sm font-extrabold text-white/70">لا يوجد رقم</span>
          )}
          <span className="rounded bg-[#FCA311] px-2 py-0.5 font-extrabold text-black">
            {snapshot?.total} {snapshot?.currency || "EGP"}
          </span>
          {homePayBadge ? (
            <span className={`rounded px-2 py-0.5 font-extrabold ${homePayBadge.className}`}>{homePayBadge.label}</span>
          ) : null}
        </div>
        <p className="mt-2 text-[11px] font-bold text-white/80">
          فعّلي السبيكر وارجعي للتطبيق عشان تكتبي. دبل كليك على الموبايل أو الملاحظات يضيف سطر جديد بالرقم التالي.
        </p>
        <div className="mt-1 grid gap-1 text-xs text-white/90 sm:grid-cols-3">
          <span className="truncate">العنوان: {answers.address_complete?.value || snapshot?.address || "—"}</span>
          <span className="truncate">المحافظة: {answers.governorate_confirm?.value || snapshot?.governorate || "—"}</span>
          <span className="truncate">المنطقة: {answers.area_confirm?.value || snapshot?.area || "—"}</span>
        </div>
      </section>

      <section className="grid gap-2 sm:grid-cols-2">
        {homeFields.map((item) => {
          if (item.key === "area_confirm") return null;
          const state = answers[item.key] || { confirmed: false, value: "", note: "", yesNo: "" as const };
          const isPlacePair = item.key === "governorate_confirm";
          return (
            <label
              key={item.key}
              className={`grid gap-1 rounded-2xl bg-white p-3 text-sm font-bold text-[#14213D] shadow ring-1 ring-[#14213D]/15 ${
                item.key === "address_complete" || isPlacePair ? "sm:col-span-2" : ""
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                {isPlacePair ? "تأكيد المحافظة والمنطقة (بوسطة)" : item.label}
                <input
                  type="checkbox"
                  className="size-4 accent-[#FCA311]"
                  checked={
                    isPlacePair
                      ? Boolean(state.confirmed && answers.area_confirm?.confirmed)
                      : Boolean(state.confirmed)
                  }
                  onChange={(event) => {
                    updateHomeField(item.key, { confirmed: event.target.checked });
                    if (isPlacePair) updateHomeField("area_confirm", { confirmed: event.target.checked });
                  }}
                />
              </span>
              {isPlacePair ? (
                <BostaPlaceSelect
                  selectClassName={HOME_INPUT}
                  governorate={answers.governorate_confirm?.value || ""}
                  area={answers.area_confirm?.value || ""}
                  cityId={parseBostaCityId(answers.governorate_confirm?.note)}
                  districtId={parseBostaDistrictId(answers.area_confirm?.note)}
                  onChange={(next) => {
                    updateHomeField("governorate_confirm", {
                      value: next.governorate,
                      confirmed: Boolean(next.governorate.trim()),
                      note: encodeBostaCityNote(next.cityId),
                    });
                    updateHomeField("area_confirm", {
                      value: next.area,
                      confirmed: Boolean(next.area.trim()),
                      note: encodeBostaDistrictNote(next.districtId),
                    });
                  }}
                />
              ) : null}
              {isPlacePair &&
              governorateAddressConflict({
                governorate: answers.governorate_confirm?.value || snapshot?.governorate,
                address: answers.address_complete?.value || snapshot?.address,
              }).conflict ? (
                <p className="text-[10px] font-bold text-red-700">
                  {
                    governorateAddressConflict({
                      governorate: answers.governorate_confirm?.value || snapshot?.governorate,
                      address: answers.address_complete?.value || snapshot?.address,
                    }).message
                  }
                </p>
              ) : null}
              {isPlacePair ? null : item.type === "choice" ? (
                <select
                  value={state.value}
                  onChange={(event) => updateHomeField(item.key, { value: event.target.value })}
                  className={HOME_INPUT}
                >
                  <option value="">اختاري...</option>
                  {(item.choices || []).map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              ) : item.key === "address_complete" || item.key === "address_landmarks" ? (
                <textarea
                  rows={item.key === "address_complete" ? 3 : 2}
                  value={state.value}
                  onChange={(event) => updateHomeField(item.key, { value: event.target.value })}
                  className={HOME_INPUT}
                />
              ) : (
                <input
                  dir={item.key === "primary_phone" ? "ltr" : undefined}
                  value={state.value}
                  onChange={(event) => updateHomeField(item.key, { value: event.target.value })}
                  className={HOME_INPUT}
                />
              )}
            </label>
          );
        })}
        <label className="grid gap-1 rounded-2xl bg-white p-3 text-sm font-bold text-[#14213D] shadow ring-1 ring-[#14213D]/15">
          رقم التراك في بوسطة
          <input readOnly dir="ltr" value={bostaTracking || "—"} className={`${HOME_INPUT} bg-[#F5F5F0]`} />
        </label>
      </section>

      <NumberedNotesField
        value={notes}
        onChange={setNotes}
        textareaRef={notesRef}
        lastTapRef={lastNotesTap}
        onAppend={addNumberedNoteLine}
      />

      <section className="rounded-2xl bg-white p-3 shadow ring-1 ring-[#14213D]/15">
        <table className="w-full border-collapse text-right text-sm text-[#14213D]">
          <thead className="bg-[#F8F4EA] text-xs font-extrabold">
            <tr>
              {["الصنف", "الكمية", "السعر", "القيمة"].map((head) => (
                <th key={head} className="border-b border-[#14213D]/10 px-2 py-1">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const quantity = Number(item.quantity || 1);
              const line = Number(String(item.total || "0").replace(/[^\d.]/g, "")) || 0;
              const price = quantity ? line / quantity : line;
              return (
                <tr key={`${item.name}-${index}`} className="border-b border-[#14213D]/10">
                  <td className="px-2 py-1">{item.name}</td>
                  <td className="px-2 py-1">{quantity}</td>
                  <td className="px-2 py-1">{price.toLocaleString("ar-EG")}</td>
                  <td className="px-2 py-1 font-extrabold">{line.toLocaleString("ar-EG")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mt-3 grid gap-1 rounded-xl bg-[#F8F4EA] p-3 text-sm font-extrabold text-[#14213D]">
          <p className="flex justify-between gap-2">
            <span>عدد القطع</span>
            <span>{itemCount.toLocaleString("ar-EG")}</span>
          </p>
          <p className="flex justify-between gap-2">
            <span>إجمالي الأوردر</span>
            <span>
              {snapshot?.total} {snapshot?.currency || "EGP"}
            </span>
          </p>
        </div>
      </section>
    </div>
  );
}