import "server-only";

import type { CsChecklistAnswerInput } from "@/lib/cs/checklist";
import {
  encodeBostaCityNote,
  encodeBostaDistrictNote,
  parseBostaCityId,
  parseBostaDistrictId,
} from "@/lib/cs/bosta-place-ids";
import { getPrismaClient } from "@/lib/db";
import { isDisplayablePlaceName, resolveSnapshotLocation } from "@/lib/cs/resolve-location";
import { addressDistrictQueries, areaIsGovernorateName, governorateAddressConflict } from "@/lib/cs/place-conflict";
import {
  bostaPlaceMatchesGovernorate,
  createCsBostaDelivery,
  fetchCsBostaDelivery,
  findBostaDeliveryByOrderReference,
  readBostaDropOffPlace,
  readBostaLiveDetails,
  readBostaPackageDescription,
  readBostaShippingFee,
  readBostaStatus,
  updateBostaDeliveryCod,
  updateCsBostaDelivery,
  type CsBostaParty,
} from "@/lib/shipping/bosta-client";
import { fulfillmentWaybillDraft, orderItemsDescription } from "@/lib/cs/fulfillment-waybill";
import { hydrateWaybillSnapshot } from "@/lib/cs/hydrate-waybill-snapshot";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";
import { computeExpectedBostaCod } from "@/lib/cs/order-window";
import {
  bostaStatusLocksEdits,
  getBostaStatusLabelAr,
  normalizeBostaStatus,
  type BostaTrackEvent,
} from "@/lib/shipping/bosta-zones";

type Snapshot = Record<string, unknown> | null;

/** Append `CS: {name}` to Bosta notes so the desk agent is visible on the shipment. */
export function stampCsActorOnNotes(notes: string | null | undefined, actorName?: string | null): string {
  const name = String(actorName || "").trim();
  const base = String(notes || "")
    .replace(/(?:\s*[·—|-]\s*)?CS:\s*.+$/u, "")
    .trim();
  if (!name) return base;
  const stamped = base ? `${base} · CS: ${name}` : `CS: ${name}`;
  return stamped.slice(0, 280);
}

export type BostaWaybillState = {
  trackingNumber: string | null;
  bostaStatus: string | null;
  bostaStatusLabel: string | null;
  bostaShippingFee: number | null;
  bostaSyncedAt: string | null;
  bostaSyncError: string | null;
  message: string | null;
  cod: number | null;
  lastEvent: string | null;
  governorate: string | null;
  events: BostaTrackEvent[];
};

function textOf(answers: CsChecklistAnswerInput[], key: string) {
  const item = answers.find((answer) => answer.itemKey === key);
  return String(item?.value || "").trim();
}

function noteOf(answers: CsChecklistAnswerInput[], key: string) {
  const item = answers.find((answer) => answer.itemKey === key);
  return String(item?.note || "").trim();
}

/** Prefer agent Bosta-dropdown answers; fall back to Woo/site snapshot. */
function preferSiteLocation(snapValue: unknown, answerValue: string) {
  const answer = String(answerValue || "").trim();
  if (isDisplayablePlaceName(answer)) return answer;
  const site = String(snapValue || "").trim();
  if (isDisplayablePlaceName(site)) return site;
  return answer || site;
}

/** Split Bosta placeLabel «مدينة - منطقة» when present. */
function splitBostaPlaceLabel(placeLabel: string): { governorate: string; area: string } {
  const raw = String(placeLabel || "").trim();
  if (!raw) return { governorate: "", area: "" };
  const parts = raw.split(/\s*[-–—·]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { governorate: parts[0], area: parts.slice(1).join(" - ") };
  }
  return { governorate: raw, area: "" };
}

/** Extra phone from + on primary card; falls back to legacy alt_phone note. */
export function secondPhoneFromAnswers(answers: CsChecklistAnswerInput[]) {
  const extra = answers.find((answer) => answer.itemKey === "extra_phone");
  const fromExtra = String(extra?.value || "").trim();
  if (fromExtra) return fromExtra;
  const legacy = answers.find((answer) => answer.itemKey === "alt_phone");
  if (!legacy) return "";
  if (legacy.yesNo === "no" || legacy.value === "no") return "";
  return String(legacy.note || "").trim();
}

function csBostaBusinessReference(wooOrderNumber: string, wooOrderId: number) {
  const number = String(wooOrderNumber || "").replace(/^#/, "").trim();
  return number && number !== "0" ? `Woocommerce_${number}` : `Woocommerce_${wooOrderId}`;
}

function mergeChecklistAnswers(saved: CsChecklistAnswerInput[], overlay?: CsChecklistAnswerInput[]) {
  if (!overlay?.length) return saved;
  const map = new Map(saved.map((row) => [row.itemKey, row]));
  for (const row of overlay) {
    const key = String(row.itemKey || "").trim();
    if (!key) continue;
    const prev = map.get(key);
    map.set(key, {
      itemKey: key,
      confirmed: Boolean(row.confirmed || prev?.confirmed),
      value: row.value !== undefined ? row.value : prev?.value,
      note: row.note !== undefined ? row.note : prev?.note,
      yesNo: row.yesNo !== undefined ? row.yesNo : prev?.yesNo,
    });
  }
  return [...map.values()];
}

const WAYBILL_PARTY_KEYS = [
  "customer_name",
  "primary_phone",
  "address_complete",
  "governorate_confirm",
  "area_confirm",
] as const;

export function snapshotWithWaybillParty(snapshot: Snapshot, answers: CsChecklistAnswerInput[]) {
  const next: Record<string, unknown> = { ...(snapshot || {}) };
  const name = textOf(answers, "customer_name");
  const phone = textOf(answers, "primary_phone");
  const address = textOf(answers, "address_complete");
  const governorate = preferSiteLocation(next.governorate, textOf(answers, "governorate_confirm"));
  const area = preferSiteLocation(next.area, textOf(answers, "area_confirm"));
  if (name) next.customerName = name;
  if (phone) next.phone = phone;
  if (address) next.address = address;
  if (governorate) next.governorate = governorate;
  if (area) next.area = area;
  const full = [String(next.address || "").trim(), String(next.area || "").trim(), String(next.governorate || "").trim()]
    .filter(Boolean)
    .join(" — ");
  if (full) next.addressFull = full;
  return next;
}

/** Persist Bosta catalog place (possibly corrected by alias/cross-city) onto checklist + snapshot. */
async function persistResolvedBostaPlace(input: {
  confirmationId: number;
  snapshot: Snapshot;
  governorate: string;
  area: string;
  cityId?: string;
  districtId?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const governorate = String(input.governorate || "").trim();
  const area = String(input.area || "").trim();
  if (!governorate && !area) return;

  const snap: Record<string, unknown> = { ...(input.snapshot || {}) };
  if (governorate) snap.governorate = governorate;
  if (area) snap.area = area;
  const full = [String(snap.address || "").trim(), area, governorate].filter(Boolean).join(" — ");
  if (full) snap.addressFull = full;

  await prisma.csOrderConfirmation.update({
    where: { id: input.confirmationId },
    data: { customerSnapshot: snap } as never,
  });

  if (governorate) {
    await prisma.csChecklistAnswer.upsert({
      where: {
        confirmationId_itemKey: {
          confirmationId: input.confirmationId,
          itemKey: "governorate_confirm",
        },
      },
      create: {
        confirmationId: input.confirmationId,
        itemKey: "governorate_confirm",
        confirmed: true,
        value: governorate,
        note: encodeBostaCityNote(input.cityId || "") || null,
      },
      update: {
        confirmed: true,
        value: governorate,
        note: encodeBostaCityNote(input.cityId || "") || null,
      },
    });
  }
  if (area) {
    await prisma.csChecklistAnswer.upsert({
      where: {
        confirmationId_itemKey: {
          confirmationId: input.confirmationId,
          itemKey: "area_confirm",
        },
      },
      create: {
        confirmationId: input.confirmationId,
        itemKey: "area_confirm",
        confirmed: true,
        value: area,
        note: encodeBostaDistrictNote(input.districtId || "") || null,
      },
      update: {
        confirmed: true,
        value: area,
        note: encodeBostaDistrictNote(input.districtId || "") || null,
      },
    });
  }
}

export async function persistWaybillParty(confirmationId: number, overlay?: CsChecklistAnswerInput[]) {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false as const, message: "الطلب غير موجود." };
  }
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    include: { answers: true },
  });
  if (!row) return { ok: false as const, message: "الطلب غير موجود." };
  const answers = mergeChecklistAnswers(
    row.answers.map((answer) => ({
      itemKey: answer.itemKey,
      confirmed: Boolean(answer.confirmed),
      value: answer.value,
      note: answer.note,
    })),
    overlay,
  );
  const snapshot = snapshotWithWaybillParty((row.customerSnapshot as Snapshot) || {}, answers);
  await prisma.csOrderConfirmation.update({
    where: { id: confirmationId },
    data: { customerSnapshot: snapshot } as never,
  });
  for (const key of WAYBILL_PARTY_KEYS) {
    const answer = answers.find((row) => row.itemKey === key);
    if (!answer) continue;
    await prisma.csChecklistAnswer.upsert({
      where: { confirmationId_itemKey: { confirmationId, itemKey: key } },
      create: {
        confirmationId,
        itemKey: key,
        confirmed: Boolean(answer.confirmed),
        value: answer.value ?? null,
        note: answer.note ?? null,
      },
      update: {
        confirmed: Boolean(answer.confirmed),
        value: answer.value ?? null,
        note: answer.note ?? null,
      },
    });
  }
  const typed = row as {
    trackingNumber?: string | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
    orderTotalDelta?: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    shippingCompany?: string | null;
  };
  return {
    ok: true as const,
    snapshot,
    answers,
    wooOrderId: row.wooOrderId,
    wooOrderNumber: row.wooOrderNumber,
    trackingNumber: String(typed.trackingNumber || "").trim() || null,
    bostaStatus: typed.bostaStatus || null,
    bostaShippingFee:
      typed.bostaShippingFee == null || !Number.isFinite(Number(typed.bostaShippingFee))
        ? null
        : Number(typed.bostaShippingFee),
    orderTotalDelta: typed.orderTotalDelta == null ? null : Number(typed.orderTotalDelta),
    depositAmount: typed.depositAmount == null ? null : Number(typed.depositAmount),
    depositPaid: Boolean(typed.depositPaid),
    depositApprovalStatus: typed.depositApprovalStatus || null,
    shippingCompany: typed.shippingCompany || null,
  };
}

