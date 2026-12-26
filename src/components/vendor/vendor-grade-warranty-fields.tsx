"use client";

type Props = {
  grade: string;
  warrantyPeriod: string;
  warrantyType: string;
  defectNature: string;
  outletDefect: string;
  onGradeChange: (value: string) => void;
  onWarrantyPeriodChange: (value: string) => void;
  onWarrantyTypeChange: (value: string) => void;
  onDefectNatureChange: (value: string) => void;
  onOutletDefectChange: (value: string) => void;
  fieldClass?: string;
};

const defaultFieldClass =
  "mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-brand-gold";

export function VendorGradeWarrantyFields({
  grade,
  warrantyPeriod,
  warrantyType,
  defectNature,
  outletDefect,
  onGradeChange,
  onWarrantyPeriodChange,
  onWarrantyTypeChange,
  onDefectNatureChange,
  onOutletDefectChange,
  fieldClass = defaultFieldClass,
}: Props) {
  return (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-bold">
        <span>الفرز</span>
        <select
          value={grade}
          onChange={(event) => onGradeChange(event.target.value)}
          required
          className={fieldClass}
        >
          <option value="">اختار الفرز</option>
          <option value="FIRST">فرز أول</option>
          <option value="SECOND">فرز تاني</option>
        </select>
      </label>
      <label className="space-y-1 text-sm font-bold">
        <span>فترة الضمان</span>
        <input
          value={warrantyPeriod}
          onChange={(event) => onWarrantyPeriodChange(event.target.value)}
          required
          placeholder="مثال: 12 شهر"
          className={fieldClass}
        />
      </label>
      <label className="space-y-1 text-sm font-bold sm:col-span-2">
        <span>نوع الضمان</span>
        <input
          value={warrantyType}
          onChange={(event) => onWarrantyTypeChange(event.target.value)}
          required
          placeholder="الضمان ضد إيه؟ مثال: عيوب الصناعة"
          className={fieldClass}
        />
      </label>
      {grade === "SECOND" ? (
        <>
          <label className="space-y-1 text-sm font-bold">
            <span>طبيعة الفرز التاني</span>
            <select
              value={defectNature}
              onChange={(event) => onDefectNatureChange(event.target.value)}
              required
              className={fieldClass}
            >
              <option value="">اختار طبيعة العيب</option>
              <option value="VISIBLE">عيب ظاهر</option>
              <option value="HIDDEN">عيب خفي</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-bold sm:col-span-2">
            <span>وصف العيب</span>
            <textarea
              value={outletDefect}
              onChange={(event) => onOutletDefectChange(event.target.value)}
              required
              rows={3}
              placeholder="اكتب العيب الظاهر أو الخفي في المنتج"
              className={fieldClass}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}
