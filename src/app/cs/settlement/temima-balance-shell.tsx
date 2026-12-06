"use client";

import { useState } from "react";

import { TemimaBalanceClient } from "./temima-balance-client";
import { TemimaBalanceMonthClient } from "./temima-balance-month-client";

export function TemimaBalanceShell() {
  const [tab, setTab] = useState<"week" | "month">("week");

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setTab("week")}
          className={`h-9 rounded-lg px-3 text-xs font-extrabold ${
            tab === "week" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
          }`}
        >
          الدفتر الأسبوعي
        </button>
        <button
          type="button"
          onClick={() => setTab("month")}
          className={`h-9 rounded-lg px-3 text-xs font-extrabold ${
            tab === "month" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
          }`}
        >
          كشف الحساب الشهري
        </button>
      </div>
      {tab === "month" ? <TemimaBalanceMonthClient /> : <TemimaBalanceClient />}
    </div>
  );
}
