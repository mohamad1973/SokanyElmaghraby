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

      <div className="flex flex-wrap gap-2">
        {canLeadTabs ? (
          <>
            <Link
              href="/cs/reports"
              className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
                tab === "overview" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
              }`}
            >
              رقابة عامة
            </Link>
            <Link
              href="/cs/reports?tab=home-confirm"
              className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
                tab === "home-confirm" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
              }`}
            >
              تأكيدات منزل
            </Link>
            <Link
              href="/cs/reports?tab=staff-duties"
              className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
                tab === "staff-duties" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
              }`}
            >
              توزيع المهام
            </Link>
            <Link
              href="/cs/reports?tab=staff-performance"
              className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
                tab === "staff-performance" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
              }`}
            >
              تقييم وحوافز
            </Link>
          </>
        ) : null}
        {canMissingInvoice ? (
          <Link
            href="/cs/reports?tab=missing-invoice"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              tab === "missing-invoice" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            بدون فاتورة
          </Link>
        ) : null}
        {canScIntake ? (
          <Link
            href="/cs/reports?tab=sc-intake"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              tab === "sc-intake" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            تكت استقبال
          </Link>
        ) : null}
        {canCustomerReturns ? (
          <Link
            href="/cs/reports?tab=customer-returns"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              tab === "customer-returns" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            استرجاع واستبدال
          </Link>
        ) : null}
        {canCustomerSales ? (
          <Link
            href="/cs/reports?tab=customer-sales"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              tab === "customer-sales" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            تحليلات المبيعات
          </Link>
        ) : null}
        {canCashPayouts ? (
          <Link
            href="/cs/reports?tab=cash-payouts"
            className={`h-9 rounded-lg px-3 text-xs font-extrabold leading-9 ${
              tab === "cash-payouts" ? "bg-[#14213D] text-white" : "bg-[#E5E5E5] text-[#14213D]"
            }`}
          >
            مدفوعات للعملاء
          </Link>
        ) : null}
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
      ) : canLeadTabs ? (
        <ReportsOverview {...overview} />
      ) : canScIntake ? (
        <ScIntakeReportClient />
      ) : canCashPayouts ? (
        <CashPayoutReportClient />
      ) : canMissingInvoice ? (
        <MissingInvoiceReportClient />
      ) : null}
    </div>
  );
}
