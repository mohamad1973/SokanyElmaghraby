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

function TimeBox({
  value,
  label,
  soft,
  landing,
}: {
  value: number;
  label: string;
  soft?: boolean;
  landing?: boolean;
}) {
  if (landing) {
    return (
      <div className="flex min-w-[3.25rem] flex-1 flex-col items-center rounded-xl border border-brand-gray bg-brand-white px-2 py-2 text-center sm:min-w-[4.25rem] sm:px-3 sm:py-3">
        <span className="text-xl font-bold tabular-nums text-brand-navy sm:text-2xl" dir="ltr">
          {String(value).padStart(2, "0")}
        </span>
        <span className="mt-0.5 text-[10px] font-medium text-brand-navy/60 sm:text-xs">{label}</span>
      </div>
    );
  }

  if (soft) {
    return (
      <div className="flex min-w-0 flex-1 flex-col items-center rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] px-1 py-1.5 text-center">
        <span className="text-sm font-extrabold tabular-nums text-[#111827]" dir="ltr">
          {String(value).padStart(2, "0")}
        </span>
        <span className="mt-0.5 text-[9px] font-bold text-[#6B7280]">{label}</span>
      </div>
    );
  }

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
  variant = "dark",
}: {
  endsAt: string | null | undefined;
  className?: string;
  compact?: boolean;
  variant?: "dark" | "soft" | "landing";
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
  const soft = variant === "soft";
  const landing = variant === "landing";

  if (parts.expired) {
    return (
      <p
        className={`rounded-md px-2 py-1 text-sm font-bold ${
          landing
            ? "text-center text-brand-navy/70"
            : soft
              ? "bg-[#FEE2E2] text-[#DC2626]"
              : "bg-zinc-950 text-rose-400"
        } ${className}`}
        dir="rtl"
      >
        انتهى الوقت
      </p>
    );
  }

  if (landing) {
    return (
      <div className={className} dir="rtl">
        <div className="flex flex-wrap justify-center gap-2 sm:gap-3" dir="ltr">
          <TimeBox value={parts.days} label="يوم" landing />
          <TimeBox value={parts.hours} label="ساعة" landing />
          <TimeBox value={parts.minutes} label="دقيقة" landing />
          <TimeBox value={parts.seconds} label="ثانية" landing />
        </div>
      </div>
    );
  }

  if (soft) {
    return (
      <div className={className} dir="rtl">
        <div className="flex flex-nowrap items-center gap-1.5">
          <p className="shrink-0 text-[11px] font-bold text-[#4B5563]">ينتهي العرض خلال :</p>
          <div className="flex min-w-0 flex-1 flex-nowrap gap-1" dir="ltr">
            <TimeBox value={parts.days} label="يوم" soft />
            <TimeBox value={parts.hours} label="ساعة" soft />
            <TimeBox value={parts.minutes} label="دقيقة" soft />
            <TimeBox value={parts.seconds} label="ثانية" soft />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={className} dir="rtl">
      <p className={`mb-1.5 font-bold text-zinc-700 ${compact ? "text-[11px]" : "text-xs"}`}>الوقت المتبقي</p>
      <div className={`flex gap-1.5 ${compact ? "gap-1" : "gap-2"}`} dir="ltr">
        <TimeBox value={parts.days} label="يوم" />
        <TimeBox value={parts.hours} label="ساعة" />
        <TimeBox value={parts.minutes} label="دقيقة" />
        <TimeBox value={parts.seconds} label="ثانية" />
      </div>
    </div>
  );
}
