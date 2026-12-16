"use client";

import { useEffect, useState } from "react";

function formatRemaining(ms: number) {
  if (ms <= 0) {
    return "انتهى الوقت";
  }

  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}ي ${hours}س ${minutes}د`;
  }

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function CampaignCountdown({
  endsAt,
  className = "",
}: {
  endsAt: string | null | undefined;
  className?: string;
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

  return (
    <p className={className} dir="rtl">
      متبقي: {formatRemaining(endMs - now)}
    </p>
  );
}