function partyFromAnswers(input: {
  answers: CsChecklistAnswerInput[];
  snapshot: Snapshot;
  wooOrderId: number;
  wooOrderNumber: string;
  orderTotalDelta?: number | null;
  depositAmount?: number | null;
  depositPaid?: boolean | null;
  depositApprovalStatus?: string | null;
  discountApprovalStatus?: string | null;
}): { ok: true; party: CsBostaParty } | { ok: false; message: string } {
  const snap = input.snapshot || {};
  const loc = resolveSnapshotLocation({
    governorate: String(snap.governorate || ""),
    area: String(snap.area || ""),
    address: String(snap.address || ""),
    state: String(snap.state || ""),
    city: String(snap.city || ""),
  });
  const name = textOf(input.answers, "customer_name") || String(snap.customerName || "").trim();
  const phone = textOf(input.answers, "primary_phone") || String(snap.phone || "").trim();
  const address = textOf(input.answers, "address_complete") || loc.address || String(snap.address || "").trim();
  const governorate = preferSiteLocation(loc.governorate || snap.governorate, textOf(input.answers, "governorate_confirm"));
  const area = preferSiteLocation(loc.area || snap.area, textOf(input.answers, "area_confirm"));
  const landmarks = textOf(input.answers, "address_landmarks");
  const cityId = parseBostaCityId(noteOf(input.answers, "governorate_confirm")) || undefined;
  const districtId = parseBostaDistrictId(noteOf(input.answers, "area_confirm")) || undefined;
  const reference = csBostaBusinessReference(input.wooOrderNumber, input.wooOrderId);
  if (!name || !phone || !address || !governorate) {
    return { ok: false, message: "بيانات البوليصة ناقصة: الاسم أو التليفون أو العنوان أو المحافظة." };
  }
  const placeConflict = governorateAddressConflict({ governorate, address });
  if (placeConflict.conflict) {
    return { ok: false, message: placeConflict.message };
  }
  if (
    !districtId &&
    (!area || areaIsGovernorateName(area, governorate)) &&
    !addressDistrictQueries(address).length
  ) {
    return {
      ok: false,
      message: "اختاري المنطقة من قائمة بوسطة. اسم المحافظة لوحده مش منطقة.",
    };
  }
  const fulfillment = fulfillmentWaybillDraft(snap);
  const items = orderItemsDescription(snap);
  if (fulfillment) {
    const noteParts = [fulfillment.description, landmarks || null].filter(Boolean);
    return {
      ok: true,
      party: {
        name,
        phone,
        secondPhone: secondPhoneFromAnswers(input.answers) || undefined,
        governorate,
        area,
        address,
        landmarks,
        cityId,
        districtId,
        cod: fulfillment.cod,
        reference,
        notes: noteParts.join(" — "),
        deliveryKind: fulfillment.deliveryKind,
        description: fulfillment.description,
        itemsCount: fulfillment.itemsCount,
      },
    };
  }

  const cod = computeExpectedBostaCod({
    customerSnapshot: snap,
    depositAmount: input.depositAmount,
    depositPaid: input.depositPaid,
    depositApprovalStatus: input.depositApprovalStatus,
    orderTotalDelta: input.orderTotalDelta,
    discountApprovalStatus: input.discountApprovalStatus,
    freshPaymentState: true,
  });
  return {
    ok: true,
    party: {
      name,
      phone,
      secondPhone: secondPhoneFromAnswers(input.answers) || undefined,
      governorate,
      area,
      address,
      landmarks,
      cityId,
      districtId,
      cod,
      reference,
      notes: [`طلب #${input.wooOrderNumber}`, landmarks].filter(Boolean).join(" — "),
      description: items.text || `طلب #${input.wooOrderNumber}`,
      itemsCount: items.count,
    },
  };
}

function present(input: {
  trackingNumber?: string | null;
  bostaStatus?: string | null;
  bostaShippingFee?: number | null;
  bostaSyncedAt?: Date | string | null;
  bostaSyncError?: string | null;
  message?: string | null;
  cod?: number | null;
  lastEvent?: string | null;
  governorate?: string | null;
  events?: BostaTrackEvent[];
}): BostaWaybillState {
  const status = input.bostaStatus ? normalizeBostaStatus(input.bostaStatus) : null;
  const synced =
    input.bostaSyncedAt instanceof Date
      ? input.bostaSyncedAt.toISOString()
      : input.bostaSyncedAt || null;
  return {
    trackingNumber: input.trackingNumber || null,
    bostaStatus: status,
    bostaStatusLabel: status ? getBostaStatusLabelAr(status) : null,
    bostaShippingFee: input.bostaShippingFee ?? null,
    bostaSyncedAt: synced,
    bostaSyncError: input.bostaSyncError || null,
    message: input.message || null,
    cod: input.cod ?? null,
    lastEvent: input.lastEvent || null,
    governorate: input.governorate || null,
    events: input.events || [],
  };
}

async function rememberShipment(input: {
  wooOrderId: number;
  wooOrderNumber: string;
  trackingNumber: string | null;
  deliveryId?: string | null;
  status: string | null;
  party: CsBostaParty;
  raw?: unknown;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    await prisma.shipment.upsert({
      where: { wooOrderId: input.wooOrderId },
      create: {
        wooOrderId: input.wooOrderId,
        wooOrderNumber: input.wooOrderNumber,
        provider: "bosta",
        externalId: input.deliveryId || null,
        trackingNumber: input.trackingNumber,
        status: input.status || "created",
        codAmount: input.party.cod,
        governorate: input.party.governorate,
        area: input.party.area || input.party.governorate,
        addressLine: input.party.address,
        receiverName: input.party.name,
        receiverPhone: input.party.phone,
        rawPayload: (input.raw as object) || undefined,
      },
      update: {
        provider: "bosta",
        externalId: input.deliveryId || undefined,
        trackingNumber: input.trackingNumber || undefined,
        status: input.status || undefined,
        governorate: input.party.governorate,
        area: input.party.area || input.party.governorate,
        addressLine: input.party.address,
        receiverName: input.party.name,
        receiverPhone: input.party.phone,
        rawPayload: (input.raw as object) || undefined,
      },
    });
  } catch (error) {
    console.warn("[cs] bosta shipment mirror:", error);
  }
}

