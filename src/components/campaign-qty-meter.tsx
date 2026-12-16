function QtyBox({ value, label, compact }: { value: number; label: string; compact: boolean }) {
  return (
    <div
      className={`flex w-full flex-col items-center justify-center rounded-xl bg-zinc-950 text-center shadow-sm ${
        compact ? "px-2 py-2" : "px-3 py-3"
      }`}
    >
      <span className={`font-bold text-white/85 ${compact ? "text-[10px]" : "text-xs"}`}>{label}</span>
      <span
        className={`mt-0.5 font-extrabold tabular-nums text-brand-gold ${compact ? "text-xl" : "text-2xl"}`}
        dir="ltr"
      >
        {value}
      </span>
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
      <div className={`flex flex-col ${compact ? "gap-1.5" : "gap-2"}`}>
        <QtyBox value={remaining} label="متبقي" compact={compact} />
        <QtyBox value={safeReserved} label="محجوز" compact={compact} />
        <QtyBox value={safeTarget} label="العدد" compact={compact} />
      </div>
      <div className={`mt-3 text-center ${compact ? "mt-2" : "mt-3"}`}>
        <p
          className={`font-extrabold text-white ${compact ? "text-sm" : "text-base"}`}
          style={{
            WebkitTextStroke: "1px #09090b",
            textShadow: "0 0 1px #09090b, 0 1px 0 #09090b",
          }}
        >
          الكمية
        </p>
        <div className={`mx-auto mt-1.5 h-0.5 w-16 rounded-full bg-white ring-1 ring-zinc-950 ${compact ? "w-12" : "w-20"}`} />
      </div>
    </div>
  );
}
