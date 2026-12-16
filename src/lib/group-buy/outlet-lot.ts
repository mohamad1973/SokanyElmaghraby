import type { GbProductSubmission } from "@prisma/client";

export type OutletLotFields = {
  isOutletLot: boolean;
  outletDefect: string | null;
  outletKind: string | null;
  stampMethod: string | null;
  warrantyMonths: number | null;
  maxQtyPerOrder: number;
};

export function buildOutletOrderNote(input: {
  isOutletLot?: boolean | null;
  outletDefect?: string | null;
  warrantyMonths?: number | null;
  stampMethod?: string | null;
  outletKind?: string | null;
  productName?: string | null;
}): string | null {
  if (!input.isOutletLot && !String(input.outletDefect || "").trim()) {
    return null;
  }

  const parts: string[] = ["أوتليت"];
  if (input.productName?.trim()) {
    parts.push(input.productName.trim());
  }
  if (input.outletKind?.trim()) {
    parts.push(`النوع: ${input.outletKind.trim()}`);
  }
  if (input.outletDefect?.trim()) {
    parts.push(`العيب: ${input.outletDefect.trim()}`);
  }
  if (input.stampMethod?.trim()) {
    parts.push(`الختم: ${input.stampMethod.trim()}`);
  }
  if (input.warrantyMonths && input.warrantyMonths > 0) {
    parts.push(`ضمان أوتليت: ${input.warrantyMonths} شهر ضد عيوب الصناعة`);
  }

  return parts.join(" — ");
}

export function outletLotFromSubmission(
  row: Pick<
    GbProductSubmission,
    | "isOutletLot"
    | "outletDefect"
    | "outletKind"
    | "stampMethod"
    | "warrantyMonths"
    | "maxQtyPerOrder"
  >,
): OutletLotFields {
  return {
    isOutletLot: Boolean(row.isOutletLot),
    outletDefect: row.outletDefect ?? null,
    outletKind: row.outletKind ?? null,
    stampMethod: row.stampMethod ?? null,
    warrantyMonths: row.warrantyMonths ?? null,
    maxQtyPerOrder: Math.max(1, row.maxQtyPerOrder || 3),
  };
}
