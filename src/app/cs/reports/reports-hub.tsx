"use client";

import Link from "next/link";

import { csReportCatalog, type CsReportFlags } from "@/lib/cs/reports-catalog";

import { CashPayoutReportClient } from "./cash-payout-report-client";
import { CustomerReturnsReportClient } from "./customer-returns-report-client";
import { CustomerSalesAnalyticsClient } from "./customer-sales-analytics-client";
import { HomeConfirmReportClient } from "./home-confirm-report-client";
import { MissingInvoiceReportClient } from "./missing-invoice-report-client";
import { ReportsOverview } from "./reports-overview";
import { ScIntakeReportClient } from "./sc-intake-report-client";
import { StaffDutiesReportClient } from "./staff-duties-report-client";
import { StaffPerformanceReportClient } from "./staff-performance-report-client";

export function ReportsHub({
  tab,
  overview,
  flags,
}: {
  tab:
    | "catalog"
    | "overview"
    | "home-confirm"
    | "missing-invoice"
    | "cash-payouts"
    | "customer-returns"
    | "customer-sales"
    | "sc-intake"
    | "staff-duties"
    | "staff-performance";
  overview: {
    byStatus: Array<{ status: string; count: number }>;
    byAgent: Array<{ name: string; count: number; confirmed: number }>;
    total: number;
  };
  flags: CsReportFlags;
}) {
  const links = csReportCatalog(flags);
  const canLeadTabs = flags.isSupervisor || flags.isAdmin;
  const canMissingInvoice = flags.isSupervisor || flags.isAdmin || flags.isAccounting;
  const canCashPayouts = flags.isSupervisor || flags.isAdmin || flags.isAccounting;
  const canCustomerReturns = flags.isSupervisor || flags.isAdmin || flags.isAccounting;
  const canCustomerSales = flags.isSupervisor || flags.isAdmin || flags.isAccounting;
  const canScIntake = flags.isSupervisor || flags.isAdmin || Boolean(flags.isScManager);

  if (tab === "catalog") {
    return (
      <div className="space-y-4" dir="rtl">
        <div className="rounded-2xl bg-white p-4 shadow ring-1 ring-[#14213D]/10">
          <h1 className="text-xl font-extrabold text-[#14213D]">كل التقارير</h1>
          <p className="mt-1 text-xs font-bold text-[#14213D]/70">
            الروابط بتفتح التقرير في مكانه الأصلي — من غير ما ننقله من مكانه.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {links.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className="rounded-xl bg-[#F5F5F0] px-3 py-3 ring-1 ring-black/5 transition hover:bg-[#E6B325]/25"
              >
                <p className="text-sm font-extrabold text-[#14213D]">{item.label}</p>
                <p className="mt-1 text-[11px] font-bold leading-4 text-[#14213D]/65">{item.description}</p>
              </Link>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div className="print:hidden">
        <Link
          href="/cs/reports"
          className="inline-flex h-9 items-center rounded-lg bg-[#14213D] px-3 text-xs font-extrabold text-white"
        >
          رجوع لقائمة التقارير
        </Link>
      </div>
      {tab === "home-confirm" && canLeadTabs ? (
        <HomeConfirmReportClient />
      ) : tab === "staff-duties" && canLeadTabs ? (
        <StaffDutiesReportClient />
      ) : tab === "staff-performance" && canLeadTabs ? (
        <StaffPerformanceReportClient isAdmin={Boolean(flags.isAdmin)} />
      ) : tab === "missing-invoice" && canMissingInvoice ? (
        <MissingInvoiceReportClient />
      ) : tab === "sc-intake" && canScIntake ? (
        <ScIntakeReportClient />
      ) : tab === "customer-returns" && canCustomerReturns ? (
        <CustomerReturnsReportClient />
      ) : tab === "customer-sales" && canCustomerSales ? (
        <CustomerSalesAnalyticsClient />
      ) : tab === "cash-payouts" && canCashPayouts ? (
        <CashPayoutReportClient />
      ) : tab === "overview" && canLeadTabs ? (
        <ReportsOverview {...overview} />
      ) : null}
    </div>
  );
}
