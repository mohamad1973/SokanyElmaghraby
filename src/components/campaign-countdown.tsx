"use client";

import { useEffect, useState } from "react";

function splitRemaining(ms: number) {
  if (ms <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true as const };
  }

  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return { days, hours, minutes, seconds, expired: false as const };
}

function TimeBox({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex min-w-[2.75rem] flex-1 flex-col items-center rounded-xl bg-zinc-950 px-1.5 py-2 text-center shadow-sm sm:min-w-[3.25rem] sm:px-2">
      <span className="text-base font-extrabold tabular-nums text-brand-gold sm:text-xl" dir="ltr">
        {String(value).padStart(2, "0")}
      </span>
      <span className="mt-0.5 text-[9px] font-bold text-white/80 sm:text-[11px]">{label}</span>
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
      <p className={`rounded-md bg-zinc-950 px-2 py-1 text-sm font-bold text-rose-400 ${className}`} dir="rtl">
        انتهى الوقت
      </p>
    );
  }

  return (
    <div className={className} dir="rtl">
      <p className={`mb-1.5 font-bold text-zinc-700 ${compact ? "text-[11px]" : "text-xs"}`}>الوقت المتبقي</p>
      {/* LTR so visual order is: days (left) → hours → minutes → seconds (right) */}
      <div className={`flex gap-1.5 ${compact ? "gap-1" : "gap-2"}`} dir="ltr">
        <TimeBox value={parts.days} label="يوم" />
        <TimeBox value={parts.hours} label="ساعة" />
        <TimeBox value={parts.minutes} label="دقيقة" />
        <TimeBox value={parts.seconds} label="ثانية" />
      </div>
    </div>
  );
}