async function writeConfirmation(input: {
  confirmationId: number;
  snapshot: Snapshot;
  trackingNumber: string | null;
  bostaStatus: string | null;
  bostaShippingFee: number | null;
  bostaSyncError: string | null;
  governorate?: string | null;
  area?: string | null;
  shippingCompany?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const existing = (input.snapshot || {}) as Record<string, unknown>;
  const siteGovGood = isDisplayablePlaceName(String(existing.governorate || ""));
  const siteAreaGood = isDisplayablePlaceName(String(existing.area || ""));
  const fromLabel = splitBostaPlaceLabel(String(input.governorate || ""));
  const incomingGov = fromLabel.governorate;
  const incomingArea = String(input.area || "").trim() || fromLabel.area;

  const snap: Record<string, unknown> = {
    ...existing,
    trackingNumber: input.trackingNumber,
  };
  let wroteGov = false;
  let wroteArea = false;
  // Never overwrite a good site governorate with Bosta placeLabel.
  if (!siteGovGood && isDisplayablePlaceName(incomingGov)) {
    snap.governorate = incomingGov;
    wroteGov = true;
  }
  // Fill area from Bosta only when the site snapshot has no usable area.
  if (!siteAreaGood && isDisplayablePlaceName(incomingArea)) {
    snap.area = incomingArea;
    wroteArea = true;
  }

  await prisma.csOrderConfirmation.update({
    where: { id: input.confirmationId },
    data: {
      trackingNumber: input.trackingNumber,
      bostaStatus: input.bostaStatus,
      bostaShippingFee: input.bostaShippingFee,
      bostaSyncedAt: new Date(),
      bostaSyncError: input.bostaSyncError ? input.bostaSyncError.slice(0, 255) : null,
      customerSnapshot: snap,
      ...(input.shippingCompany ? { shippingCompany: input.shippingCompany } : {}),
    } as never,
  });
  if (wroteGov) {
    const governorate = String(snap.governorate || "").trim();
    await prisma.csChecklistAnswer.upsert({
      where: {
        confirmationId_itemKey: {
          confirmationId: input.confirmationId,
          itemKey: "governorate_confirm",
        },
      },
      create: {
        confirmationId: input.confirmationId,
        itemKey: "governorate_confirm",
        confirmed: true,
        value: governorate,
      },
      update: {
        confirmed: true,
        value: governorate,
      },
    });
  }
  if (wroteArea) {
    const area = String(snap.area || "").trim();
    await prisma.csChecklistAnswer.upsert({
      where: {
        confirmationId_itemKey: {
          confirmationId: input.confirmationId,
          itemKey: "area_confirm",
        },
      },
      create: {
        confirmationId: input.confirmationId,
        itemKey: "area_confirm",
        confirmed: true,
        value: area,
      },
      update: {
        confirmed: true,
        value: area,
      },
    });
  }
}

async function persistLinkedDelivery(input: {
  confirmationId: number;
  wooOrderId: number;
  wooOrderNumber: string;
  snapshot: Snapshot;
  answers: CsChecklistAnswerInput[];
  found: {
    trackingNumber: string;
    deliveryId: string | null;
    status: string | null;
    shippingFee: number | null;
    cod: number | null;
    lastEvent: string | null;
    placeLabel?: string | null;
    events?: BostaTrackEvent[];
  };
}): Promise<BostaWaybillState> {
  const status = normalizeBostaStatus(input.found.status || "created");
  const placeLabel = String(input.found.placeLabel || "").trim() || null;
  await writeConfirmation({
    confirmationId: input.confirmationId,
    snapshot: input.snapshot,
    trackingNumber: input.found.trackingNumber,
    bostaStatus: status,
    bostaShippingFee: input.found.shippingFee,
    bostaSyncError: null,
    governorate: placeLabel,
    shippingCompany: "bosta",
  });
  const built = partyFromAnswers({
    answers: input.answers,
    snapshot: input.snapshot,
    wooOrderId: input.wooOrderId,
    wooOrderNumber: input.wooOrderNumber,
  });
  if (built.ok) {
    await rememberShipment({
      wooOrderId: input.wooOrderId,
      wooOrderNumber: input.wooOrderNumber,
      trackingNumber: input.found.trackingNumber,
      deliveryId: input.found.deliveryId,
      status,
      party: built.party,
    });
  }
  const governorate =
    preferSiteLocation(input.snapshot?.governorate, splitBostaPlaceLabel(placeLabel || "").governorate) || null;
  return present({
    trackingNumber: input.found.trackingNumber,
    bostaStatus: status,
    bostaShippingFee: input.found.shippingFee,
    message: "تم ربط بوليصة بوسطة الموجودة.",
    bostaSyncedAt: new Date(),
    cod: input.found.cod,
    lastEvent: input.found.lastEvent,
    governorate,
    events: input.found.events,
  });
}

export async function attachBostaWaybillByOrderReference(input: {
  confirmationId: number;
  wooOrderId: number;
  wooOrderNumber: string;
  snapshot: Snapshot;
  knownTracking?: string | null;
  onlyIfFound?: boolean;
}): Promise<boolean> {
  const knownTracking = String(input.knownTracking || "").trim();
  if (knownTracking) {
    const live = await fetchCsBostaDelivery(knownTracking);
    const details = live.ok ? readBostaLiveDetails(live.data) : null;
    await persistLinkedDelivery({
      ...input,
      answers: [],
      found: {
        trackingNumber: details?.trackingNumber || knownTracking,
        deliveryId: details?.deliveryId || null,
        status: details?.status || null,
        shippingFee: details?.shippingFee ?? null,
        cod: details?.cod ?? null,
        lastEvent: details?.lastEvent || null,
        placeLabel: details?.placeLabel || null,
        events: details?.events,
      },
    });
    return true;
  }
  const lookup = await findBostaDeliveryByOrderReference({
    wooOrderId: input.wooOrderId,
    wooOrderNumber: input.wooOrderNumber,
  });
  if (!lookup.details?.trackingNumber) {
    if (input.onlyIfFound) return false;
    await writeConfirmation({
      confirmationId: input.confirmationId,
      snapshot: input.snapshot,
      trackingNumber: null,
      bostaStatus: null,
      bostaShippingFee: null,
      bostaSyncError: "مفيش بوليصة على بوسطة برقم مرجعي مطابق لرقم الأوردر.",
    });
    return false;
  }
  await persistLinkedDelivery({
    ...input,
    answers: [],
    found: {
      trackingNumber: lookup.details.trackingNumber,
      deliveryId: lookup.details.deliveryId,
      status: lookup.details.status,
      shippingFee: lookup.details.shippingFee,
      cod: lookup.details.cod,
      lastEvent: lookup.details.lastEvent,
      placeLabel: lookup.details.placeLabel,
      events: lookup.details.events,
    },
  });
  return true;
}

async function linkExistingBostaDelivery(input: {
  confirmationId: number;
  wooOrderId: number;
  wooOrderNumber: string;
  snapshot: Snapshot;
  answers: CsChecklistAnswerInput[];
}): Promise<BostaWaybillState | null> {
  const byOrder = await findBostaDeliveryByOrderReference({
    wooOrderId: input.wooOrderId,
    wooOrderNumber: input.wooOrderNumber,
  });
  if (byOrder.details?.trackingNumber) {
    return persistLinkedDelivery({
      ...input,
      found: {
        trackingNumber: byOrder.details.trackingNumber,
        deliveryId: byOrder.details.deliveryId,
        status: byOrder.details.status,
        shippingFee: byOrder.details.shippingFee,
        cod: byOrder.details.cod,
        lastEvent: byOrder.details.lastEvent,
        placeLabel: byOrder.details.placeLabel,
        events: byOrder.details.events,
      },
    });
  }
  const message = byOrder.error || "مفيش بوليصة على بوسطة برقم مرجعي مطابق لرقم الأوردر.";
  await writeConfirmation({
    confirmationId: input.confirmationId,
    snapshot: input.snapshot,
    trackingNumber: null,
    bostaStatus: null,
    bostaShippingFee: null,
    bostaSyncError: message,
  });
  return present({
    trackingNumber: null,
    bostaSyncError: message,
    message,
    bostaSyncedAt: new Date(),
  });
}

export async function syncCsBostaWaybill(input: {
  confirmationId: number;
  wooOrderId: number;
  wooOrderNumber: string;
  shippingCompany: string | null;
  trackingNumber: string | null;
  bostaStatus: string | null;
  bostaShippingFee: number | null;
  answers: CsChecklistAnswerInput[];
  snapshot: Snapshot;
  orderTotalDelta?: number | null;
  depositAmount?: number | null;
  depositPaid?: boolean | null;
  depositApprovalStatus?: string | null;
  /** When true, create/update AWB without forcing shippingCompany=bosta (desk-owned fulfillment). */
  preserveShippingCompany?: boolean;
  /** CS agent display name stamped into Bosta `notes` (dashboard "created by" stays API-key owner). */
  actorName?: string | null;
}): Promise<BostaWaybillState> {
  if (input.shippingCompany !== "bosta" && !input.preserveShippingCompany) {
    return present({ trackingNumber: input.trackingNumber, bostaStatus: input.bostaStatus, bostaShippingFee: input.bostaShippingFee });
  }

  let trackingNumber = input.trackingNumber;
  let bostaStatus = input.bostaStatus;
  let bostaShippingFee = input.bostaShippingFee;
  if (!trackingNumber) {
    const linked = await linkExistingBostaDelivery(input);
    if (linked?.trackingNumber) {
      trackingNumber = linked.trackingNumber;
      bostaStatus = linked.bostaStatus;
      bostaShippingFee = linked.bostaShippingFee;
    }
  }

  const prisma = getPrismaClient();
  let orderTotalDelta = input.orderTotalDelta ?? null;
  let depositAmount = input.depositAmount ?? null;
  let depositPaid = input.depositPaid ?? null;
  let depositApprovalStatus = input.depositApprovalStatus ?? null;
  let discountApprovalStatus: string | null = null;
  if (
    prisma &&
    (orderTotalDelta == null || depositAmount == null || depositApprovalStatus == null || !discountApprovalStatus)
  ) {
    const row = await prisma.csOrderConfirmation.findUnique({
      where: { id: input.confirmationId },
      select: {
        orderTotalDelta: true,
        depositAmount: true,
        depositPaid: true,
        depositApprovalStatus: true,
        discountApprovalStatus: true,
      } as never,
    });
    const typed = row as {
      orderTotalDelta?: unknown;
      depositAmount?: unknown;
      depositPaid?: boolean | null;
      depositApprovalStatus?: string | null;
      discountApprovalStatus?: string | null;
    } | null;
    if (typed) {
      discountApprovalStatus = typed.discountApprovalStatus || null;
      if (orderTotalDelta == null && typed.orderTotalDelta != null) {
        const n = Number(typed.orderTotalDelta);
        orderTotalDelta = Number.isFinite(n) ? n : null;
      }
      if (depositAmount == null && typed.depositAmount != null) {
        const n = Number(typed.depositAmount);
        depositAmount = Number.isFinite(n) ? n : null;
      }
      if (depositPaid == null) depositPaid = Boolean(typed.depositPaid);
      if (depositApprovalStatus == null) depositApprovalStatus = typed.depositApprovalStatus || null;
    }
  }
  // Only approved discounts change COD on the waybill.
  if (String(discountApprovalStatus || "").toLowerCase() !== "approved") {
    orderTotalDelta = null;
  } else if (orderTotalDelta != null && !(Number(orderTotalDelta) < 0)) {
    orderTotalDelta = null;
  }

  const snapshot = await hydrateWaybillSnapshot(
    (input.snapshot || {}) as Record<string, unknown>,
    input.wooOrderId,
  );
  const built = partyFromAnswers({
    ...input,
    snapshot,
    orderTotalDelta,
    depositAmount,
    depositPaid,
    depositApprovalStatus,
    discountApprovalStatus,
  });
  if (!built.ok) {
    await writeConfirmation({
      confirmationId: input.confirmationId,
      snapshot,
      trackingNumber,
      bostaStatus,
      bostaShippingFee,
      bostaSyncError: built.message,
    });
    return present({
      trackingNumber,
      bostaStatus,
      bostaShippingFee,
      bostaSyncError: built.message,
      message: built.message,
      bostaSyncedAt: new Date(),
    });
  }

  const party = {
    ...built.party,
    notes: stampCsActorOnNotes(built.party.notes, input.actorName),
  };

  if (trackingNumber && bostaStatusLocksEdits(bostaStatus)) {
    const message = "تم حفظ التعديل هنا. بوسطة قفلت تعديل البوليصة بعد استلام المندوب.";
    await writeConfirmation({
      confirmationId: input.confirmationId,
      snapshot,
      trackingNumber,
      bostaStatus,
      bostaShippingFee,
      bostaSyncError: message,
    });
    return present({
      trackingNumber,
      bostaStatus,
      bostaShippingFee,
      bostaSyncError: message,
      message,
      bostaSyncedAt: new Date(),
    });
  }

  if (trackingNumber) {
    const updated = await updateCsBostaDelivery(trackingNumber, party);
    const message = updated.ok
      ? "تم تحديث بوليصة بوسطة."
      : updated.message;
    await writeConfirmation({
      confirmationId: input.confirmationId,
      snapshot,
      trackingNumber,
      bostaStatus,
      bostaShippingFee,
      bostaSyncError: updated.ok ? null : message,
    });
    if (updated.ok) {
      const livePlace = readBostaDropOffPlace(updated.raw);
      if (livePlace.cityName || livePlace.districtName) {
        await persistResolvedBostaPlace({
          confirmationId: input.confirmationId,
          snapshot,
          governorate: livePlace.cityName || party.governorate,
          area: livePlace.districtName || party.area,
          cityId: livePlace.cityId || party.cityId,
          districtId: livePlace.districtId || party.districtId,
        });
      }
      await rememberShipment({
        wooOrderId: input.wooOrderId,
        wooOrderNumber: input.wooOrderNumber,
        trackingNumber,
        status: bostaStatus,
        party,
        raw: updated.raw,
      });
    }
    return present({
      trackingNumber,
      bostaStatus,
      bostaShippingFee,
      bostaSyncError: updated.ok ? null : message,
      message,
      bostaSyncedAt: new Date(),
    });
  }

  // New AWB: prefer catalog ids from Bosta dropdown; name-only still tries alias (e.g. العبور).
  if (!String(party.cityId || "").trim() || !String(party.districtId || "").trim()) {
    // Continue — createCsBostaDelivery resolves via alias/cross-city when possible.
  }

  const created = await createCsBostaDelivery(party);
  if (!created.ok || !created.trackingNumber) {
    const base = created.ok ? "بوسطة لم ترجع رقم تتبع." : created.message;
    const message =
      !String(party.cityId || "").trim() || !String(party.districtId || "").trim()
        ? `${base} — اختاري المحافظة والمنطقة من قائمة بوسطة ثم «إنشاء بوليصة».`
        : base;
    await writeConfirmation({
      confirmationId: input.confirmationId,
      snapshot,
      trackingNumber: null,
      bostaStatus: input.bostaStatus,
      bostaShippingFee: input.bostaShippingFee,
      bostaSyncError: message,
    });
    return present({
      trackingNumber: null,
      bostaStatus: input.bostaStatus,
      bostaShippingFee: input.bostaShippingFee,
      bostaSyncError: message,
      message,
      bostaSyncedAt: new Date(),
    });
  }

  if (created.resolvedCityName || created.resolvedDistrictName) {
    await persistResolvedBostaPlace({
      confirmationId: input.confirmationId,
      snapshot,
      governorate: created.resolvedCityName || party.governorate,
      area: created.resolvedDistrictName || party.area,
      cityId: created.resolvedCityId,
      districtId: created.resolvedDistrictId,
    });
  }

  let raw = created.raw;
  let details = readBostaLiveDetails(raw);
  if (created.trackingNumber && details.shippingFee == null) {
    const live = await fetchCsBostaDelivery(created.trackingNumber);
    if (live.ok) {
      raw = live.data;
      details = readBostaLiveDetails(live.data);
    }
  }
  const fee = details.shippingFee ?? readBostaShippingFee(raw) ?? input.bostaShippingFee;
  const status = normalizeBostaStatus(details.status || readBostaStatus(raw) || "created");
  await writeConfirmation({
    confirmationId: input.confirmationId,
    snapshot,
    trackingNumber: created.trackingNumber,
    bostaStatus: status,
    bostaShippingFee: fee,
    bostaSyncError: null,
    ...(input.preserveShippingCompany ? {} : { shippingCompany: "bosta" }),
  });
  await rememberShipment({
    wooOrderId: input.wooOrderId,
    wooOrderNumber: input.wooOrderNumber,
    trackingNumber: created.trackingNumber,
    deliveryId: created.deliveryId,
    status,
    party,
    raw,
  });
  return present({
    trackingNumber: created.trackingNumber,
    bostaStatus: status,
    bostaShippingFee: fee,
    message: "تم إنشاء بوليصة بوسطة ونزل رقم التراك.",
    bostaSyncedAt: new Date(),
    cod: details.cod,
    lastEvent: details.lastEvent,
    events: details.events,
  });
}

export function snapshotWithLiveMerchandiseTotal(
  snapshot: Snapshot,
  liveTotal?: string | number | null,
): Snapshot {
  const next: Record<string, unknown> = { ...(snapshot || {}) };
  const live = Number(String(liveTotal ?? next.total ?? "").replace(/,/g, "").replace(/[^\d.-]/g, ""));
  const frozen = Number(String(next.wooTotal ?? "").replace(/,/g, "").replace(/[^\d.-]/g, ""));
  if (Number.isFinite(live) && live >= 0 && (!Number.isFinite(frozen) || frozen !== live)) {
    next.total = String(live);
    next.wooTotal = String(live);
  }
  return next;
}

export function moneySnapshotWithWaybillTotal(
  snapshot: Snapshot,
  orderTotalDelta: number | null,
  opts?: { keepExistingIfNoDelta?: boolean },
): Snapshot {
  const next: Record<string, unknown> = { ...(snapshot || {}) };
  const rawBase = Number(String(next.wooTotal || next.total || "").replace(/,/g, ""));
  if (Number.isFinite(rawBase) && !next.wooTotal) next.wooTotal = String(rawBase);
  const base = Number(String(next.wooTotal || next.total || "").replace(/,/g, ""));
  const delta = Number(orderTotalDelta);
  const hasDelta = orderTotalDelta != null && Number.isFinite(delta);
  const existingWaybill =
    next.waybillTotal != null && String(next.waybillTotal).trim() !== ""
      ? String(next.waybillTotal).trim()
      : null;
  if (!Number.isFinite(base)) return next;
  if (hasDelta) {
    // Apply approved (or explicit) delta onto Woo goods value.
    next.waybillTotal = String(Math.max(0, base + delta));
  } else if (opts?.keepExistingIfNoDelta && existingWaybill != null) {
    // Print path: keep intentional waybillTotal (incl. "0") when delta columns are briefly missing.
  } else {
    // Sync/reject path: reset to Woo goods value.
    next.waybillTotal = String(Math.max(0, base));
  }
  return next;
}

/**
 * After discount/deposit approval: refresh local waybillTotal and push COD to Bosta
 * when a delivery already exists (does not create a new waybill).
 */
/**
 * Align Bosta COD only (no address/city path). Safe to call before every print
 * and after deposit/discount approval even when full waybill update failed.
 */
export async function ensureBostaCodAligned(confirmationId: number): Promise<{
  ok: boolean;
  aligned: boolean;
  expectedCod: number | null;
  liveCod: number | null;
  message: string | null;
  locked?: boolean;
}> {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false, aligned: false, expectedCod: null, liveCod: null, message: "الطلب غير موجود." };
  }

  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
  });
  if (!row) {
    return { ok: false, aligned: false, expectedCod: null, liveCod: null, message: "الطلب غير موجود." };
  }

  const typed = row as {
    shippingCompany?: string | null;
    trackingNumber?: string | null;
    bostaStatus?: string | null;
    orderTotalDelta?: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    discountApprovalStatus?: string | null;
    customerSnapshot?: unknown;
  };

  const tracking = String(typed.trackingNumber || "").trim();
  if (!tracking || /^SK-/i.test(tracking)) {
    return { ok: true, aligned: false, expectedCod: null, liveCod: null, message: null };
  }
  if (String(typed.shippingCompany || "").trim() !== "bosta") {
    return { ok: true, aligned: false, expectedCod: null, liveCod: null, message: null };
  }
  try {
    const {
      listWaybillPackages,
      ensureSplitBostaCodAligned,
      reallocateWaybillPackageCodsFromLiveMoney,
    } = await import("@/lib/cs/waybill-packages");
    const packages = await listWaybillPackages(confirmationId);
    if (packages.length >= 2) {
      try {
        await reallocateWaybillPackageCodsFromLiveMoney(confirmationId);
      } catch (error) {
        console.error("[bosta-waybill] package COD reallocate failed", error);
      }
      const split = await ensureSplitBostaCodAligned(confirmationId);
      const described = await ensureBostaDescriptionAligned(confirmationId);
      if (!described.ok) {
        return {
          ok: false,
          aligned: false,
          expectedCod: null,
          liveCod: null,
          message: described.message || "وصف الشحنة فاضي على بوسطة.",
        };
      }
      return {
        ok: true,
        aligned: split.ok,
        expectedCod: null,
        liveCod: null,
        message: split.failed[0]?.message || null,
      };
    }
  } catch {
    /* fall through to parent COD align */
  }

  if (bostaStatusLocksEdits(typed.bostaStatus)) {
    const expectedLocked = computeExpectedBostaCod({
      customerSnapshot: typed.customerSnapshot,
      depositAmount: typed.depositAmount,
      depositPaid: typed.depositPaid,
      depositApprovalStatus: typed.depositApprovalStatus,
      orderTotalDelta: typed.orderTotalDelta,
      discountApprovalStatus: typed.discountApprovalStatus,
      freshPaymentState: true,
    });
    const liveLocked = await fetchCsBostaDelivery(tracking);
    const liveCodLocked = liveLocked.ok ? readBostaLiveDetails(liveLocked.data).cod : null;
    if (liveCodLocked != null && Math.abs(liveCodLocked - expectedLocked) < 1) {
      return {
        ok: true,
        aligned: true,
        expectedCod: expectedLocked,
        liveCod: liveCodLocked,
        message: null,
      };
    }
    return {
      ok: false,
      aligned: false,
      expectedCod: expectedLocked,
      liveCod: liveCodLocked,
      locked: true,
      message: "قيمة التحصيل مش هتتظبط — البوليصة اتقفلت بعد استلام المندوب.",
    };
  }

  const discountApproved = String(typed.discountApprovalStatus || "").toLowerCase() === "approved";
  const rawDelta = typed.orderTotalDelta == null ? NaN : Number(typed.orderTotalDelta);
  const orderTotalDelta = discountApproved && Number.isFinite(rawDelta) && rawDelta < 0 ? rawDelta : null;
  const snap = moneySnapshotWithWaybillTotal(
    snapshotWithLiveMerchandiseTotal((typed.customerSnapshot as Snapshot) || null),
    orderTotalDelta,
  );

  const expectedCod = computeExpectedBostaCod({
    customerSnapshot: snap,
    depositAmount: typed.depositAmount,
    depositPaid: typed.depositPaid,
    depositApprovalStatus: typed.depositApprovalStatus,
    orderTotalDelta,
    discountApprovalStatus: typed.discountApprovalStatus,
    freshPaymentState: true,
  });

  const items = orderItemsDescription(snap);
  const live = await fetchCsBostaDelivery(tracking);
  if (!live.ok) {
    return {
      ok: false,
      aligned: false,
      expectedCod,
      liveCod: null,
      message: live.message || "تعذر قراءة بوليصة بوسطة.",
    };
  }

  const liveCod = readBostaLiveDetails(live.data).cod;
  const liveDescription = readBostaPackageDescription(live.data);
  const wantedDescription = items.text || liveDescription;
  if (liveCod != null && Math.abs(liveCod - expectedCod) < 1) {
    if (liveDescription) {
      return { ok: true, aligned: true, expectedCod, liveCod, message: null };
    }
    const restored = await ensureBostaDescriptionAligned(confirmationId);
    if (!restored.ok) {
      return {
        ok: false,
        aligned: false,
        expectedCod,
        liveCod,
        message: restored.message || "وصف الشحنة فاضي على بوسطة. الطباعة اتوقفت.",
      };
    }
    return { ok: true, aligned: true, expectedCod, liveCod, message: null };
  }

  const pushed = await updateBostaDeliveryCod(tracking, expectedCod, items.count, wantedDescription);
  if (!pushed.ok) {
    const locked = /picked|not allowed|already|terminated|received|قفل/i.test(pushed.message);
    return {
      ok: false,
      aligned: false,
      expectedCod,
      liveCod,
      locked,
      message: locked
        ? "قيمة التحصيل مش هتتظبط — البوليصة اتقفلت بعد استلام المندوب."
        : pushed.message || "تعذر تحديث قيمة التحصيل عند بوسطة.",
    };
  }

  const after = await fetchCsBostaDelivery(tracking);
  const afterCod = after.ok ? readBostaLiveDetails(after.data).cod : null;
  if (afterCod == null || Math.abs(afterCod - expectedCod) >= 1) {
    return {
      ok: false,
      aligned: false,
      expectedCod,
      liveCod: afterCod,
      message: `قيمة التحصيل على بوسطة (${afterCod == null ? "—" : afterCod}) مش مطابقة للمطلوب بعد الخصم/الديبوزت (${expectedCod}). الطباعة اتوقفت لحد ما الرقم يتظبط.`,
    };
  }

  await prisma.csOrderConfirmation.update({
    where: { id: confirmationId },
    data: {
      bostaSyncError: null,
      bostaSyncedAt: new Date(),
      waybillPrinted: false,
      customerSnapshot: snap,
    } as never,
  });

  const described = await ensureBostaDescriptionAligned(confirmationId);
  if (!described.ok) {
    return {
      ok: false,
      aligned: false,
      expectedCod,
      liveCod: afterCod,
      message: described.message || "وصف الشحنة فاضي على بوسطة. الطباعة اتوقفت.",
    };
  }

  return { ok: true, aligned: true, expectedCod, liveCod: afterCod, message: null };
}

