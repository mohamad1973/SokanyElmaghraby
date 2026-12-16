"use client";

import { useEffect, useState } from "react";

function splitRemaining(ms: number) {
  if (ms <= 0) {
    return { days: 0, hours: 0, minutes: 0, expired: true as const };
  }

  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  return { days, hours, minutes, expired: false as const };
}

function TimeBox({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex min-w-[3.25rem] flex-1 flex-col items-center rounded-xl bg-zinc-950 px-2 py-2 text-center shadow-sm sm:min-w-[3.75rem]">
      <span className="text-lg font-extrabold tabular-nums text-brand-gold sm:text-xl" dir="ltr">
        {String(value).padStart(2, "0")}
      </span>
      <span className="mt-0.5 text-[10px] font-bold text-white/80 sm:text-[11px]">{label}</span>
    </div>
  );
}

export function CampaignCountdown({
  endsAt,
  className = "",
  compact = false,
}: {
  endsAt: string | null | undefined;
  className?: string;
  compact?: boolean;
}) {
  const endMs = endsAt ? new Date(endsAt).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!Number.isFinite(endMs)) {
      return;
    }

    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endMs]);

  if (!endsAt || !Number.isFinite(endMs)) {
    return null;
  }

  const parts = splitRemaining(endMs - now);

  if (parts.expired) {
    return (
      <p className={`text-sm font-bold text-rose-700 ${className}`} dir="rtl">
        انتهى الوقت
      </p>
    );
  }

  return (
    <div className={className} dir="rtl">
      <p className={`mb-1.5 font-bold text-zinc-700 ${compact ? "text-[11px]" : "text-xs"}`}>الوقت المتبقي</p>
      <div className={`flex gap-1.5 ${compact ? "gap-1" : "gap-2"}`}>
        <TimeBox value={parts.days} label="يوم" />
        <TimeBox value={parts.hours} label="ساعة" />
        <TimeBox value={parts.minutes} label="دقيقة" />
      </div>
    </div>
  );
}
