export const GB_GRADE = {
  FIRST: "FIRST",
  SECOND: "SECOND",
} as const;

export const GB_DEFECT_NATURE = {
  VISIBLE: "VISIBLE",
  HIDDEN: "HIDDEN",
} as const;

export type GbGrade = (typeof GB_GRADE)[keyof typeof GB_GRADE];
export type GbDefectNature = (typeof GB_DEFECT_NATURE)[keyof typeof GB_DEFECT_NATURE];

export type GradeWarrantyInput = {
  grade?: string | null;
  warrantyPeriod?: string | null;
  warrantyType?: string | null;
  defectNature?: string | null;
  outletDefect?: string | null;
};

export type GradeWarrantyFields = {
  productCondition: GbGrade;
  isOutletLot: boolean;
  outletKind: string;
  warrantyPeriod: string;
  warrantyType: string;
  warrantyMonths: number | null;
  defectNature: GbDefectNature | null;
  outletDefect: string | null;
};

function normalizeGrade(value?: string | null): GbGrade | null {
  const raw = String(value || "")
    .trim()
    .toUpperCase();
  if (raw === GB_GRADE.SECOND || raw === "تاني" || raw === "فرز تاني" || raw === "ثاني") {
    return GB_GRADE.SECOND;
  }
  if (raw === GB_GRADE.FIRST || raw === "أول" || raw === "اول" || raw === "فرز أول" || raw === "فرز اول") {
    return GB_GRADE.FIRST;
  }
  return null;
}

function normalizeDefectNature(value?: string | null): GbDefectNature | null {
  const raw = String(value || "")
    .trim()
    .toUpperCase();
  if (raw === GB_DEFECT_NATURE.HIDDEN || raw === "خفي" || raw === "خفى") {
    return GB_DEFECT_NATURE.HIDDEN;
  }
  if (raw === GB_DEFECT_NATURE.VISIBLE || raw === "ظاهر") {
    return GB_DEFECT_NATURE.VISIBLE;
  }
  return null;
}

export function parseGradeWarranty(input: GradeWarrantyInput): GradeWarrantyFields {
  const grade = normalizeGrade(input.grade);
  if (!grade) {
    throw new Error("اختار فرز المنتج: أول أو تاني.");
  }

  const warrantyPeriod = String(input.warrantyPeriod || "").trim();
  const warrantyType = String(input.warrantyType || "").trim();
  if (!warrantyPeriod) {
    throw new Error("اكتب فترة الضمان.");
  }
  if (!warrantyType) {
    throw new Error("اكتب نوع الضمان.");
  }

  const monthsMatch = warrantyPeriod.match(/(\d+)/);
  const warrantyMonths = monthsMatch ? Math.max(0, Number(monthsMatch[1]) || 0) || null : null;

  if (grade === GB_GRADE.FIRST) {
    return {
      productCondition: GB_GRADE.FIRST,
      isOutletLot: false,
      outletKind: "فرز أول",
      warrantyPeriod,
      warrantyType,
      warrantyMonths,
      defectNature: null,
      outletDefect: null,
    };
  }

  const defectNature = normalizeDefectNature(input.defectNature);
  const outletDefect = String(input.outletDefect || "").trim();
  if (!defectNature) {
    throw new Error("حدد طبيعة العيب: ظاهر أو خفي.");
  }
  if (!outletDefect) {
    throw new Error("اكتب وصف العيب.");
  }

  return {
    productCondition: GB_GRADE.SECOND,
    isOutletLot: true,
    outletKind: "فرز تاني",
    warrantyPeriod,
    warrantyType,
    warrantyMonths,
    defectNature,
    outletDefect,
  };
}

export function gradeLabel(input: {
  productCondition?: string | null;
  outletKind?: string | null;
  isOutletLot?: boolean | null;
}) {
  const grade = normalizeGrade(input.productCondition) || normalizeGrade(input.outletKind);
  if (grade === GB_GRADE.SECOND || input.isOutletLot) return "فرز تاني";
  if (grade === GB_GRADE.FIRST) return "فرز أول";
  return input.outletKind?.trim() || "فرز أول";
}

export function defectNatureLabel(value?: string | null) {
  const nature = normalizeDefectNature(value);
  if (nature === GB_DEFECT_NATURE.HIDDEN) return "عيب خفي";
  if (nature === GB_DEFECT_NATURE.VISIBLE) return "عيب ظاهر";
  return null;
}

export function warrantyPeriodLabel(input: {
  warrantyPeriod?: string | null;
  warrantyMonths?: number | null;
}) {
  if (input.warrantyPeriod?.trim()) return input.warrantyPeriod.trim();
  if (input.warrantyMonths && input.warrantyMonths > 0) return `${input.warrantyMonths} شهر`;
  return null;
}

export function warrantyTypeLabel(value?: string | null) {
  return value?.trim() || null;
}
