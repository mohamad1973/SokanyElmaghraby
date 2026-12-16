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
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className={`font-bold text-zinc-600 ${compact ? "text-[11px]" : "text-xs"}`}>الكمية المتبقية</p>
          <p className={`font-extrabold tabular-nums text-zinc-950 ${compact ? "text-xl" : "text-2xl"}`} dir="ltr">
            {remaining}
          </p>
        </div>
        <p className={`font-bold text-zinc-500 ${compact ? "text-[11px]" : "text-xs"}`}>
          متبقي {remaining} من {safeTarget}
        </p>
      </div>
      <div className={`mt-2 overflow-hidden rounded-full bg-zinc-100 ${compact ? "h-2" : "h-2.5"}`}>
        <div
          className="h-full rounded-full bg-brand-gold transition-[width]"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
      <p className={`mt-1 text-zinc-500 ${compact ? "text-[10px]" : "text-[11px]"}`}>
        تم حجز {safeReserved} ({progressPercent}%)
      </p>
    </div>
  );
}
