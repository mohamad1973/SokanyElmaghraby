function QtyBox({ value, label, compact }: { value: number; label: string; compact: boolean }) {
  return (
    <div
      className={`flex flex-1 flex-col items-center justify-center rounded-xl bg-zinc-950 px-2 text-center shadow-sm ${
        compact ? "py-2" : "py-2.5"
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
  const progressPercent = Math.min(100, Math.round((safeReserved / safeTarget) * 100));

  return (
    <div className={className} dir="rtl">
      <p className={`mb-1.5 font-bold text-zinc-700 ${compact ? "text-[11px]" : "text-xs"}`}>الكمية المتبقية</p>
      <div className={`flex gap-1.5 ${compact ? "gap-1" : "gap-2"}`}>
        <QtyBox value={remaining} label="متبقي" compact={compact} />
        <QtyBox value={safeReserved} label="محجوز" compact={compact} />
      </div>
      <p
        className={`mt-2 inline-flex rounded-md bg-zinc-950 px-2 py-1 font-bold text-brand-gold ${
          compact ? "text-[10px]" : "text-[11px]"
        }`}
      >
        من {safeTarget} · {progressPercent}%
      </p>
      <div className={`mt-2 overflow-hidden rounded-full bg-zinc-800 ${compact ? "h-2.5" : "h-3"}`}>
        <div
          className="h-full rounded-full bg-brand-gold transition-[width]"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}
