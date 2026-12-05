"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { BostaPlaceSelect } from "@/components/cs/bosta-place-select";
import { SHIPPING_COMPANY_LABEL, type CsChecklistAnswerInput } from "@/lib/cs/checklist";
import {
  encodeBostaCityNote,
  encodeBostaDistrictNote,
  parseBostaCityId,
  parseBostaDistrictId,
} from "@/lib/cs/bosta-place-ids";
import { listCsAreasForGovernorate, listCsGovernorates } from "@/lib/cs/egypt-areas";
import { customReturnProductId } from "@/lib/cs/custom-return-product-id";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";

export type FulfillmentSnapshot = {
  customerName?: string;
  phone?: string;
  address?: string;
  governorate?: string;
  area?: string;
  total?: string;
  waybillTotal?: string;
  number?: string;
  items?: Array<{ name: string; quantity: number; total?: string; sku?: string }>;
  fulfillmentKind?: string;
  parentConfirmationId?: number;
  trackingNumber?: string | null;
};

type FulfillmentChild = {
  id: number;
  wooOrderNumber: string;
  kind: "return" | "exchange";
  trackingNumber: string | null;
  shippingCompany: string | null;
};

type MonaCourierOpt = { id: number; name: string; bucket: "eid" | "momen" | null };

export type FulfillmentPanelParts = "all" | "card" | "waybill";

const inputCls = "w-full rounded-lg border border-[#E5E5E5] bg-white px-2 py-1.5 text-xs font-bold text-[#14213D]";
const compactBtn = "rounded-lg px-2.5 py-1 text-[11px] font-extrabold";

