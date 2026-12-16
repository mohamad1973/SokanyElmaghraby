function QtyBox({ value, label, compact }: { value: number; label: string; compact: boolean }) {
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
}: {
  reserved: number;
  target: number;
  compact?: boolean;
  className?: string;
}) {
  const safeTarget = Math.max(1, target);
  const safeReserved = Math.max(0, reserved);
  const remaining = Math.max(0, safeTarget - safeReserved);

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
