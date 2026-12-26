import type { GbProductSubmission } from "@prisma/client";

import {
  defectNatureLabel,
  gradeLabel,
  warrantyPeriodLabel,
  warrantyTypeLabel,
} from "@/lib/group-buy/grade-warranty";

export type OutletLotFields = {
  isOutletLot: boolean;
  outletDefect: string | null;
  outletKind: string | null;
  stampMethod: string | null;
  warrantyMonths: number | null;
  warrantyPeriod: string | null;
  warrantyType: string | null;
  defectNature: string | null;
  productCondition: string | null;
  maxQtyPerOrder: number;
};

export function buildOutletOrderNote(input: {
  isOutletLot?: boolean | null;
  outletDefect?: string | null;
  warrantyMonths?: number | null;
  warrantyPeriod?: string | null;
  warrantyType?: string | null;
  defectNature?: string | null;
  stampMethod?: string | null;
  outletKind?: string | null;
  productCondition?: string | null;
  productName?: string | null;
}): string | null {
  const grade = gradeLabel(input);
  const period = warrantyPeriodLabel(input);
  const type = warrantyTypeLabel(input.warrantyType);
  const nature = defectNatureLabel(input.defectNature);
  const hasSpecs = Boolean(
    input.isOutletLot ||
      input.outletDefect ||
      period ||
      type ||
      input.outletKind ||
      input.productCondition,
  );
  if (!hasSpecs) {
    return null;
  }

  const parts: string[] = [grade];
  if (input.productName?.trim()) {
    parts.push(input.productName.trim());
  }
  if (nature) {
    parts.push(nature);
  }
  if (input.outletDefect?.trim()) {
    parts.push(`العيب: ${input.outletDefect.trim()}`);
  }
  if (period) {
    parts.push(`فترة الضمان: ${period}`);
  }
  if (type) {
    parts.push(`نوع الضمان: ${type}`);
  }
  if (input.stampMethod?.trim()) {
    parts.push(`الختم: ${input.stampMethod.trim()}`);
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
  > & {
    warrantyPeriod?: string | null;
    warrantyType?: string | null;
    defectNature?: string | null;
    productCondition?: string | null;
  },
): OutletLotFields {
  return {
    isOutletLot: Boolean(row.isOutletLot),
    outletDefect: row.outletDefect ?? null,
    outletKind: row.outletKind ?? null,
    stampMethod: row.stampMethod ?? null,
    warrantyMonths: row.warrantyMonths ?? null,
    warrantyPeriod: row.warrantyPeriod ?? null,
    warrantyType: row.warrantyType ?? null,
    defectNature: row.defectNature ?? null,
    productCondition: row.productCondition ?? null,
    maxQtyPerOrder: Math.max(1, row.maxQtyPerOrder || 3),
  };
}