export function CsFulfillmentPanel({
  confirmationId,
  snapshot,
  shippingCompany,
  sokanyWaybill = false,
  confirmed,
  trackingNumber: initialTracking,
  waybillPrinted: initialWaybillPrinted,
  answers = [],
  shippingMissing = false,
  leadingSlot = null,
  trailingSlot = null,
  showSummary = false,
  parts = "all",
  onMessage,
  onTrackingChange,
  onWaybillPrinted,
  onSplitControlsChange,
  onCreateBostaControlsChange,
  hideInlineSplitButton = false,
}: {
  confirmationId: number;
  snapshot: FulfillmentSnapshot | null;
  shippingCompany?: string | null;
  sokanyWaybill?: boolean;
  confirmed: boolean;
  trackingNumber?: string | null;
  waybillPrinted?: boolean;
  answers?: CsChecklistAnswerInput[];
  shippingMissing?: boolean;
  leadingSlot?: ReactNode;
  trailingSlot?: ReactNode;
  showSummary?: boolean;
  parts?: FulfillmentPanelParts;
  onMessage?: (message: string) => void;
  onTrackingChange?: (tracking: string) => void;
  onWaybillPrinted?: () => void;
  onSplitControlsChange?: (
    controls: {
      canSplit: boolean;
      open: () => void;
      hasPackages: boolean;
      printBusy: boolean;
      printablePackages: Array<{ packageIndex: number; tracking: string; printed: boolean }>;
      printPackage: (packageIndex: number) => void;
      printAll: () => void;
    } | null,
  ) => void;
  onCreateBostaControlsChange?: (
    controls: { canCreate: boolean; create: () => void; busy: boolean } | null,
  ) => void;
  hideInlineSplitButton?: boolean;
}) {
  const showCard = parts === "all" || parts === "card";
  const showWaybill = parts === "all" || parts === "waybill";
  const lockedShipping = String(shippingCompany || "").trim() || null;
  const printSokanyAwb = usesSokanyWaybillPrint(lockedShipping, sokanyWaybill);
  const [trackingNumber, setTrackingNumber] = useState(String(initialTracking || snapshot?.trackingNumber || "").trim());
  const [waybillPrinted, setWaybillPrinted] = useState(Boolean(initialWaybillPrinted));
  const [printingWaybill, setPrintingWaybill] = useState(false);
  const [waybillCreatePrompt, setWaybillCreatePrompt] = useState(false);
  const [creatingWaybill, setCreatingWaybill] = useState(false);
  const [message, setMessage] = useState("");

  const isFulfillmentChild = Boolean(
    snapshot && (snapshot.parentConfirmationId || snapshot.fulfillmentKind === "return" || snapshot.fulfillmentKind === "exchange"),
  );
  const canCreateFulfillment =
    !isFulfillmentChild &&
    confirmed &&
    (lockedShipping === "sayed_temima" ||
      lockedShipping === "eid" ||
      lockedShipping === "momen" ||
      Boolean(shippingCompany === "eid" || shippingCompany === "momen" || shippingCompany === "sayed_temima"));

  const [fulfillmentKind, setFulfillmentKind] = useState<"return" | "exchange">("exchange");
  const [fulfillmentDesk, setFulfillmentDesk] = useState<"sayed_temima" | "eid" | "momen" | "bosta">(
    lockedShipping === "eid" || lockedShipping === "momen" || lockedShipping === "sayed_temima" || lockedShipping === "bosta"
      ? lockedShipping
      : "sayed_temima",
  );
  const [fulfillmentCourierId, setFulfillmentCourierId] = useState("");
  const [fulfillmentCollect, setFulfillmentCollect] = useState("");
  const [fulfillmentOutboundQ, setFulfillmentOutboundQ] = useState("");
  const [fulfillmentReturnQ, setFulfillmentReturnQ] = useState("");
  const [fulfillmentOutbound, setFulfillmentOutbound] = useState<{
    productId: number | null;
    name: string;
    sku: string;
  } | null>(null);
  const [fulfillmentReturning, setFulfillmentReturning] = useState<{
    productId: number | null;
    name: string;
    sku: string;
  } | null>(null);
  const [fulfillmentHits, setFulfillmentHits] = useState<
    Array<{ id: number; name: string; sku: string; price: string }>
  >([]);
  const [fulfillmentHitTarget, setFulfillmentHitTarget] = useState<"out" | "back" | null>(null);
  const [fulfillmentBusy, setFulfillmentBusy] = useState(false);

  type SplitLine = { index: number; name: string; quantity: number; lineTotal: number; sku: string };
  type SplitAlloc = Record<number, number>;
  type SplitPackage = {
    packageIndex: number;
    tracking: string;
    provider: "bosta" | "sokany";
    cod: number;
    description: string;
    itemsCount: number;
    status: string;
    bostaDeliveryId: string | null;
    printedAt?: string | null;
    packageCount: number;
    lines?: Array<{ index: number; quantity?: number; name?: string; lineTotal?: number }>;
  };
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitLoading, setSplitLoading] = useState(false);
  const [splitSaving, setSplitSaving] = useState(false);
  const [splitBusyIndex, setSplitBusyIndex] = useState<number | null>(null);
  const [splitLines, setSplitLines] = useState<SplitLine[]>([]);
  const [splitNet, setSplitNet] = useState(0);
  const [splitDeposit, setSplitDeposit] = useState(0);
  const [depositPackageIndex, setDepositPackageIndex] = useState(0);
  const [splitBuckets, setSplitBuckets] = useState<SplitAlloc[]>([{}, {}]);
  const [savedPackages, setSavedPackages] = useState<SplitPackage[]>([]);
  const [recreatePackagePrompt, setRecreatePackagePrompt] = useState<SplitPackage | null>(null);
  const [splitModalError, setSplitModalError] = useState("");

  function originalUnitsCount(snap: FulfillmentSnapshot | null) {
    return (snap?.items || [])
      .filter((item) => String((item as { role?: string }).role || "") !== "returning")
      .reduce((sum, item) => sum + Math.max(1, Math.floor(Number(item.quantity) || 1)), 0);
  }

  const splitLinesUnits = splitLines.reduce((sum, line) => sum + Math.max(1, line.quantity), 0);
  const canSplitWaybill =
    showWaybill &&
    !isFulfillmentChild &&
    Boolean(lockedShipping) &&
    (originalUnitsCount(snapshot) >= 2 || splitLinesUnits >= 2 || savedPackages.length > 0);

  const canCreateBostaWaybill =
    showWaybill &&
    !printSokanyAwb &&
    lockedShipping === "bosta" &&
    !String(trackingNumber || "").trim();

  function bucketHasItems(bucket: SplitAlloc) {
    return Object.values(bucket).some((qty) => qty > 0);
  }

  function qtyOfLineInBuckets(lineIndex: number, buckets: SplitAlloc[]) {
    return buckets.reduce((sum, bucket) => sum + Math.max(0, Number(bucket[lineIndex] || 0)), 0);
  }

  function setLineQtyInBucket(lineIndex: number, bucketIndex: number, nextQty: number, lineMax: number) {
    setSplitModalError("");
    setSplitBuckets((prev) => {
      const next = prev.map((bucket) => ({ ...bucket }));
      const clamped = Math.max(0, Math.min(lineMax, Math.floor(nextQty)));
      if (clamped <= 0) delete next[bucketIndex][lineIndex];
      else next[bucketIndex][lineIndex] = clamped;
      let total = qtyOfLineInBuckets(lineIndex, next);
      if (total > lineMax) {
        let excess = total - lineMax;
        for (let i = 0; i < next.length && excess > 0; i += 1) {
          if (i === bucketIndex) continue;
          const have = Math.max(0, Number(next[i][lineIndex] || 0));
          const take = Math.min(have, excess);
          const left = have - take;
          if (left <= 0) delete next[i][lineIndex];
          else next[i][lineIndex] = left;
          excess -= take;
        }
      }
      return next;
    });
  }

  function splitAllocationIssues() {
    const issues: string[] = [];
    if (splitBuckets.length < 2) issues.push("اختَر حزمتين على الأقل.");
    if (splitBuckets.some((bucket) => !bucketHasItems(bucket))) {
      issues.push("كل حزمة لازم فيها منتج واحد على الأقل.");
    }
    for (const line of splitLines) {
      const used = qtyOfLineInBuckets(line.index, splitBuckets);
      if (used !== line.quantity) {
        issues.push(`وزّع كل كمية «${line.name}» (${used}/${line.quantity}).`);
      }
    }
    return issues;
  }

  const splitCanSave = splitAllocationIssues().length === 0 && splitLines.length > 0;

  function fillRemainingOnLastBucket() {
    setSplitModalError("");
    setSplitBuckets((prev) => {
      const next = prev.map((bucket) => ({ ...bucket }));
      if (!next.length) return next;
      const last = next.length - 1;
      for (const line of splitLines) {
        const used = qtyOfLineInBuckets(line.index, next);
        const rem = line.quantity - used;
        if (rem > 0) {
          next[last][line.index] = Math.max(0, Number(next[last][line.index] || 0)) + rem;
        }
      }
      return next;
    });
  }

  function bucketGross(bucket: SplitAlloc, lines: SplitLine[]) {
    let sum = 0;
    for (const [idx, qty] of Object.entries(bucket)) {
      const line = lines.find((row) => row.index === Number(idx));
      if (!line || qty <= 0) continue;
      const unit = line.quantity > 0 ? line.lineTotal / line.quantity : 0;
      sum += unit * qty;
    }
    if (sum > 0) return Math.round(sum * 100) / 100;
    return Object.values(bucket).reduce((acc, qty) => acc + Math.max(0, qty), 0);
  }

  function previewCods(
    buckets: SplitAlloc[],
    lines: SplitLine[],
    net: number,
    deposit = 0,
    bearerIndex = 0,
  ) {
    const safeNet = Math.max(0, Math.round(net * 100) / 100);
    const safeDeposit = Math.max(0, Math.round(deposit * 100) / 100);
    const weights = buckets.map((bucket) => bucketGross(bucket, lines));
    if (
      safeDeposit > 0 &&
      Number.isInteger(bearerIndex) &&
      bearerIndex >= 0 &&
      bearerIndex < buckets.length
    ) {
      const codes = weights.map((gross, index) => (index === bearerIndex ? 0 : gross));
      const othersSum = Math.round(codes.reduce((a, b) => a + b, 0) * 100) / 100;
      codes[bearerIndex] = Math.max(0, Math.round((safeNet - othersSum) * 100) / 100);
      return codes;
    }
    const weightTotal = weights.reduce((a, b) => a + b, 0);
    if (weightTotal <= 0) return buckets.map(() => 0);
    const codes: number[] = [];
    let assigned = 0;
    for (let i = 0; i < buckets.length; i += 1) {
      if (i === buckets.length - 1) {
        codes.push(Math.round((safeNet - assigned) * 100) / 100);
        break;
      }
      const share = Math.round(((safeNet * weights[i]) / weightTotal) * 100) / 100;
      codes.push(share);
      assigned += share;
    }
    return codes;
  }

  async function refreshSplitPackages() {
    if (!confirmationId || isFulfillmentChild) return;
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/waybill-packages`);
    const data = (await res.json().catch(() => ({}))) as {
      lines?: SplitLine[];
      netCollect?: number;
      deposit?: number;
      packages?: SplitPackage[];
      message?: string;
    };
    if (!res.ok) return;
    setSplitLines(Array.isArray(data.lines) ? data.lines : []);
    setSplitNet(Number(data.netCollect) || 0);
    setSplitDeposit(Math.max(0, Number(data.deposit) || 0));
    setSavedPackages(Array.isArray(data.packages) ? data.packages : []);
  }

  async function openSplitModal() {
    setSplitOpen(true);
    setSplitLoading(true);
    setSplitModalError("");
    tell("");
    try {
      const res = await fetch(`/api/cs/confirmations/${confirmationId}/waybill-packages`);
      const data = (await res.json().catch(() => ({}))) as {
        lines?: SplitLine[];
        netCollect?: number;
        deposit?: number;
        packages?: SplitPackage[];
        message?: string;
      };
      if (!res.ok) {
        tell(data.message || "تعذر تحميل أصناف التقسيم.");
        setSplitOpen(false);
        return;
      }
      const lines = Array.isArray(data.lines) ? data.lines : [];
      setSplitLines(lines);
      setSplitNet(Number(data.netCollect) || 0);
      const nextDeposit = Math.max(0, Number(data.deposit) || 0);
      setSplitDeposit(nextDeposit);
      setDepositPackageIndex(0);
      setSavedPackages(Array.isArray(data.packages) ? data.packages : []);
      if (Array.isArray(data.packages) && data.packages.length >= 2) {
        setSplitBuckets(
          data.packages.map((pkg) => {
            const alloc: SplitAlloc = {};
            for (const line of pkg.lines || []) {
              const idx = Number(line.index);
              const qty = Math.max(1, Math.floor(Number(line.quantity) || 1));
              if (Number.isFinite(idx)) alloc[idx] = qty;
            }
            return alloc;
          }),
        );
      } else {
        setSplitBuckets([{}, {}]);
      }
    } finally {
      setSplitLoading(false);
    }
  }

  async function saveSplitPackages() {
    if (splitSaving) return;
    const issues = splitAllocationIssues();
    if (issues.length) {
      setSplitModalError(issues[0]);
      tell(issues[0]);
      return;
    }
    setSplitSaving(true);
    setSplitModalError("");
    tell("");
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/waybill-packages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packages: splitBuckets.map((bucket) => ({
          allocations: Object.entries(bucket)
            .map(([lineIndex, quantity]) => ({
              lineIndex: Number(lineIndex),
              quantity: Number(quantity),
            }))
            .filter((row) => row.quantity > 0),
        })),
        depositPackageIndex: splitDeposit > 0 ? depositPackageIndex : undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      packages?: SplitPackage[];
      netCollect?: number;
    };
    setSplitSaving(false);
    if (!res.ok) {
      const msg = data.message || "تعذر حفظ التقسيم.";
      setSplitModalError(msg);
      tell(msg);
      return;
    }
    setSavedPackages(Array.isArray(data.packages) ? data.packages : []);
    if (typeof data.netCollect === "number") setSplitNet(data.netCollect);
    setSplitModalError("");
    setSplitOpen(false);
    tell(
      `تم حفظ التقسيم على ${data.packages?.length || splitBuckets.length} بوالص. اضغطي «إنشاء وطباعة الكل» أو لكل جزء.`,
    );
  }

  async function createAndPrintAllDraftPackages() {
    const drafts = savedPackages.filter(
      (pkg) => pkg.provider === "bosta" && !isBostaPackageCreated(pkg),
    );
    if (!drafts.length) {
      tell("مفيش حزم مسودة — كل الأجزاء متإنشأة. استخدمي طباعة حN أو طباعة كل البوالص.");
      return;
    }
    tell(`جاري إنشاء وطباعة ${drafts.length} بوليصة…`);
    for (const pkg of drafts) {
      await createPackageWaybill(pkg, { andPrint: true });
    }
  }

  async function clearSplitPackages() {
    if (splitSaving) return;
    setSplitSaving(true);
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/waybill-packages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear" }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      remaining?: SplitPackage[];
    };
    setSplitSaving(false);
    if (!res.ok) {
      tell(data.message || "تعذر مسح التقسيم.");
      return;
    }
    const remaining = Array.isArray(data.remaining) ? data.remaining : [];
    setSavedPackages(remaining);
    setSplitBuckets(remaining.length ? remaining.map(() => ({})) : [{}, {}]);
    tell(data.message || "تم مسح التقسيم.");
  }

  async function markPackagePrinted(packageIndex: number) {
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/waybill-packages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "markPrinted", packageIndex }),
    });
    if (!res.ok) return;
    const data = (await res.json().catch(() => ({}))) as { package?: SplitPackage };
    if (data.package) {
      setSavedPackages((prev) =>
        prev.map((pkg) => (pkg.packageIndex === packageIndex ? { ...pkg, ...data.package } : pkg)),
      );
    } else {
      await refreshSplitPackages();
    }
  }

  function isBostaPackageCreated(pkg: SplitPackage) {
    const tracking = String(pkg.tracking || "").trim();
    return Boolean(tracking) && !tracking.startsWith("WB-");
  }

  function applyCreatedPackageLocally(packageIndex: number, data: { tracking?: string; package?: SplitPackage }) {
    const tracking = String(data.package?.tracking || data.tracking || "").trim();
    setSavedPackages((prev) =>
      prev.map((row) => {
        if (row.packageIndex !== packageIndex) return row;
        if (data.package) {
          return {
            ...row,
            ...data.package,
            tracking: tracking || row.tracking,
            status: data.package.status || "created",
            bostaDeliveryId: data.package.bostaDeliveryId || row.bostaDeliveryId || "created",
          };
        }
        if (!tracking) return row;
        return {
          ...row,
          tracking,
          status: row.status === "draft" ? "created" : row.status,
          bostaDeliveryId: row.bostaDeliveryId || "created",
        };
      }),
    );
  }

  async function createPackageWaybill(
    pkg: SplitPackage,
    opts?: { force?: boolean; andPrint?: boolean },
  ) {
    if (splitBusyIndex != null) return;
    if (pkg.provider !== "bosta") return;
    if (isBostaPackageCreated(pkg) && !opts?.force) {
      await printPackageWaybill(pkg);
      return;
    }
    const andPrint = opts?.andPrint !== false;
    setSplitBusyIndex(pkg.packageIndex);
    tell("");
    try {
      const res = await fetch(
        `/api/cs/confirmations/${confirmationId}/waybill-packages/${pkg.packageIndex}/create`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force: Boolean(opts?.force) }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        tracking?: string;
        package?: SplitPackage;
        alreadyExists?: boolean;
      };
      if (!res.ok) {
        tell(data.message || "تعذر إنشاء بوليصة الجزء.");
        return;
      }
      const tracking = String(data.tracking || data.package?.tracking || "").trim();
      if (tracking) {
        setTrackingNumber(tracking);
        onTrackingChange?.(tracking);
      }
      applyCreatedPackageLocally(pkg.packageIndex, {
        ...data,
        package: data.package
          ? { ...data.package, printedAt: null, status: data.package.status || "created" }
          : undefined,
      });
      await refreshSplitPackages();
      setRecreatePackagePrompt(null);
      if (!tracking || tracking.startsWith("WB-")) {
        tell(data.message || "البوليصة اتعملت على بوسطة. اضغطي إنشاء تاني عشان نربط رقم التتبع.");
        return;
      }
      if (andPrint) {
        const toPrint: SplitPackage = {
          ...pkg,
          ...(data.package || {}),
          tracking,
          status: "created",
          printedAt: null,
          bostaDeliveryId: data.package?.bostaDeliveryId || pkg.bostaDeliveryId || "created",
        };
        setSplitBusyIndex(null);
        await printPackageWaybill(toPrint);
        return;
      }
      tell(
        data.alreadyExists
          ? data.message || `بوليصة الجزء ${pkg.packageIndex} موجودة.`
          : data.message || `تم إنشاء بوليصة الجزء ${pkg.packageIndex}.`,
      );
    } finally {
      setSplitBusyIndex(null);
    }
  }

  async function printPackageWaybill(pkg: SplitPackage) {
    if (splitBusyIndex != null) return;
    setSplitBusyIndex(pkg.packageIndex);
    tell("");
    try {
      if (pkg.provider === "sokany") {
        const popup = window.open(
          `/cs/print/sokany-awb/${confirmationId}?package=${pkg.packageIndex}`,
          `sokany-awb-p${pkg.packageIndex}`,
          "noopener,noreferrer,width=480,height=720",
        );
        if (!popup) {
          tell("المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم أعيدي المحاولة.");
          return;
        }
        setWaybillPrinted(true);
        onWaybillPrinted?.();
        await markPackagePrinted(pkg.packageIndex);
        tell(`اتفتحت بوليصة الجزء ${pkg.packageIndex} للطباعة.`);
        return;
      }
      const tracking = String(pkg.tracking || "").trim();
      if (!tracking || tracking.startsWith("WB-")) {
        tell(`الجزء ${pkg.packageIndex} لسه متعملش — اضغطي إنشاء الأول.`);
        return;
      }
      const printed = await printWaybillPdf(tracking);
      if (printed) {
        await markPackagePrinted(pkg.packageIndex);
      }
    } finally {
      setSplitBusyIndex(null);
    }
  }

  async function printAllBostaPackages() {
    const ready = savedPackages.filter(
      (pkg) => pkg.provider === "bosta" && pkg.tracking && !String(pkg.tracking).startsWith("WB-"),
    );
    const missing = savedPackages.filter(
      (pkg) => pkg.provider === "bosta" && (!pkg.tracking || String(pkg.tracking).startsWith("WB-")),
    );
    const sokanyReady = savedPackages.filter((pkg) => pkg.provider === "sokany");
    if (sokanyReady.length) {
      const items = sokanyReady.map((pkg) => `${confirmationId}:${pkg.packageIndex}`).join(",");
      window.open(`/cs/print/sokany-awb/batch?items=${encodeURIComponent(items)}`, `sokany-awb-all-${confirmationId}`);
    }
    if (!ready.length) {
      tell(
        missing.length
          ? `جزء ${missing.map((pkg) => pkg.packageIndex).join(" و")} لسه متعملش — اضغطي إنشاء للجزء الناقص.`
          : sokanyReady.length
            ? "اتفتحت بوالص سوكاني للطباعة."
            : "مفيش بوالص بوسطة جاهزة للطباعة.",
      );
      return;
    }
    const preview = window.open("", `bosta-awb-all-${confirmationId}`);
    setPrintingWaybill(true);
    tell("");
    try {
      const res = await fetch(`/api/cs/confirmations/${confirmationId}/bosta-awb?all=1`);
      if (!res.ok) {
        preview?.close();
        const data = (await res.json().catch(() => null)) as { message?: string } | null;
        tell(data?.message || "تعذر طباعة بوالص بوسطة.");
        setPrintingWaybill(false);
        return;
      }
      const blob = await res.blob();
      const signature = new TextDecoder().decode(await blob.slice(0, 4).arrayBuffer());
      if (signature !== "%PDF") {
        preview?.close();
        tell("بوسطة رجّعت ملف مش جاهز للطباعة.");
        setPrintingWaybill(false);
        return;
      }
      printFetchedBostaPdf(blob, preview, confirmationId);
      if (missing.length) {
        tell(`اتطبعت الأجزاء الجاهزة. جزء ${missing.map((pkg) => pkg.packageIndex).join(" و")} لسه متعملش.`);
      }
    } catch {
      preview?.close();
      setPrintingWaybill(false);
      tell("تعذر طباعة بوالص بوسطة.");
    }
  }
  const [fulfillmentChildren, setFulfillmentChildren] = useState<FulfillmentChild[]>([]);
  const [monaCouriers, setMonaCouriers] = useState<MonaCourierOpt[]>([]);
  const [partyName, setPartyName] = useState("");
  const [partyPhone, setPartyPhone] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [partyGovernorate, setPartyGovernorate] = useState("");
  const [partyArea, setPartyArea] = useState("");
  const [partyCityId, setPartyCityId] = useState("");
  const [partyDistrictId, setPartyDistrictId] = useState("");
  const answerName = String(answers.find((row) => row.itemKey === "customer_name")?.value || "").trim();
  const answerPhone = String(answers.find((row) => row.itemKey === "primary_phone")?.value || "").trim();
  const answerAddress = String(answers.find((row) => row.itemKey === "address_complete")?.value || "").trim();
  const answerGovernorate = String(answers.find((row) => row.itemKey === "governorate_confirm")?.value || "").trim();
  const answerArea = String(answers.find((row) => row.itemKey === "area_confirm")?.value || "").trim();
  const answerCityId = parseBostaCityId(answers.find((row) => row.itemKey === "governorate_confirm")?.note);
  const answerDistrictId = parseBostaDistrictId(answers.find((row) => row.itemKey === "area_confirm")?.note);
  const governorateOptions = useMemo(() => {
    const names = listCsGovernorates();
    if (partyGovernorate && !names.includes(partyGovernorate)) names.unshift(partyGovernorate);
    return names;
  }, [partyGovernorate]);
  const areaOptions = useMemo(() => {
    const names = listCsAreasForGovernorate(partyGovernorate);
    if (partyArea && !names.includes(partyArea)) names.unshift(partyArea);
    return names;
  }, [partyArea, partyGovernorate]);

  useEffect(() => {
    setTrackingNumber(String(initialTracking || snapshot?.trackingNumber || "").trim());
  }, [confirmationId, initialTracking, snapshot?.trackingNumber]);

  useEffect(() => {
    setWaybillPrinted(Boolean(initialWaybillPrinted));
  }, [confirmationId, initialWaybillPrinted]);

  useEffect(() => {
    if (!showWaybill || isFulfillmentChild || !confirmationId) {
      setSavedPackages([]);
      return;
    }
    void refreshSplitPackages();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per order/waybill surface
  }, [confirmationId, showWaybill, isFulfillmentChild]);

  useEffect(() => {
    if (!onSplitControlsChange) return;
    if (!canSplitWaybill) {
      onSplitControlsChange(null);
      return;
    }
    const printablePackages = savedPackages
      .filter(
        (pkg) =>
          pkg.provider === "sokany" ||
          isBostaPackageCreated(pkg) ||
          pkg.status === "printed" ||
          Boolean(pkg.printedAt),
      )
      .map((pkg) => ({
        packageIndex: pkg.packageIndex,
        tracking: pkg.tracking,
        printed: Boolean(pkg.printedAt) || pkg.status === "printed",
      }));
    onSplitControlsChange({
      canSplit: true,
      open: () => {
        void openSplitModal();
      },
      hasPackages: savedPackages.length > 0,
      printBusy: splitBusyIndex != null || printingWaybill,
      printablePackages,
      printPackage: (packageIndex) => {
        const pkg = savedPackages.find((row) => row.packageIndex === packageIndex);
        if (pkg) void printPackageWaybill(pkg);
      },
      printAll: () => {
        void printAllBostaPackages();
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bind header to latest package print state
  }, [
    canSplitWaybill,
    onSplitControlsChange,
    savedPackages,
    splitBusyIndex,
    printingWaybill,
  ]);

  useEffect(() => {
    if (!onCreateBostaControlsChange) return;
    if (!canCreateBostaWaybill) {
      onCreateBostaControlsChange(null);
      return;
    }
    onCreateBostaControlsChange({
      canCreate: true,
      create: () => {
        void createWaybillAndPrint();
      },
      busy: creatingWaybill || printingWaybill,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCreateBostaWaybill, creatingWaybill, printingWaybill, onCreateBostaControlsChange]);

  useEffect(() => {
    setPartyName(String(answerName || snapshot?.customerName || "").trim());
    setPartyPhone(String(answerPhone || snapshot?.phone || "").trim());
    setPartyAddress(String(answerAddress || snapshot?.address || "").trim());
    // Agent Bosta dropdown answers must win over Woo snapshot (e.g. العبور under wrong city).
    setPartyGovernorate(String(answerGovernorate || snapshot?.governorate || "").trim());
    setPartyArea(String(answerArea || snapshot?.area || "").trim());
    setPartyCityId(answerCityId);
    setPartyDistrictId(answerDistrictId);
  }, [
    answerAddress,
    answerArea,
    answerCityId,
    answerDistrictId,
    answerGovernorate,
    answerName,
    answerPhone,
    confirmationId,
    snapshot?.address,
    snapshot?.area,
    snapshot?.customerName,
    snapshot?.governorate,
    snapshot?.phone,
  ]);

  function tell(text: string) {
    setMessage(text);
    onMessage?.(text);
  }

  function partyAnswers(): CsChecklistAnswerInput[] {
    const governorate = String(partyGovernorate || answerGovernorate || "").trim();
    const area = String(partyArea || answerArea || "").trim();
    const cityId = String(partyCityId || answerCityId || "").trim();
    const districtId = String(partyDistrictId || answerDistrictId || "").trim();
    const govNote =
      encodeBostaCityNote(cityId) ||
      String(answers.find((row) => row.itemKey === "governorate_confirm")?.note || "").trim() ||
      undefined;
    const areaNote =
      encodeBostaDistrictNote(districtId) ||
      String(answers.find((row) => row.itemKey === "area_confirm")?.note || "").trim() ||
      undefined;
    return [
      { itemKey: "customer_name", confirmed: Boolean(partyName.trim()), value: partyName.trim() },
      { itemKey: "primary_phone", confirmed: Boolean(partyPhone.trim()), value: partyPhone.trim() },
      { itemKey: "address_complete", confirmed: Boolean(partyAddress.trim()), value: partyAddress.trim() },
      {
        itemKey: "governorate_confirm",
        confirmed: Boolean(governorate),
        value: governorate,
        note: govNote,
      },
      {
        itemKey: "area_confirm",
        confirmed: Boolean(area),
        value: area,
        note: areaNote,
      },
    ];
  }

  async function persistParty() {
    if (!confirmationId) {
      return { ok: false as const, message: "اختَر الأوردر من اليمين عشان تنشئ بوليصة استرجاع أو استبدال." };
    }
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/bosta`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", answers: partyAnswers() }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) {
      return { ok: false as const, message: data.message || "تعذر حفظ بيانات البوليصة." };
    }
    return { ok: true as const, message: data.message || "" };
  }

  useEffect(() => {
    if (!showCard || !confirmationId) return;
    if (parts !== "card" && !canCreateFulfillment) return;
    void fetch(`/api/cs/confirmations/${confirmationId}/fulfillment`)
      .then((res) => res.json())
      .then((data: { items?: FulfillmentChild[]; couriers?: MonaCourierOpt[] }) => {
        setFulfillmentChildren(data.items || []);
        setMonaCouriers(data.couriers || []);
      })
      .catch(() => undefined);
  }, [canCreateFulfillment, confirmationId, parts, showCard]);

  useEffect(() => {
    const query = fulfillmentHitTarget === "out" ? fulfillmentOutboundQ : fulfillmentReturnQ;
    if (!fulfillmentHitTarget || query.trim().length < 2) {
      setFulfillmentHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetch(`/api/products/search?q=${encodeURIComponent(query.trim())}`)
        .then((res) => res.json())
        .then((data: { products?: Array<{ id: number; name: string; price: string; sku?: string }> }) => {
          setFulfillmentHits(
            (data.products || []).slice(0, 8).map((product) => ({
              id: product.id,
              name: product.name,
              sku: product.sku || "",
              price: String(product.price || "0"),
            })),
          );
        })
        .catch(() => setFulfillmentHits([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [fulfillmentHitTarget, fulfillmentOutboundQ, fulfillmentReturnQ]);

  function printFulfillmentWaybill(childId: number) {
    const url = `/cs/print/sokany-awb/${childId}`;
    const popup = window.open(url, `sokany-awb-${childId}`, "noopener,noreferrer,width=480,height=720");
    if (!popup) {
      tell("المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم أعيدي المحاولة.");
      return;
    }
    tell("اتفتحت بوليصة سوكانى للطباعة 10×15.");
  }

  async function printOrCreateChildBosta(child: FulfillmentChild) {
    const tracking = String(child.trackingNumber || "").trim();
    if (tracking) {
      await printWaybillPdf(tracking, child.id);
      return;
    }
    setFulfillmentBusy(true);
    tell("");
    const res = await fetch(`/api/cs/confirmations/${child.id}/bosta`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create" }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      trackingNumber?: string | null;
      bostaSyncError?: string | null;
    };
    setFulfillmentBusy(false);
    if (!res.ok || !data.trackingNumber) {
      tell(data.message || data.bostaSyncError || "تعذر إنشاء بوليصة بوسطة.");
      return;
    }
    setFulfillmentChildren((prev) =>
      prev.map((row) => (row.id === child.id ? { ...row, trackingNumber: data.trackingNumber || null } : row)),
    );
    tell(data.message || "تم إنشاء بوليصة بوسطة.");
    await printWaybillPdf(data.trackingNumber, child.id);
  }

  async function submitFulfillment() {
    if (!confirmationId) {
      tell("اختَر الأوردر من اليمين عشان تنشئ بوليصة استرجاع أو استبدال.");
      return;
    }
    const governorate = partyGovernorate.trim();
    if (!governorate) {
      tell("اختَر المحافظة في خانات البوليصة.");
      return;
    }
    if (fulfillmentDesk === "bosta" && !partyDistrictId.trim()) {
      tell("اختاري المحافظة والمنطقة من قائمة بوسطة ثم «حفظ وطباعة البوليصة».");
      return;
    }
    const persisted = await persistParty();
    if (!persisted.ok) {
      tell(persisted.message);
      return;
    }
    setFulfillmentBusy(true);
    tell(persisted.message && /قفلت تعديل البوليصة/.test(persisted.message) ? persisted.message : "");
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/fulfillment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: fulfillmentKind,
        desk: fulfillmentDesk,
        monaCourierId: fulfillmentCourierId ? Number(fulfillmentCourierId) : null,
        collectAmount: fulfillmentCollect.trim() || "0",
        outbound:
          fulfillmentKind === "exchange" && fulfillmentOutbound
            ? {
                productId: fulfillmentOutbound.productId,
                name: fulfillmentOutbound.name,
                sku: fulfillmentOutbound.sku,
                quantity: 1,
              }
            : null,
        returning: fulfillmentReturning
          ? {
              productId: fulfillmentReturning.productId,
              name: fulfillmentReturning.name,
              sku: fulfillmentReturning.sku,
              quantity: 1,
            }
          : null,
        phone: partyPhone.trim(),
        address: partyAddress.trim(),
        governorate,
        area: partyArea.trim(),
        customerName: partyName.trim(),
        cityId: partyCityId.trim() || undefined,
        districtId: partyDistrictId.trim() || undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      message?: string;
      confirmationId?: number;
      wooOrderNumber?: string;
      trackingNumber?: string | null;
      kind?: "return" | "exchange";
    } | null;
    setFulfillmentBusy(false);
    if (data?.confirmationId) {
      setFulfillmentChildren((prev) => [
        {
          id: data.confirmationId!,
          wooOrderNumber: data.wooOrderNumber || String(data.confirmationId),
          kind: data.kind || fulfillmentKind,
          trackingNumber: data.trackingNumber || null,
          shippingCompany: fulfillmentDesk,
        },
        ...prev.filter((row) => row.id !== data.confirmationId),
      ]);
    }
    if (!res.ok || !data?.confirmationId || !data.trackingNumber) {
      tell(
        data?.message ||
          (!data?.trackingNumber && data?.confirmationId
            ? fulfillmentDesk === "bosta"
              ? "تم حفظ الأوردر لكن تعذر إنشاء بوليصة بوسطة — لا يمكن الطباعة."
              : "تم حفظ الأوردر لكن تعذر إنشاء بوليصة سوكانى — لا يمكن الطباعة."
            : "تعذر إنشاء الاستبدال/الاسترجاع."),
      );
      return;
    }
    const billName = fulfillmentDesk === "bosta" ? "بوسطة" : "سوكانى";
    tell(`تم إنشاء ${fulfillmentKind === "exchange" ? "استبدال" : "استرجاع"} #${data.wooOrderNumber} وبوليصة ${billName}.`);
    if (fulfillmentDesk === "bosta") {
      await printWaybillPdf(data.trackingNumber, data.confirmationId);
    } else {
      printFulfillmentWaybill(data.confirmationId);
    }
  }

  async function fetchBostaAwbPdfBlob(
    tracking: string,
    targetId: number,
    attempts: number,
  ): Promise<{ ok: true; blob: Blob } | { ok: false; message: string; code?: string }> {
    let last: { message: string; code?: string } = { message: "تعذر طباعة بوليصة بوسطة." };
    const total = Math.max(1, attempts);
    for (let i = 0; i < total; i += 1) {
      if (i > 0) await new Promise((resolve) => window.setTimeout(resolve, 700));
      const qs = new URLSearchParams({ tracking });
      const res = await fetch(`/api/cs/confirmations/${targetId}/bosta-awb?${qs.toString()}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
        last = {
          message: data?.message || "تعذر طباعة بوليصة بوسطة.",
          code: data?.code,
        };
        continue;
      }
      const blob = await res.blob();
      const signature = new TextDecoder().decode(await blob.slice(0, 4).arrayBuffer());
      if (signature === "%PDF") return { ok: true, blob };
      last = { message: "بوسطة أنشأت البوليصة من غير ملف للطباعة.", code: "no_pdf" };
    }
    return { ok: false, message: last.message, code: last.code };
  }

  async function printWaybillPdf(
    currentTracking: string,
    targetId = confirmationId,
    opts?: { attempts?: number },
  ): Promise<boolean> {
    const tracking = currentTracking.trim();
    if (!tracking) {
      setWaybillCreatePrompt(true);
      return false;
    }
    const preview = window.open("", `bosta-awb-${targetId}-${tracking.slice(-8)}`);
    setPrintingWaybill(true);
    tell("");
    const fetched = await fetchBostaAwbPdfBlob(tracking, targetId, opts?.attempts ?? 1);
    if (!fetched.ok) {
      preview?.close();
      setPrintingWaybill(false);
      const missing =
        fetched.code === "missing_waybill" ||
        /مفيش بوليصة|غير موجود|not found|404/i.test(fetched.message || "");
      // Tracking already exists on this order — never pretend there is no waybill.
      if (missing && targetId === confirmationId && !String(trackingNumber || tracking).trim()) {
        setWaybillCreatePrompt(true);
        tell("");
        return false;
      }
      tell(
        missing
          ? "البوليصة موجودة على بوسطة لكن ملف الطباعة لسه مش جاهز — اضغطي طباعة تاني."
          : fetched.message || "تعذر طباعة بوليصة بوسطة.",
      );
      return false;
    }
    printFetchedBostaPdf(fetched.blob, preview, targetId);
    return true;
  }

  function printFetchedBostaPdf(blob: Blob, preview: Window | null, targetId: number) {
    const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    let marked = false;
    const release = (target: Window | null, frame?: HTMLIFrameElement) => {
      window.setTimeout(() => {
        frame?.remove();
        if (target && !target.closed) target.close();
        URL.revokeObjectURL(url);
      }, 1500);
    };
    const markPrinted = () => {
      if (marked) return;
      marked = true;
      setPrintingWaybill(false);
      setWaybillPrinted(true);
      onWaybillPrinted?.();
      tell("البوليصة اتطبعت. تقدر تحفظ الأوردر.");
      void fetch(`/api/cs/confirmations/${targetId}/bosta-awb`, { method: "POST" });
    };
    const printWhenReady = (target: Window, frame?: HTMLIFrameElement, alreadyLoaded = false) => {
      let started = false;
      const arm = () => {
        if (started || target.closed) return;
        started = true;
        window.setTimeout(() => {
          if (target.closed) {
            setPrintingWaybill(false);
            tell("اتقفلت نافذة الطباعة قبل ما البوليصة تطبع.");
            URL.revokeObjectURL(url);
            return;
          }
          target.focus();
          try {
            target.print();
          } catch {
            setPrintingWaybill(false);
            tell("تعذر فتح نافذة الطباعة.");
            release(target, frame);
            return;
          }
          markPrinted();
          target.addEventListener("afterprint", () => release(target, frame), { once: true });
        }, 120);
      };
      if (alreadyLoaded) {
        arm();
        return;
      }
      target.addEventListener("load", arm);
      window.setTimeout(arm, 2500);
    };
    if (preview && !preview.closed) {
      printWhenReady(preview);
      preview.location.href = url;
      return;
    }
    const frame = document.createElement("iframe");
    frame.setAttribute("title", "طباعة البوليصة");
    frame.style.position = "fixed";
    frame.style.inset = "0";
    frame.style.zIndex = "80";
    frame.style.width = "100%";
    frame.style.height = "100%";
    frame.style.border = "0";
    frame.style.background = "#fff";
    frame.onload = () => {
      const win = frame.contentWindow;
      if (!win) {
        setPrintingWaybill(false);
        tell("تعذر فتح نافذة الطباعة.");
        frame.remove();
        URL.revokeObjectURL(url);
        return;
      }
      printWhenReady(win, frame, true);
    };
    document.body.appendChild(frame);
    frame.src = url;
  }

  function openSokanyPrintFallback(printUrl: string) {
    const existing = document.getElementById("sokany-awb-print-frame");
    existing?.remove();
    const frame = document.createElement("iframe");
    frame.id = "sokany-awb-print-frame";
    frame.setAttribute("title", "طباعة بوليصة سوكانى");
    frame.style.position = "fixed";
    frame.style.inset = "0";
    frame.style.zIndex = "80";
    frame.style.width = "100%";
    frame.style.height = "100%";
    frame.style.border = "0";
    frame.style.background = "#fff";
    frame.src = printUrl;
    document.body.appendChild(frame);
    tell("اتفتحت بوليصة سوكانى للطباعة 10×15.");
  }

  async function openSokanyAwb() {
    // Open blank window synchronously so the click gesture is not lost after await.
    // Do not use noopener here — we need the Window handle to set location after fetch.
    const preview = window.open("", `sokany-awb-${confirmationId}`, "width=480,height=720");
    setPrintingWaybill(true);
    tell("");
    try {
      const persisted = await persistParty();
      if (!persisted.ok) {
        preview?.close();
        tell(persisted.message);
        return;
      }
      const res = await fetch(`/api/cs/confirmations/${confirmationId}/sokany-awb`);
      const data = (await res.json().catch(() => ({}))) as { message?: string; tracking?: string; printUrl?: string };
      if (!res.ok) {
        preview?.close();
        tell(data.message || "تعذر إنشاء بوليصة سوكانى.");
        return;
      }
      if (data.tracking) {
        setTrackingNumber(data.tracking);
        onTrackingChange?.(data.tracking);
      }
      const printUrl = data.printUrl || `/cs/print/sokany-awb/${confirmationId}`;
      setWaybillPrinted(true);
      onWaybillPrinted?.();
      setWaybillCreatePrompt(false);
      if (preview && !preview.closed) {
        preview.location.href = printUrl;
        tell("اتفتحت بوليصة سوكانى للطباعة 10×15.");
        return;
      }
      openSokanyPrintFallback(printUrl);
    } finally {
      setPrintingWaybill(false);
    }
  }

  async function printWaybill() {
    if (savedPackages.length > 0) {
      if (printSokanyAwb || savedPackages.every((pkg) => pkg.provider === "sokany")) {
        const items = savedPackages.map((pkg) => `${confirmationId}:${pkg.packageIndex}`).join(",");
        window.open(
          `/cs/print/sokany-awb/batch?items=${encodeURIComponent(items)}`,
          `sokany-awb-all-${confirmationId}`,
        );
        tell("اتفتحت بوالص الأجزاء للطباعة.");
        return;
      }
      await printAllBostaPackages();
      return;
    }
    if (printSokanyAwb) {
      await openSokanyAwb();
      return;
    }
    // Print must not wait on Bosta party sync — that was the main delay before the PDF.
    await printWaybillPdf(trackingNumber);
  }

  async function createWaybillAndPrint() {
    if (creatingWaybill || printingWaybill) return;
    if (savedPackages.length > 0) {
      setWaybillCreatePrompt(false);
      tell("الأوردر مقسوم — أنشئي بوليصة كل جزء من التقسيم، مش بوليصة أوردر كامل.");
      return;
    }
    if (printSokanyAwb) {
      await openSokanyAwb();
      return;
    }
    setCreatingWaybill(true);
    tell("");
    const res = await fetch(`/api/cs/confirmations/${confirmationId}/bosta`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", answers: partyAnswers() }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      trackingNumber?: string | null;
      bostaSyncError?: string | null;
    };
    setCreatingWaybill(false);
    if (!res.ok || !data.trackingNumber) {
      tell(data.message || data.bostaSyncError || "تعذر إنشاء بوليصة بوسطة.");
      return;
    }
    setTrackingNumber(data.trackingNumber);
    onTrackingChange?.(data.trackingNumber);
    setWaybillCreatePrompt(false);
    // Retry PDF briefly — Bosta often lags right after create (esp. tried-to-pay).
    const printed = await printWaybillPdf(data.trackingNumber, confirmationId, { attempts: 3 });
    if (!printed) {
      tell(
        `تم إنشاء البوليصة وربطها (${data.trackingNumber}) لكن الطباعة فشلت — اضغطي «طباعة البوليصة».`,
      );
    }
  }

  const deskCouriers = monaCouriers.filter((row) => row.bucket === fulfillmentDesk);
  const originalItems = snapshot?.items || [];
  const missingOrder = !confirmationId;
  const missingGovernorate = Boolean(confirmationId) && !partyGovernorate.trim();
  const missingBostaDistrict =
    Boolean(confirmationId) && fulfillmentDesk === "bosta" && !partyDistrictId.trim();

  return (
    <div className="space-y-2" dir="rtl">
      {showSummary ? (
        <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-[#14213D]/10">
          <p className="text-sm font-extrabold text-[#14213D]">#{snapshot?.number || confirmationId}</p>
          <p className="text-xs font-bold text-[#14213D]/70">
            {snapshot?.customerName || "—"} · <span dir="ltr">{snapshot?.phone || "—"}</span>
          </p>
          {snapshot?.waybillTotal || snapshot?.total ? (
            <p className="text-xs font-bold">{snapshot.waybillTotal || snapshot.total} ج.م</p>
          ) : null}
          {originalItems.map((item, index) => (
            <p key={`${item.name}-${index}`} className="text-[11px] font-bold text-[#14213D]/80">
              {item.name} × {item.quantity}
            </p>
          ))}
        </div>
      ) : null}
      {message && (showSummary || showCard) ? (
        <p className="rounded-xl bg-[#14213D] px-3 py-2 text-xs font-bold text-white">{message}</p>
      ) : null}

      {showCard && (parts === "card" || canCreateFulfillment) ? (
        <div className="rounded-2xl bg-[#FFF8E7] p-3 shadow-sm ring-2 ring-inset ring-[#FCA311]">
          <p className="text-sm font-extrabold text-[#14213D]">استبدال / استرجاع</p>
          <p className="mt-0.5 text-[11px] font-bold text-[#14213D]/70">
            لا يغيّر الأوردر الأصلي — سيد/عيد/مؤمن يطبعوا بوليصة سوكانى، وبوسطة تطبع بوليصة بوسطة. رسوم الشحن عند تم بنجاح.
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["exchange", "استبدال"],
                  ["return", "استرجاع"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFulfillmentKind(value)}
                  className={`${compactBtn} ${
                    fulfillmentKind === value ? "bg-[#14213D] text-white" : "bg-white text-[#14213D] ring-1 ring-[#E5E5E5]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["sayed_temima", "سيد تميمة"],
                  ["eid", "عيد"],
                  ["momen", "مؤمن"],
                  ["bosta", "بوسطة"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setFulfillmentDesk(value);
                    setFulfillmentCourierId("");
                  }}
                  className={`${compactBtn} ${
                    fulfillmentDesk === value ? "bg-[#FCA311] text-black" : "bg-white text-[#14213D] ring-1 ring-[#E5E5E5]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {fulfillmentDesk === "eid" || fulfillmentDesk === "momen" ? (
            <label className="mt-2 block text-[11px] font-extrabold text-[#14213D]">
              المندوب
              <select
                value={fulfillmentCourierId}
                onChange={(e) => setFulfillmentCourierId(e.target.value)}
                className={`${inputCls} mt-1`}
              >
                <option value="">اختَر المندوب</option>
                {deskCouriers.map((courier) => (
                  <option key={courier.id} value={String(courier.id)}>
                    {courier.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="mt-2 block text-[11px] font-extrabold text-[#14213D]">
            {fulfillmentKind === "return" ? "المبلغ اللي هيتدفع للعميل" : "قيمة التحصيل (+) أو رد الفرق (−)"}
            <input
              dir="ltr"
              inputMode="decimal"
              value={fulfillmentCollect}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^\d.\-]/g, "");
                const cleaned = raw.replace(/(?!^)-/g, "").replace(/(\..*)\./g, "$1");
                setFulfillmentCollect(cleaned);
              }}
              placeholder="0 أو -150"
              className={`${inputCls} mt-1`}
            />
            <span className="mt-0.5 block text-[10px] font-bold text-[#14213D]/65">
              {fulfillmentKind === "return"
                ? fulfillmentDesk === "bosta"
                  ? "الاسترجاع على بوسطة نوع 25: استلام من عنوان العميل، وقيمة المرتجع على البوليصة."
                  : "الاسترجاع ينقص حساب المندوب لأنه يدفع للعميل. بوليصة سوكانى نوع استرجاع، والوصف فيه اسم المنتج الراجع، وقيمة المرتجع تظهر على البوليصة."
                : fulfillmentDesk === "bosta"
                  ? "الاستبدال على بوسطة نوع 30: توصيل البديل لعنوان العميل. موجب = تحصيل على البوليصة · سالب = رد فرق في الوصف."
                  : "موجب = مبلغ التحصيل على بوليصة استبدال سوكانى · سالب = رد فرق ينقص الحساب · الوصف: منتج خارج + منتج راجع"}
            </span>
          </label>
          {fulfillmentKind === "exchange" ? (
            <div className="mt-2">
              <p className="text-[11px] font-extrabold text-[#14213D]">منتج خارج (هيستبدل به)</p>
              <input
                value={fulfillmentOutboundQ}
                onChange={(e) => {
                  setFulfillmentOutboundQ(e.target.value);
                  setFulfillmentHitTarget("out");
                }}
                placeholder="ابحث باسم المنتج"
                className={`${inputCls} mt-1`}
              />
              {fulfillmentOutbound ? (
                <p className="mt-1 text-[11px] font-bold text-emerald-800">
                  {fulfillmentOutbound.name}
                  {fulfillmentOutbound.productId != null && fulfillmentOutbound.productId <= 0 ? (
                    <span className="mr-1 text-[#14213D]/60"> · مكتوب يدويًا</span>
                  ) : null}
                </p>
              ) : null}
              {fulfillmentHitTarget === "out" && fulfillmentHits.length ? (
                <ul className="mt-1 max-h-36 overflow-y-auto rounded-lg bg-white ring-1 ring-[#E5E5E5]">
                  {fulfillmentHits.map((hit) => (
                    <li key={`out-${hit.id}`}>
                      <button
                        type="button"
                        className="block w-full px-2 py-1.5 text-right text-[11px] font-bold hover:bg-[#F5F5F0]"
                        onClick={() => {
                          setFulfillmentOutbound({ productId: hit.id, name: hit.name, sku: hit.sku });
                          setFulfillmentOutboundQ(hit.name);
                          setFulfillmentHits([]);
                          setFulfillmentHitTarget(null);
                        }}
                      >
                        {hit.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {fulfillmentOutboundQ.trim().length >= 2 ? (
                <button
                  type="button"
                  className="mt-1 rounded-lg bg-white px-2 py-1 text-[11px] font-extrabold text-[#14213D] ring-1 ring-[#14213D]/20"
                  onClick={() => {
                    const name = fulfillmentOutboundQ.trim();
                    setFulfillmentOutbound({ productId: customReturnProductId(name), name, sku: "" });
                    setFulfillmentHits([]);
                    setFulfillmentHitTarget(null);
                  }}
                >
                  استخدم الاسم المكتوب: {fulfillmentOutboundQ.trim()}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-2">
            <p className="text-[11px] font-extrabold text-[#14213D]">منتج راجع من العميل</p>
            {originalItems.length ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {originalItems.map((item, index) => (
                  <button
                    key={`orig-${index}`}
                    type="button"
                    onClick={() =>
                      setFulfillmentReturning({
                        productId: null,
                        name: item.name,
                        sku: item.sku || "",
                      })
                    }
                    className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#E5E5E5]`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            ) : null}
            <input
              value={fulfillmentReturnQ}
              onChange={(e) => {
                setFulfillmentReturnQ(e.target.value);
                setFulfillmentHitTarget("back");
              }}
              placeholder="أو ابحث عن منتج تاني"
              className={`${inputCls} mt-1`}
            />
            {fulfillmentReturning ? (
              <p className="mt-1 text-[11px] font-bold text-emerald-800">
                {fulfillmentReturning.name}
                {fulfillmentReturning.productId != null && fulfillmentReturning.productId <= 0 ? (
                  <span className="mr-1 text-[#14213D]/60"> · مكتوب يدويًا</span>
                ) : null}
              </p>
            ) : null}
            {fulfillmentHitTarget === "back" && fulfillmentHits.length ? (
              <ul className="mt-1 max-h-36 overflow-y-auto rounded-lg bg-white ring-1 ring-[#E5E5E5]">
                {fulfillmentHits.map((hit) => (
                  <li key={`back-${hit.id}`}>
                    <button
                      type="button"
                      className="block w-full px-2 py-1.5 text-right text-[11px] font-bold hover:bg-[#F5F5F0]"
                      onClick={() => {
                        setFulfillmentReturning({ productId: hit.id, name: hit.name, sku: hit.sku });
                        setFulfillmentReturnQ(hit.name);
                        setFulfillmentHits([]);
                        setFulfillmentHitTarget(null);
                      }}
                    >
                      {hit.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {fulfillmentReturnQ.trim().length >= 2 ? (
              <button
                type="button"
                className="mt-1 rounded-lg bg-white px-2 py-1 text-[11px] font-extrabold text-[#14213D] ring-1 ring-[#14213D]/20"
                onClick={() => {
                  const name = fulfillmentReturnQ.trim();
                  setFulfillmentReturning({ productId: customReturnProductId(name), name, sku: "" });
                  setFulfillmentHits([]);
                  setFulfillmentHitTarget(null);
                }}
              >
                استخدم الاسم المكتوب: {fulfillmentReturnQ.trim()}
              </button>
            ) : null}
          </div>
          <div className="mt-3 grid gap-2 rounded-xl bg-white/80 p-2 ring-1 ring-[#FCA311]/40">
            <p className="text-[11px] font-extrabold text-[#14213D]">بيانات البوليصة</p>
            <label className="block text-[11px] font-extrabold text-[#14213D]">
              الاسم
              <input value={partyName} onChange={(e) => setPartyName(e.target.value)} className={`${inputCls} mt-1`} />
            </label>
            <label className="block text-[11px] font-extrabold text-[#14213D]">
              الموبايل
              <input
                dir="ltr"
                value={partyPhone}
                onChange={(e) => setPartyPhone(e.target.value)}
                className={`${inputCls} mt-1`}
              />
            </label>
            <label className="block text-[11px] font-extrabold text-[#14213D]">
              العنوان
              <textarea
                value={partyAddress}
                onChange={(e) => setPartyAddress(e.target.value)}
                rows={2}
                className={`${inputCls} mt-1`}
              />
            </label>
            {fulfillmentDesk === "bosta" ? (
              <div className="mt-2 space-y-1">
                <p className="text-[11px] font-extrabold text-[#14213D]">المحافظة والمنطقة (قائمة بوسطة)</p>
                <BostaPlaceSelect
                  selectClassName={inputCls}
                  governorate={partyGovernorate}
                  area={partyArea}
                  cityId={partyCityId}
                  districtId={partyDistrictId}
                  onChange={(next) => {
                    setPartyGovernorate(next.governorate);
                    setPartyArea(next.area);
                    setPartyCityId(next.cityId);
                    setPartyDistrictId(next.districtId);
                  }}
                />
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-[11px] font-extrabold text-[#14213D]">
                  المحافظة
                  <select
                    value={partyGovernorate}
                    onChange={(e) => setPartyGovernorate(e.target.value)}
                    className={`${inputCls} mt-1`}
                  >
                    <option value="">اختَر المحافظة</option>
                    {governorateOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[11px] font-extrabold text-[#14213D]">
                  المنطقة
                  <input
                    list={`cs-waybill-areas-${confirmationId || "new"}`}
                    value={partyArea}
                    onChange={(e) => setPartyArea(e.target.value)}
                    className={`${inputCls} mt-1`}
                  />
                  <datalist id={`cs-waybill-areas-${confirmationId || "new"}`}>
                    {areaOptions.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </label>
              </div>
            )}
          </div>
          {missingOrder ? (
            <p className="mt-2 rounded-lg bg-red-50 px-2 py-1.5 text-[11px] font-extrabold text-red-800">
              اختَر الأوردر من اليمين عشان تنشئ بوليصة استرجاع أو استبدال.
            </p>
          ) : null}
          {missingGovernorate ? (
            <p className="mt-2 rounded-lg bg-red-50 px-2 py-1.5 text-[11px] font-extrabold text-red-800">
              اختَر المحافظة في خانات البوليصة.
            </p>
          ) : null}
          {missingBostaDistrict ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] font-extrabold text-amber-900">
              اختاري منطقة من قائمة بوسطة (النص الحر من الكارت مش يكفي).
            </p>
          ) : null}
          <button
            type="button"
            disabled={fulfillmentBusy || missingOrder || missingGovernorate || missingBostaDistrict}
            onClick={() => void submitFulfillment()}
            className="mt-2 w-full rounded-xl bg-[#14213D] px-3 py-2 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {fulfillmentBusy ? "جاري الحفظ…" : "حفظ وطباعة البوليصة"}
          </button>
          {fulfillmentChildren.length ? (
            <ul className="mt-2 space-y-1">
              {fulfillmentChildren.map((child) => (
                <li
                  key={child.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2 py-1.5 text-[11px] font-bold"
                >
                  <Link href={`/cs/orders/${child.id}`} className="underline">
                    #{child.wooOrderNumber} · {child.kind === "exchange" ? "استبدال" : "استرجاع"}
                  </Link>
                  <button
                    type="button"
                    disabled={fulfillmentBusy || printingWaybill}
                    className="rounded-lg bg-[#059669] px-2 py-1 text-[10px] font-extrabold text-white disabled:opacity-60"
                    onClick={() => {
                      if (child.shippingCompany === "bosta") {
                        void printOrCreateChildBosta(child);
                      } else {
                        printFulfillmentWaybill(child.id);
                      }
                    }}
                  >
                    {child.trackingNumber ? "طباعة" : "إنشاء وطباعة"}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {showWaybill && canSplitWaybill && (!hideInlineSplitButton || savedPackages.length > 0) ? (
        <div className="rounded-xl bg-white p-2 shadow-sm ring-1 ring-[#14213D]/10">
          {!hideInlineSplitButton ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-extrabold text-[#14213D]">تقسيم البوليصة</p>
              <button
                type="button"
                onClick={() => void openSplitModal()}
                className={`${compactBtn} bg-[#FFF8E7] text-[#14213D] ring-1 ring-[#FCA311]/50`}
              >
                {savedPackages.length ? "تعديل التقسيم" : "تقسيم البوليصة"}
              </button>
              {savedPackages.some((pkg) => pkg.provider === "bosta" && !isBostaPackageCreated(pkg)) ? (
                <button
                  type="button"
                  disabled={printingWaybill || splitBusyIndex != null}
                  onClick={() => void createAndPrintAllDraftPackages()}
                  className={`${compactBtn} bg-[#14213D] text-white disabled:opacity-60`}
                >
                  إنشاء وطباعة الكل
                </button>
              ) : null}
              {savedPackages.some(
                (pkg) =>
                  pkg.provider === "sokany" ||
                  isBostaPackageCreated(pkg) ||
                  (pkg.tracking && !pkg.tracking.startsWith("WB-")),
              ) ? (
                <button
                  type="button"
                  disabled={printingWaybill || splitBusyIndex != null}
                  onClick={() => void printAllBostaPackages()}
                  className={`${compactBtn} bg-[#059669] text-white disabled:opacity-60`}
                >
                  طباعة كل البوالص
                </button>
              ) : null}
              {savedPackages.length ? (
                <button
                  type="button"
                  disabled={splitSaving}
                  onClick={() => void clearSplitPackages()}
                  className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#14213D]/20`}
                >
                  مسح التقسيم
                </button>
              ) : null}
            </div>
          ) : savedPackages.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#14213D]">بوالص مقسّمة — إنشاء وطباعة لكل جزء</p>
                <p className="text-[10px] font-bold text-[#14213D]/60">
                  اضغطي «إنشاء وطباعة» لكل حزمة أو «إنشاء وطباعة الكل». زر «مطبوع» تحت = التراك الرئيسي فقط
                </p>
              </div>
              {savedPackages.some((pkg) => pkg.provider === "bosta" && !isBostaPackageCreated(pkg)) ? (
                <button
                  type="button"
                  disabled={printingWaybill || splitBusyIndex != null}
                  onClick={() => void createAndPrintAllDraftPackages()}
                  className={`${compactBtn} bg-[#14213D] text-white disabled:opacity-60`}
                >
                  إنشاء وطباعة الكل
                </button>
              ) : null}
              {savedPackages.some(
                (pkg) =>
                  pkg.provider === "sokany" ||
                  isBostaPackageCreated(pkg) ||
                  (pkg.tracking && !pkg.tracking.startsWith("WB-")),
              ) ? (
                <button
                  type="button"
                  disabled={printingWaybill || splitBusyIndex != null}
                  onClick={() => void printAllBostaPackages()}
                  className={`${compactBtn} bg-[#059669] text-white disabled:opacity-60`}
                >
                  طباعة كل البوالص
                </button>
              ) : null}
              <button
                type="button"
                disabled={splitSaving}
                onClick={() => void clearSplitPackages()}
                className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#14213D]/20`}
              >
                مسح التقسيم
              </button>
            </div>
          ) : null}
          {savedPackages.length ? (
            <ul className="mt-2 space-y-1.5">
              {savedPackages.map((pkg) => {
                const created =
                  pkg.provider === "sokany" ||
                  isBostaPackageCreated(pkg) ||
                  pkg.status === "printed" ||
                  Boolean(pkg.printedAt);
                const printed = Boolean(pkg.printedAt) || pkg.status === "printed";
                const busy = splitBusyIndex === pkg.packageIndex;
                return (
                  <li
                    key={pkg.packageIndex}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-extrabold text-[#14213D]">
                        <span className="ml-1 inline-flex min-w-[1.6rem] justify-center rounded bg-[#14213D] px-1.5 py-0.5 text-[10px] font-black text-white">
                          ح{pkg.packageIndex}
                        </span>
                        جزء {pkg.packageIndex} من {pkg.packageCount || savedPackages.length}
                        <span className="mx-1 text-[#14213D]/40">·</span>
                        {pkg.cod.toLocaleString("ar-EG")} ج.م
                      </p>
                      <p className="truncate text-[10px] font-bold text-[#14213D]/70" dir="ltr">
                        {pkg.tracking || "—"}
                      </p>
                      <p className="truncate text-[10px] font-bold text-[#14213D]/60">{pkg.description}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pkg.provider === "bosta" && !created ? (
                        <button
                          type="button"
                          disabled={splitBusyIndex != null}
                          onClick={() => void createPackageWaybill(pkg, { andPrint: true })}
                          className={`${compactBtn} bg-[#14213D] text-white disabled:opacity-60`}
                        >
                          {busy ? "…" : "إنشاء وطباعة"}
                        </button>
                      ) : null}
                      {created ? (
                        <span className={`${compactBtn} bg-[#14213D]/10 text-[#14213D]`}>تم الإنشاء</span>
                      ) : null}
                      {pkg.provider === "bosta" && created ? (
                        <button
                          type="button"
                          disabled={splitBusyIndex != null}
                          onClick={() => setRecreatePackagePrompt(pkg)}
                          className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#14213D]/20 disabled:opacity-60`}
                        >
                          إعادة إنشاء
                        </button>
                      ) : null}
                      {created && !printed ? (
                        <button
                          type="button"
                          disabled={splitBusyIndex != null || printingWaybill}
                          onClick={() => void printPackageWaybill(pkg)}
                          className={`${compactBtn} bg-[#059669] text-white disabled:opacity-60`}
                        >
                          {busy || printingWaybill ? "…" : "طباعة"}
                        </button>
                      ) : null}
                      {printed ? (
                        <button
                          type="button"
                          disabled={splitBusyIndex != null || printingWaybill}
                          onClick={() => void printPackageWaybill(pkg)}
                          className={`${compactBtn} bg-[#059669]/15 text-[#059669] ring-1 ring-[#059669]/30 disabled:opacity-60`}
                          title="إعادة طباعة"
                        >
                          {busy || printingWaybill ? "…" : "تم الطباعة"}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}

      {showWaybill && canCreateBostaWaybill && !onCreateBostaControlsChange ? (
        <button
          type="button"
          disabled={creatingWaybill || printingWaybill}
          onClick={() => void createWaybillAndPrint()}
          className="w-full rounded-xl bg-[#059669] px-3 py-2 text-sm font-extrabold text-white disabled:opacity-60"
        >
          {creatingWaybill || printingWaybill ? "جاري الإنشاء…" : "إنشاء بوليصة"}
        </button>
      ) : null}

      {showWaybill ? (
      <div className="grid shrink-0 grid-cols-1 items-stretch gap-2 sm:grid-cols-3">
        {leadingSlot}

        <div
          className={`flex h-full flex-col rounded-xl p-1.5 shadow-sm ring-2 ring-inset ${
            shippingMissing ? "ring-red-500 bg-white" : "ring-[#FCA311] bg-[#FCA311]/20"
          }`}
        >
          <p className="text-xs font-extrabold text-[#14213D]">شركة الشحن</p>
          <p className="mt-1 text-[11px] font-extrabold text-[#14213D]">
            {lockedShipping ? SHIPPING_COMPANY_LABEL[lockedShipping] || lockedShipping : "لم تُحدد بعد"}
          </p>
        </div>

        {trailingSlot}

        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (printingWaybill || creatingWaybill) return;
            void printWaybill();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (printingWaybill || creatingWaybill) return;
              void printWaybill();
            }
          }}
          className="flex h-full cursor-pointer flex-col rounded-xl bg-[#059669]/15 p-1.5 shadow-sm ring-2 ring-inset ring-[#059669]"
        >
          <p className="text-xs font-extrabold text-[#14213D]">طباعة البوليصة</p>
          <button
            type="button"
            disabled={printingWaybill || creatingWaybill}
            className={`pointer-events-none mt-1 rounded-lg px-2 py-1 text-xs font-extrabold ring-1 ring-[#059669] ${
              waybillPrinted ? "bg-[#059669] text-white" : "bg-white text-[#14213D]"
            }`}
          >
            {printingWaybill || creatingWaybill
              ? "جاري التحميل"
              : waybillPrinted
                ? "مطبوع"
                : printSokanyAwb
                  ? "طباعة بوليصة سوكانى"
                  : "طباعة البوليصة"}
          </button>
        </div>
      </div>
      ) : null}

      {showWaybill && waybillCreatePrompt ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 p-4" dir="rtl">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-[#14213D]/15">
            <p className="text-base font-extrabold text-[#14213D]">مفيش بوليصة على بوسطة</p>
            <p className="mt-2 text-sm font-bold text-[#14213D]/80">هذا الأوردر لا توجد له بوليصة على بوسطة. هل تريد عمل بوليصة؟</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={creatingWaybill || printingWaybill}
                onClick={() => void createWaybillAndPrint()}
                className="flex-1 rounded-xl bg-[#FCA311] px-4 py-2.5 text-sm font-extrabold text-black disabled:opacity-60"
              >
                {creatingWaybill ? "جاري الإنشاء…" : "نعم اعمل بوليصة"}
              </button>
              <button
                type="button"
                disabled={creatingWaybill || printingWaybill}
                onClick={() => setWaybillCreatePrompt(false)}
                className="flex-1 rounded-xl bg-[#14213D] px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-60"
              >
                لا
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {recreatePackagePrompt ? (
        <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/45 p-4" dir="rtl">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-[#14213D]/15">
            <p className="text-base font-extrabold text-[#14213D]">
              تم إنشاء بوليصة ح{recreatePackagePrompt.packageIndex} على بوسطة
            </p>
            <p className="mt-2 text-sm font-bold text-[#14213D]/80">
              هل تريد إعادة الإنشاء؟ (هتتعمل بوليصة جديدة على بوسطة)
            </p>
            <p className="mt-1 truncate text-xs font-bold text-[#14213D]/50" dir="ltr">
              {recreatePackagePrompt.tracking}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={splitBusyIndex != null}
                onClick={() => {
                  const pkg = recreatePackagePrompt;
                  setRecreatePackagePrompt(null);
                  void createPackageWaybill(pkg, { force: true, andPrint: true });
                }}
                className="flex-1 rounded-xl bg-[#FCA311] px-4 py-2.5 text-sm font-extrabold text-black disabled:opacity-60"
              >
                نعم
              </button>
              <button
                type="button"
                disabled={splitBusyIndex != null}
                onClick={() => setRecreatePackagePrompt(null)}
                className="flex-1 rounded-xl bg-[#14213D] px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-60"
              >
                لا
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {splitOpen ? (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/45 p-3" dir="rtl">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-[#14213D]/15">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-base font-extrabold text-[#14213D]">تقسيم البوليصة</p>
                <p className="mt-1 text-xs font-bold text-[#14213D]/70">
                  وزّع الأصناف على حزم. صافي التحصيل: {splitNet.toLocaleString("ar-EG")} ج.م
                  {splitDeposit > 0
                    ? ` · ديبوزت ${splitDeposit.toLocaleString("ar-EG")} ج.م يُخصم من حزمة واحدة`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSplitOpen(false)}
                className={`${compactBtn} bg-[#14213D]/10 text-[#14213D]`}
              >
                إغلاق
              </button>
            </div>

            {splitLoading ? (
              <p className="mt-4 text-sm font-bold text-[#14213D]/70">جاري التحميل…</p>
            ) : (
              <>
                <div className="mt-3 rounded-xl bg-[#F8FAFC] p-2">
                  <p className="text-[11px] font-extrabold text-[#14213D]">أصناف الأوردر · وزّعي الكمية كاملة على الحزم</p>
                  <p className="mt-0.5 text-[10px] font-bold text-[#14213D]/60">
                    لازم كل صنف يبقى موزَّع بالكامل (مثال: كمية 3 → مجموع الحزم 3) قبل الحفظ
                  </p>
                  <ul className="mt-1 space-y-2">
                    {splitLines.map((line) => {
                      const used = qtyOfLineInBuckets(line.index, splitBuckets);
                      const incomplete = used !== line.quantity;
                      return (
                        <li
                          key={line.index}
                          className={`rounded-lg bg-white px-2 py-1.5 ring-1 ${
                            incomplete ? "ring-red-500" : "ring-[#14213D]/8"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-extrabold text-[#14213D]">
                              {line.name} × {line.quantity}
                            </p>
                            <p
                              className={`text-[10px] font-bold ${
                                incomplete ? "text-red-700" : "text-[#14213D]/60"
                              }`}
                            >
                              {line.lineTotal.toLocaleString("ar-EG")} ج.م
                              <span className="mx-1">·</span>
                              موزَّع {used}/{line.quantity}
                              {incomplete ? " — ناقص" : ""}
                            </p>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {splitBuckets.map((bucket, bucketIndex) => {
                              const qty = Math.max(0, Number(bucket[line.index] || 0));
                              return (
                                <div
                                  key={`${line.index}-${bucketIndex}`}
                                  className="flex items-center gap-1 rounded-lg bg-[#FFF8E7] px-1.5 py-1 ring-1 ring-[#FCA311]/40"
                                >
                                  <span className="text-[10px] font-extrabold text-[#14213D]">ح{bucketIndex + 1}</span>
                                  <button
                                    type="button"
                                    className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#14213D]/15`}
                                    onClick={() =>
                                      setLineQtyInBucket(line.index, bucketIndex, qty - 1, line.quantity)
                                    }
                                  >
                                    −
                                  </button>
                                  <span className="min-w-[1.25rem] text-center text-[11px] font-black text-[#14213D]">
                                    {qty}
                                  </span>
                                  <button
                                    type="button"
                                    className={`${compactBtn} bg-[#FCA311] text-black`}
                                    onClick={() =>
                                      setLineQtyInBucket(line.index, bucketIndex, qty + 1, line.quantity)
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSplitModalError("");
                      setSplitBuckets((prev) => [...prev, {}]);
                    }}
                    className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#14213D]/15`}
                  >
                    + حزمة
                  </button>
                  {splitBuckets.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSplitModalError("");
                        setSplitBuckets((prev) => {
                          if (prev.length <= 2) return prev;
                          const last = prev[prev.length - 1];
                          if (bucketHasItems(last)) return prev;
                          const next = prev.slice(0, -1);
                          setDepositPackageIndex((current) =>
                            current >= next.length ? Math.max(0, next.length - 1) : current,
                          );
                          return next;
                        });
                      }}
                      className={`${compactBtn} bg-white text-[#14213D] ring-1 ring-[#14213D]/15`}
                    >
                      − حزمة فارغة
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => fillRemainingOnLastBucket()}
                    className={`${compactBtn} bg-[#FFF8E7] text-[#14213D] ring-1 ring-[#FCA311]/50`}
                  >
                    وزّع الباقي على آخر حزمة
                  </button>
                </div>

                {splitDeposit > 0 ? (
                  <div className="mt-3 rounded-xl bg-[#F0F7F4] px-3 py-2 ring-1 ring-[#556B2F]/25">
                    <p className="text-[11px] font-extrabold text-[#14213D]">
                      خصم الديبوزت ({splitDeposit.toLocaleString("ar-EG")} ج.م) من حزمة واحدة
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {splitBuckets.map((_, bucketIndex) => (
                        <label
                          key={`deposit-bearer-${bucketIndex}`}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-extrabold ring-1 ${
                            depositPackageIndex === bucketIndex
                              ? "bg-[#556B2F] text-white ring-[#556B2F]"
                              : "bg-white text-[#14213D] ring-[#14213D]/15"
                          }`}
                        >
                          <input
                            type="radio"
                            name="deposit-package"
                            className="sr-only"
                            checked={depositPackageIndex === bucketIndex}
                            onChange={() => setDepositPackageIndex(bucketIndex)}
                          />
                          خصم الديبوزت من هذه الحزمة · ح{bucketIndex + 1}
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {splitBuckets.map((bucket, bucketIndex) => {
                    const cods = previewCods(
                      splitBuckets,
                      splitLines,
                      splitNet,
                      splitDeposit,
                      depositPackageIndex,
                    );
                    const names = Object.entries(bucket)
                      .filter(([, qty]) => qty > 0)
                      .map(([idx, qty]) => {
                        const line = splitLines.find((row) => row.index === Number(idx));
                        if (!line) return null;
                        return qty > 1 ? `${line.name} ×${qty}` : line.name;
                      })
                      .filter(Boolean);
                    return (
                      <div key={`bucket-${bucketIndex}`} className="rounded-xl bg-[#FFF8E7] p-2 ring-1 ring-[#FCA311]/40">
                        <p className="text-[11px] font-extrabold text-[#14213D]">
                          حزمة {bucketIndex + 1} · COD {cods[bucketIndex]?.toLocaleString("ar-EG") || 0} ج.م
                          {splitDeposit > 0 && depositPackageIndex === bucketIndex
                            ? " · حاملة الديبوزت"
                            : ""}
                        </p>
                        <p className="mt-1 text-[10px] font-bold text-[#14213D]/70">
                          {names.length ? names.join(" — ") : "فاضية"}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] font-bold text-[#14213D]/70">
                  مجموع COD المتوقع:{" "}
                  {previewCods(splitBuckets, splitLines, splitNet, splitDeposit, depositPackageIndex)
                    .reduce((a, b) => a + b, 0)
                    .toLocaleString("ar-EG")}{" "}
                  ج.م (لازم = {splitNet.toLocaleString("ar-EG")})
                </p>

                {splitModalError ? (
                  <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-extrabold text-red-800 ring-1 ring-red-200">
                    {splitModalError}
                  </p>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={splitSaving || !splitCanSave}
                    onClick={() => void saveSplitPackages()}
                    className="flex-1 rounded-xl bg-[#FCA311] px-4 py-2.5 text-sm font-extrabold text-black disabled:opacity-60"
                  >
                    {splitSaving ? "جاري الحفظ…" : splitCanSave ? "حفظ التقسيم" : "كمّلي توزيع الكميات أولًا"}
                  </button>
                  <button
                    type="button"
                    disabled={splitSaving}
                    onClick={() => {
                      setSplitModalError("");
                      setSplitOpen(false);
                    }}
                    className="rounded-xl bg-[#14213D] px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    إلغاء
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