export async function ensureBostaDescriptionAligned(confirmationId: number): Promise<{
  ok: boolean;
  message: string | null;
}> {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false, message: "الطلب غير موجود." };
  }
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      shippingCompany: true,
      trackingNumber: true,
      customerSnapshot: true,
    } as never,
  });
  if (!row) return { ok: false, message: "الطلب غير موجود." };
  const typed = row as {
    shippingCompany?: string | null;
    trackingNumber?: string | null;
    customerSnapshot?: unknown;
  };
  if (String(typed.shippingCompany || "").trim() !== "bosta") {
    return { ok: true, message: null };
  }

  let rawSnap: unknown = typed.customerSnapshot;
  if (typeof rawSnap === "string") {
    try {
      rawSnap = JSON.parse(rawSnap);
    } catch {
      rawSnap = {};
    }
  }
  const snap = snapshotWithLiveMerchandiseTotal(
    rawSnap && typeof rawSnap === "object" ? (rawSnap as Snapshot) : null,
  ) || {};
  const fallback = orderItemsDescription(snap).text;
  const { listWaybillPackages } = await import("@/lib/cs/waybill-packages");
  const packages = await listWaybillPackages(confirmationId);
  const targets =
    packages.length >= 2
      ? packages
          .filter((pkg) => pkg.provider === "bosta" && pkg.tracking && !pkg.tracking.startsWith("WB-"))
          .map((pkg) => ({
            tracking: pkg.tracking.trim(),
            itemsCount: pkg.itemsCount,
            description: pkg.description || fallback,
            cod: pkg.cod,
          }))
      : [
          {
            tracking: String(typed.trackingNumber || "").trim(),
            itemsCount: orderItemsDescription(snap).count,
            description: fallback,
            cod: null as number | null,
          },
        ];

  for (const target of targets) {
    if (!target.tracking || /^SK-/i.test(target.tracking)) continue;
    const live = await fetchCsBostaDelivery(target.tracking);
    if (!live.ok) {
      return { ok: false, message: live.message || "تعذر قراءة بوليصة بوسطة." };
    }
    if (readBostaPackageDescription(live.data)) continue;
    const wanted = String(target.description || fallback || "").replace(/\s+/g, " ").trim();
    if (!wanted) {
      return { ok: false, message: "وصف الشحنة فاضي ومفيش أصناف تتكتب على البوليصة." };
    }
    const liveCod = readBostaLiveDetails(live.data).cod;
    const cod = target.cod != null ? target.cod : liveCod;
    if (cod == null) {
      return { ok: false, message: "تعذر قراءة تحصيل بوسطة قبل كتابة وصف الشحنة." };
    }
    const pushed = await updateBostaDeliveryCod(target.tracking, cod, target.itemsCount, wanted);
    if (!pushed.ok) {
      return { ok: false, message: pushed.message || "تعذر كتابة وصف الشحنة على بوسطة." };
    }
    const after = await fetchCsBostaDelivery(target.tracking);
    if (!after.ok || !readBostaPackageDescription(after.data)) {
      return { ok: false, message: "وصف الشحنة لسه فاضي على بوسطة. الطباعة اتوقفت." };
    }
  }
  return { ok: true, message: null };
}

