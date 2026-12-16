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
      <div className="flex items-stretch gap-2">
        <div
          className={`flex flex-col items-center justify-center rounded-xl bg-zinc-950 px-4 shadow-sm ${
            compact ? "min-w-[4.5rem] py-2" : "min-w-[5.5rem] py-3"
          }`}
        >
          <span
            className={`font-extrabold tabular-nums text-brand-gold ${compact ? "text-2xl" : "text-3xl"}`}
            dir="ltr"
          >
            {remaining}
          </span>
          <span className="mt-0.5 text-[10px] font-bold text-white/80">قطعة</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
          <p
            className={`inline-flex w-fit rounded-md bg-zinc-950 px-2 py-1 font-bold text-emerald-400 ${
              compact ? "text-[11px]" : "text-xs"
            }`}
          >
            متبقي {remaining} من {safeTarget}
          </p>
          <div className={`overflow-hidden rounded-full bg-zinc-800 ${compact ? "h-2.5" : "h-3"}`}>
            <div
              className="h-full rounded-full bg-brand-gold transition-[width]"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p
            className={`inline-flex w-fit rounded-md bg-zinc-950 px-2 py-0.5 font-bold text-emerald-400 ${
              compact ? "text-[10px]" : "text-[11px]"
            }`}
          >
            تم حجز {safeReserved} ({progressPercent}%)
          </p>
        </div>
      </div>
    </div>
  );
}
