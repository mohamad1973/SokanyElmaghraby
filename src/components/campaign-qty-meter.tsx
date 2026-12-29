function QtyBox({
  value,
  label,
  compact,
  landing,
}: {
  value: number;
  label: string;
  compact: boolean;
  landing?: boolean;
}) {
  if (landing) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-brand-gray bg-brand-white px-2.5 py-2.5 text-center">
        <span className="text-2xl font-bold tabular-nums text-brand-navy" dir="ltr">
          {value}
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-brand-navy/60">{label}</span>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-1 flex-col items-center justify-center rounded-xl bg-zinc-950 text-center shadow-sm ${
        compact ? "min-w-[3rem] px-2 py-2" : "min-w-[3.5rem] px-2.5 py-2.5"
      }`}
    >
      <span
        className={`font-extrabold tabular-nums text-brand-gold ${compact ? "text-xl" : "text-2xl"}`}
        dir="ltr"
      >
        {value}
      </span>
      <span className={`mt-0.5 font-bold text-white/80 ${compact ? "text-[9px]" : "text-[11px]"}`}>{label}</span>
    </div>
  );
}

export function CampaignQtyMeter({
  reserved,
  target,
  compact = false,
  className = "",
  variant = "boxes",
}: {
  reserved: number;
  target: number;
  compact?: boolean;
  className?: string;
  variant?: "boxes" | "progress" | "landing";
}) {
  const safeTarget = Math.max(1, target);
  const safeReserved = Math.max(0, reserved);
  const remaining = Math.max(0, safeTarget - safeReserved);
  const progressPercent = Math.min(100, Math.round((safeReserved / safeTarget) * 100));

  if (variant === "landing") {
    return (
      <div className={className} dir="rtl">
        <div className="mb-3 flex items-center justify-between gap-2 text-sm font-bold text-brand-navy">
          <span>تم حجز {safeReserved} قطع</span>
          <span>
            متبقي {remaining} من {safeTarget}
          </span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-brand-gray">
          <div
            className="h-full rounded-full bg-landing-gold transition-[width]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <div className="mt-4 flex gap-2">
          <QtyBox value={remaining} label="متبقي" compact={false} landing />
          <QtyBox value={safeReserved} label="محجوز" compact={false} landing />
        </div>
      </div>
    );
  }

  if (variant === "progress") {
    return (
      <div className={className} dir="rtl">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-[#4B5563]">
          <span>تم حجز {safeReserved} قطع</span>
          <span>
            متبقي {remaining} من {safeTarget}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-[#F3F4F6]">
          <div
            className="h-full rounded-full bg-[#A3E635] transition-[width]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={className} dir="rtl">
      <div className="mb-1.5 flex items-center gap-2">
        <p className={`font-bold text-zinc-700 ${compact ? "text-[11px]" : "text-xs"}`}>الكمية</p>
        <span
          className={`inline-flex rounded-md bg-zinc-950 px-2 py-0.5 font-extrabold tabular-nums text-brand-gold ${
            compact ? "text-[11px]" : "text-xs"
          }`}
          dir="ltr"
        >
          {safeTarget}
        </span>
      </div>
      <div className={`flex ${compact ? "gap-1.5" : "gap-2"}`}>
        <QtyBox value={remaining} label="متبقي" compact={compact} />
        <QtyBox value={safeReserved} label="محجوز" compact={compact} />
      </div>
    </div>
  );
}