export async function syncConfirmationMoneyToBosta(confirmationId: number): Promise<{
  ok: true;
  synced: boolean;
  message: string | null;
  bosta: BostaWaybillState | null;
}> {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: true, synced: false, message: null, bosta: null };
  }

  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    include: { answers: true },
  });
  if (!row) return { ok: true, synced: false, message: null, bosta: null };

  const typed = row as {
    shippingCompany?: string | null;
    trackingNumber?: string | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
    orderTotalDelta?: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    discountApprovalStatus?: string | null;
  };

  const discountApproved = String(typed.discountApprovalStatus || "").toLowerCase() === "approved";
  let orderTotalDelta: number | null = null;
  if (discountApproved && typed.orderTotalDelta != null) {
    const n = Number(typed.orderTotalDelta);
    if (Number.isFinite(n) && n < 0) orderTotalDelta = n;
  }

  const snap = moneySnapshotWithWaybillTotal(
    snapshotWithLiveMerchandiseTotal((row.customerSnapshot as Snapshot) || null),
    orderTotalDelta,
  );
  await prisma.csOrderConfirmation.update({
    where: { id: confirmationId },
    data: { customerSnapshot: snap } as never,
  });

  if (typed.shippingCompany !== "bosta") {
    return { ok: true, synced: false, message: null, bosta: null };
  }

  const answers: CsChecklistAnswerInput[] = row.answers.map((answer) => ({
    itemKey: answer.itemKey,
    confirmed: Boolean(answer.confirmed),
    value: answer.value,
    note: answer.note,
  }));

  let trackingNumber = String(typed.trackingNumber || "").trim() || null;
  let bostaStatus = typed.bostaStatus || null;
  let bostaShippingFee =
    typed.bostaShippingFee == null || !Number.isFinite(Number(typed.bostaShippingFee))
      ? null
      : Number(typed.bostaShippingFee);

  if (!trackingNumber) {
    const linked = await linkExistingBostaDelivery({
      confirmationId,
      wooOrderId: row.wooOrderId,
      wooOrderNumber: row.wooOrderNumber,
      snapshot: snap,
      answers,
    });
    if (linked?.trackingNumber) {
      trackingNumber = linked.trackingNumber;
      bostaStatus = linked.bostaStatus;
      bostaShippingFee = linked.bostaShippingFee;
    }
  }

  if (!trackingNumber) {
    return { ok: true, synced: false, message: null, bosta: null };
  }

  const depositAmount =
    typed.depositAmount == null || !Number.isFinite(Number(typed.depositAmount))
      ? null
      : Number(typed.depositAmount);

  const state = await syncCsBostaWaybill({
    confirmationId,
    wooOrderId: row.wooOrderId,
    wooOrderNumber: row.wooOrderNumber,
    shippingCompany: "bosta",
    trackingNumber,
    bostaStatus,
    bostaShippingFee,
    answers,
    snapshot: snap,
    orderTotalDelta,
    depositAmount,
    depositPaid: Boolean(typed.depositPaid),
    depositApprovalStatus: typed.depositApprovalStatus || null,
  });

  // COD-only path must run even when address/city update failed.
  const codAlign = await ensureBostaCodAligned(confirmationId);
  const synced = codAlign.ok && codAlign.aligned ? true : !state.bostaSyncError && !codAlign.message;
  if (codAlign.ok && codAlign.aligned) {
    await prisma.csOrderConfirmation.update({
      where: { id: confirmationId },
      data: { waybillPrinted: false, bostaSyncError: null } as never,
    });
  } else if (codAlign.message) {
    await prisma.csOrderConfirmation.update({
      where: { id: confirmationId },
      data: { bostaSyncError: codAlign.message } as never,
    });
  } else if (!state.bostaSyncError) {
    await prisma.csOrderConfirmation.update({
      where: { id: confirmationId },
      data: { waybillPrinted: false } as never,
    });
  }

  return {
    ok: true,
    synced: Boolean(synced),
    message: codAlign.message || state.message || state.bostaSyncError,
    bosta: state,
  };
}

