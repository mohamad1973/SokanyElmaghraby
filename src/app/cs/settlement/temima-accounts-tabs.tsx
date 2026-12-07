"use client";

import Link from "next/link";

export function TemimaAccountsTabs({
  active,
  showBalance,
}: {
  active: "balance" | "shipping";
  showBalance: boolean;
}) {
  const tabClass = (on: boolean) =>
    `h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
      on ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
    }`;

  return (
    <div className="mb-4 flex flex-wrap gap-2 print:hidden" dir="rtl">
      {showBalance ? (
        <Link href="/cs/settlement/temima-balance" className={tabClass(active === "balance")}>
          رصيد تميمة
        </Link>
      ) : null}
      <Link href="/cs/settlement/temima-shipping" className={tabClass(active === "shipping")}>
        قيمة شحن أوردرات
      </Link>
    </div>
  );
}
