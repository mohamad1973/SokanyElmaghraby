import { redirect } from "next/navigation";

import { getPrismaClient } from "@/lib/db";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { getVendorSession, isVendorApproved } from "@/lib/vendor-account";

import { VendorDashboardClient } from "./vendor-dashboard-client";

export const dynamic = "force-dynamic";

export default async function VendorDashboardPage() {
  const session = await getVendorSession();
  if (!session) {
    redirect("/vendor/login");
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return <p className="p-8 text-sm">تعذر الاتصال بقاعدة البيانات.</p>;
  }

  try {
    await ensureGbGradeWarrantyColumns();
  } catch {
    // columns may already exist
  }

  const [profile, submissions] = await Promise.all([
    prisma.gbVendorProfile.findUnique({ where: { userId: session.userId } }),
    prisma.gbProductSubmission.findMany({
      where: { vendorId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const vendorStatus = profile?.status ?? session.vendorStatus ?? null;

  return (
    <div className="py-10">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <VendorDashboardClient
          username={session.username}
          companyName={profile?.companyName ?? session.companyName ?? null}
          vendorStatus={vendorStatus}
          adminNote={profile?.adminNote ?? null}
          canSubmit={isVendorApproved(vendorStatus)}
          submissions={submissions.map((item) => ({
            id: item.id,
            productName: item.productName,
            productType: item.productType,
            productDescription: item.productDescription,
            status: item.status,
            suggestedQuantity: item.suggestedQuantity,
            suggestedRetailPrice: item.suggestedRetailPrice,
            suggestedGroupPrice: item.suggestedGroupPrice,
            productImageUrl: item.productImageUrl,
            adminNote: item.adminNote,
            campaignOutcome: item.campaignOutcome,
            publishedOnStore: item.publishedOnStore,
            createdAt: item.createdAt.toISOString(),
            productCondition: item.productCondition,
            warrantyPeriod: item.warrantyPeriod,
            warrantyType: item.warrantyType,
            defectNature: item.defectNature,
            outletDefect: item.outletDefect,
            outletKind: item.outletKind,
          }))}
        />
      </div>
    </div>
  );
}