/**
 * Link an existing Bosta delivery by order reference, or create one and attach tracking.
 * Used when the agent wants to print an AWB but none exists yet.
 */
export async function ensureCsBostaWaybill(
  confirmationId: number,
  opts?: {
    preserveShippingCompany?: boolean;
    answers?: CsChecklistAnswerInput[];
    actorName?: string | null;
  },
): Promise<{ ok: true; created: boolean; state: BostaWaybillState } | { ok: false; message: string }> {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false, message: "الطلب غير موجود." };
  }
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    include: { answers: true },
  });
  if (!row) return { ok: false, message: "الطلب غير موجود." };

  const typed = row as {
    trackingNumber?: string | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
    orderTotalDelta?: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    shippingCompany?: string | null;
  };
  const persisted = opts?.answers?.length ? await persistWaybillParty(confirmationId, opts.answers) : null;
  const answers =
    persisted && persisted.ok
      ? persisted.answers
      : mergeChecklistAnswers(
          row.answers.map((answer) => ({
            itemKey: answer.itemKey,
            confirmed: Boolean(answer.confirmed),
            value: answer.value,
            note: answer.note,
          })),
          opts?.answers,
        );
  const snapshot =
    persisted && persisted.ok ? persisted.snapshot : (row.customerSnapshot as Snapshot) || null;
  const fee =
    typed.bostaShippingFee == null || !Number.isFinite(Number(typed.bostaShippingFee))
      ? null
      : Number(typed.bostaShippingFee);
  if (usesSokanyWaybillPrint(typed.shippingCompany)) {
    return { ok: false, message: "هذه الشركة تطبع بوليصة سوكانى، مش بوسطة." };
  }
  try {
    const splitRows = await prisma.$queryRawUnsafe<Array<{ c: number | bigint }>>(
      `SELECT COUNT(*) AS c FROM \`CsWaybillPackage\` WHERE \`confirmationId\` = ?`,
      confirmationId,
    );
    if (Number(splitRows[0]?.c || 0) > 0) {
      return {
        ok: false,
        message: "الأوردر مقسوم — أنشئي بوليصة كل جزء من التقسيم، مش بوليصة أوردر كامل.",
      };
    }
  } catch {
    /* package table may not exist yet */
  }
  const preserveShippingCompany = Boolean(opts?.preserveShippingCompany);

  const existingTracking = String(typed.trackingNumber || "").trim();
  const beforeTracking = existingTracking;
  const state = await syncCsBostaWaybill({
    confirmationId,
    wooOrderId: row.wooOrderId,
    wooOrderNumber: row.wooOrderNumber,
    shippingCompany: preserveShippingCompany ? typed.shippingCompany || "bosta" : "bosta",
    trackingNumber: existingTracking || null,
    bostaStatus: typed.bostaStatus || null,
    bostaShippingFee: fee,
    answers,
    snapshot,
    orderTotalDelta: typed.orderTotalDelta == null ? null : Number(typed.orderTotalDelta),
    depositAmount: typed.depositAmount == null ? null : Number(typed.depositAmount),
    depositPaid: Boolean(typed.depositPaid),
    depositApprovalStatus: typed.depositApprovalStatus || null,
    preserveShippingCompany,
    actorName: opts?.actorName,
  });

  if (!state.trackingNumber) {
    return {
      ok: false,
      message: state.bostaSyncError || state.message || "تعذر إنشاء بوليصة بوسطة.",
    };
  }
  const created = !beforeTracking || beforeTracking !== state.trackingNumber;
  return { ok: true, created, state };
}

/** Update city + وصف الشحنة on an existing Bosta AWB from the CS card, without creating a new shipment. */
export async function alignCsBostaWaybillBeforePrint(confirmationId: number) {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) return;
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    include: { answers: true },
  });
  if (!row) return;
  const typed = row as {
    trackingNumber?: string | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
    orderTotalDelta?: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    shippingCompany?: string | null;
  };
  const tracking = String(typed.trackingNumber || "").trim();
  if (!tracking) return;
  if (String(typed.shippingCompany || "").trim() !== "bosta") return;
  if (/^SK-/i.test(tracking)) return;
  try {
    const splitRows = await prisma.$queryRawUnsafe<Array<{ c: number | bigint }>>(
      `SELECT COUNT(*) AS c FROM \`CsWaybillPackage\` WHERE \`confirmationId\` = ?`,
      confirmationId,
    );
    if (Number(splitRows[0]?.c || 0) > 0) return;
  } catch {
    /* package table may not exist yet */
  }
  const fee =
    typed.bostaShippingFee == null || !Number.isFinite(Number(typed.bostaShippingFee))
      ? null
      : Number(typed.bostaShippingFee);
  const discountApproved = String((row as { discountApprovalStatus?: string | null }).discountApprovalStatus || "").toLowerCase() === "approved";
  const rawDelta = typed.orderTotalDelta == null ? NaN : Number(typed.orderTotalDelta);
  const orderTotalDelta = discountApproved && Number.isFinite(rawDelta) && rawDelta < 0 ? rawDelta : null;
  const snap = moneySnapshotWithWaybillTotal(
    snapshotWithLiveMerchandiseTotal((row.customerSnapshot as Snapshot) || null),
    orderTotalDelta,
  );
  await prisma.csOrderConfirmation.update({
    where: { id: confirmationId },
    data: { customerSnapshot: snap } as never,
  });
  await syncCsBostaWaybill({
    confirmationId,
    wooOrderId: row.wooOrderId,
    wooOrderNumber: row.wooOrderNumber,
    shippingCompany: typed.shippingCompany || "bosta",
    trackingNumber: tracking,
    bostaStatus: typed.bostaStatus || null,
    bostaShippingFee: fee,
    answers: row.answers.map((answer) => ({
      itemKey: answer.itemKey,
      confirmed: Boolean(answer.confirmed),
      value: answer.value,
      note: answer.note,
    })),
    snapshot: snap,
    orderTotalDelta,
    depositAmount: typed.depositAmount == null ? null : Number(typed.depositAmount),
    depositPaid: Boolean(typed.depositPaid),
    depositApprovalStatus: typed.depositApprovalStatus || null,
    preserveShippingCompany: typed.shippingCompany !== "bosta",
  });
  await ensureBostaCodAligned(confirmationId);
}

export async function ensureBostaPlaceAligned(confirmationId: number): Promise<{
  ok: boolean;
  message: string | null;
  liveCity: string | null;
  expectedCity: string | null;
}> {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(confirmationId) || confirmationId <= 0) {
    return { ok: false, message: "الطلب غير موجود.", liveCity: null, expectedCity: null };
  }
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    include: { answers: true },
  });
  if (!row) return { ok: false, message: "الطلب غير موجود.", liveCity: null, expectedCity: null };
  const typed = row as {
    trackingNumber?: string | null;
    shippingCompany?: string | null;
    customerSnapshot?: unknown;
  };
  if (String(typed.shippingCompany || "").trim() !== "bosta") {
    return { ok: true, message: null, liveCity: null, expectedCity: null };
  }

  const answers = row.answers.map((answer) => ({
    itemKey: answer.itemKey,
    confirmed: Boolean(answer.confirmed),
    value: answer.value,
    note: answer.note,
  }));
  const snap = (typed.customerSnapshot as Snapshot) || {};
  const governorate = preferSiteLocation(snap.governorate, textOf(answers, "governorate_confirm"));
  const address = textOf(answers, "address_complete") || String(snap.address || "");
  const conflict = governorateAddressConflict({ governorate, address });
  if (conflict.conflict) {
    return { ok: false, message: conflict.message, liveCity: null, expectedCity: governorate || null };
  }

  const packages = await import("@/lib/cs/waybill-packages").then((mod) => mod.listWaybillPackages(confirmationId));
  const trackings = [
    String(typed.trackingNumber || "").trim(),
    ...packages.filter((pkg) => pkg.provider === "bosta").map((pkg) => String(pkg.tracking || "").trim()),
  ].filter((tracking, index, all) => tracking && !tracking.startsWith("WB-") && !/^SK-/i.test(tracking) && all.indexOf(tracking) === index);

  if (!trackings.length) {
    return { ok: false, message: "مفيش بوليصة بوسطة للتحقق من المحافظة.", liveCity: null, expectedCity: governorate || null };
  }

  for (const tracking of trackings) {
    const live = await fetchCsBostaDelivery(tracking);
    if (!live.ok) {
      return { ok: false, message: live.message, liveCity: null, expectedCity: governorate || null };
    }
    const place = readBostaDropOffPlace(live.data);
    if (!bostaPlaceMatchesGovernorate(place.cityName, governorate)) {
      return {
        ok: false,
        message: `مدينة بوسطة «${place.cityName || "—"}» مش مطابقة لمحافظة الكارت «${governorate || "—"}». الطباعة اتوقفت.`,
        liveCity: place.cityName || null,
        expectedCity: governorate || null,
      };
    }
    if (!place.districtId) {
      return {
        ok: false,
        message: "بوسطة لسه من غير منطقة حقيقية. اختاري المنطقة من قائمة بوسطة ثم اطبعي.",
        liveCity: place.cityName || null,
        expectedCity: governorate || null,
      };
    }
  }

  return { ok: true, message: null, liveCity: governorate || null, expectedCity: governorate || null };
}

export async function refreshCsBostaWaybill(confirmationId: number): Promise<BostaWaybillState | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const row = await prisma.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    include: { answers: true },
  });
  if (!row) return null;
  const typed = row as {
    shippingCompany?: string | null;
    trackingNumber?: string | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
    bostaSyncedAt?: Date | null;
    bostaSyncError?: string | null;
  };
  const tracking = String(typed.trackingNumber || "").trim();
  const currentFee = typed.bostaShippingFee == null ? null : Number(typed.bostaShippingFee);
  if (typed.shippingCompany !== "bosta") {
    return present({
      trackingNumber: tracking || null,
      bostaStatus: typed.bostaStatus,
      bostaShippingFee: Number.isFinite(currentFee) ? currentFee : null,
      bostaSyncedAt: typed.bostaSyncedAt,
      bostaSyncError: typed.bostaSyncError,
    });
  }
  if (!tracking) {
    const linked = await linkExistingBostaDelivery({
      confirmationId,
      wooOrderId: row.wooOrderId,
      wooOrderNumber: row.wooOrderNumber,
      snapshot: (row.customerSnapshot as Snapshot) || null,
      answers: row.answers,
    });
    if (linked) return linked;
    return present({
      trackingNumber: null,
      bostaStatus: typed.bostaStatus,
      bostaShippingFee: Number.isFinite(currentFee) ? currentFee : null,
      bostaSyncedAt: typed.bostaSyncedAt,
      bostaSyncError: typed.bostaSyncError,
    });
  }

  const live = await fetchCsBostaDelivery(tracking);
  if (!live.ok) {
    return present({
      trackingNumber: tracking,
      bostaStatus: typed.bostaStatus,
      bostaShippingFee: Number.isFinite(currentFee) ? currentFee : null,
      bostaSyncedAt: typed.bostaSyncedAt,
      bostaSyncError: typed.bostaSyncError,
      message: live.message,
    });
  }

  const details = readBostaLiveDetails(live.data);
  const status = normalizeBostaStatus(details.status || readBostaStatus(live.data) || typed.bostaStatus || "");
  const fee = details.shippingFee ?? readBostaShippingFee(live.data) ?? (Number.isFinite(currentFee) ? currentFee : null);
  const placeLabel = String(details.placeLabel || "").trim() || null;
  const snap = (row.customerSnapshot as Snapshot) || null;
  await writeConfirmation({
    confirmationId,
    snapshot: snap,
    trackingNumber: tracking,
    bostaStatus: status || typed.bostaStatus || null,
    bostaShippingFee: fee,
    bostaSyncError: null,
    governorate: placeLabel,
  });
  const governorate =
    preferSiteLocation(snap?.governorate, splitBostaPlaceLabel(placeLabel || "").governorate) || null;
  return present({
    trackingNumber: tracking,
    bostaStatus: status || typed.bostaStatus,
    bostaShippingFee: fee,
    bostaSyncedAt: new Date(),
    cod: details.cod,
    lastEvent: details.lastEvent,
    governorate,
    events: details.events,
  });
}

export async function recordBostaWebhookOnConfirmation(input: {
  wooOrderId?: number | null;
  wooOrderNumber?: string | null;
  trackingNumber?: string | null;
  status?: string | null;
  raw?: unknown;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const tracking = String(input.trackingNumber || "").trim();
  const wooOrderNumber = String(input.wooOrderNumber || "").trim();
  const prefixed = wooOrderNumber.match(/^woocommerce_(\d+)$/i);
  const orderNumber = prefixed?.[1] || (/^\d+$/.test(wooOrderNumber) ? wooOrderNumber : "");
  const wooOrderId = input.wooOrderId && Number.isFinite(input.wooOrderId) ? input.wooOrderId : null;
  let row = orderNumber
    ? await prisma.csOrderConfirmation.findFirst({ where: { wooOrderNumber: orderNumber } })
    : null;
  if (!row && wooOrderNumber && wooOrderNumber !== orderNumber) {
    row = await prisma.csOrderConfirmation.findFirst({ where: { wooOrderNumber } });
  }
  if (!row && wooOrderId) {
    row = await prisma.csOrderConfirmation.findUnique({ where: { wooOrderId } });
  }
  if (!row && tracking) {
    row = await prisma.csOrderConfirmation.findFirst({ where: { trackingNumber: tracking } });
  }
  if (!row) return;
  const typed = row as { bostaShippingFee?: unknown; trackingNumber?: string | null; bostaStatus?: string | null };
  const fee = readBostaShippingFee(input.raw);
  const currentFee = typed.bostaShippingFee == null ? null : Number(typed.bostaShippingFee);
  const status = normalizeBostaStatus(input.status || readBostaStatus(input.raw) || "");
  const governorate = String(readBostaLiveDetails(input.raw).placeLabel || "").trim() || null;
  await writeConfirmation({
    confirmationId: row.id,
    snapshot: (row.customerSnapshot as Snapshot) || null,
    trackingNumber: tracking || typed.trackingNumber || null,
    bostaStatus: status || typed.bostaStatus || null,
    bostaShippingFee: fee ?? (Number.isFinite(currentFee) ? currentFee : null),
    bostaSyncError: null,
    governorate,
  });
}
