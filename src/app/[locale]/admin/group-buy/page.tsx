import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { canAdminEditCore } from "@/lib/group-buy/admin-products";
import { campaignQtySnapshot } from "@/lib/group-buy/campaign-qty";
import { canApplyCampaignDecision } from "@/lib/group-buy/campaign-decision";
import {
  GB_APPROVAL_STATUS,
  GB_CAMPAIGN_OUTCOME,
  GB_ORDER_STATUS,
  GB_WALLET_WITHDRAWAL_STATUS,
} from "@/lib/group-buy/constants";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { ensureGbGradeWarrantyColumns } from "@/lib/group-buy/ensure-grade-warranty";
import { ensureGbListingColumns } from "@/lib/group-buy/ensure-listing-columns";
import { defectNatureLabel, gradeLabel, warrantyPeriodLabel, warrantyTypeLabel } from "@/lib/group-buy/grade-warranty";
import { flattenVendorMenuOptions, isCatalogListing, listingKindLabel } from "@/lib/group-buy/listing-kind";
import { ensureGbOrderShippingColumns } from "@/lib/group-buy/ensure-order-shipping";
import { readProductContent } from "@/lib/group-buy/product-content";
import { getHeaderMenu } from "@/lib/menu";

import { AdminDepositOrders } from "./admin-deposit-orders";
import { AdminGroupBuyActions, AdminVendorPendingActions } from "./admin-group-buy-actions";
import { AdminOutletLotFields } from "./admin-outlet-lot-fields";
import { AdminCreateProduct, AdminEditProduct } from "./admin-product-editor";
import { AdminWalletWithdrawals } from "./admin-wallet-withdrawals";

export default async function AdminGroupBuyPage({
  searchParams,
}: {
  searchParams: Promise<{ vendor?: string }>;
}) {
  const query = await searchParams;
  const selectedVendorId = String(query.vendor || "").trim();
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "admin") {
    redirect("/admin/login");
  }

  if (!isDatabaseConfigured()) {
    return (
      <div className="rounded-2xl bg-amber-50 p-6 text-sm text-amber-900">
        عيّن DATABASE_URL واستورد final/database/group-buy-schema.sql
      </div>
    );
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return <p>تعذر الاتصال بقاعدة البيانات.</p>;
  }

  try {
    await ensureGbOrderShippingColumns();
    await ensureBuyerWalletSchema();
    await ensureGbGradeWarrantyColumns();
    await ensureGbListingColumns();
  } catch {
    // columns may already exist; list query below will surface hard errors
  }

  const [vendors, submissions, pendingDeposits, pendingWithdrawals, vendorChoices, headerMenu] = await Promise.all([
    prisma.gbVendorProfile.findMany({
      where: { status: GB_APPROVAL_STATUS.PENDING },
      include: { user: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.gbProductSubmission.findMany({
      where: selectedVendorId ? { vendorId: selectedVendorId } : undefined,
      include: {
        vendor: { include: { vendorProfile: true } },
        _count: { select: { groupBuyOrders: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 80,
    }),
    prisma.gbGroupBuyOrder.findMany({
      where: { status: GB_ORDER_STATUS.PENDING_PAYMENT },
      include: {
        buyer: true,
        submission: { select: { productName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.gbWalletWithdrawal.findMany({
      where: { status: GB_WALLET_WITHDRAWAL_STATUS.PENDING },
      include: { user: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.gbUser.findMany({
      where: { productSubmissions: { some: {} } },
      include: { vendorProfile: true },
      orderBy: { username: "asc" },
      take: 200,
    }),
    getHeaderMenu().catch(() => []),
  ]);
  const menuOptions = flattenVendorMenuOptions(headerMenu);

  return (
    <div className="space-y-8" dir="rtl">
      <div>
        <h1 className="text-2xl font-bold">فيندور والشراء الجماعي</h1>
        <p className="mt-2 text-sm text-zinc-600">
          موافقة المنتج العادي تظهره على توليانو فقط، بدون نشره على sokany-eg.com. عروض الشراء الجماعي تبقى على مسارها الحالي. عند انتهاء المدة: تمديد / تنفيذ / إلغاء.
        </p>
      </div>

      <AdminCreateProduct menuOptions={menuOptions} />

      <AdminWalletWithdrawals
        rows={pendingWithdrawals.map((row) => ({
          id: row.id,
          amount: row.amount,
          method: row.method,
          destination: row.destination,
          createdAt: row.createdAt.toISOString(),
          buyerName: row.user.displayName || row.user.username,
          buyerPhone: row.user.phone,
        }))}
      />

      <AdminDepositOrders
        orders={pendingDeposits.map((order) => ({
          id: order.id,
          quantity: order.quantity,
          depositAmount: order.depositAmount,
          codAmount: order.codAmount,
          orderNote: order.orderNote,
          createdAt: order.createdAt.toISOString(),
          productName: order.submission.productName,
          buyerPhone: order.buyer.phone,
          buyerUsername: order.buyer.username,
          customerName: order.customerName,
          phone: order.phone,
          governorate: order.governorate,
          area: order.area,
          address: order.address,
          customerNote: order.customerNote,
        }))}
      />

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">فيندور بانتظار الموافقة ({vendors.length})</h2>
        <ul className="mt-4 space-y-3 text-sm">
          {vendors.length === 0 ? <li className="text-zinc-500">لا يوجد.</li> : null}
          {vendors.map((vendor) => (
            <li key={vendor.id} className="rounded-xl border border-black/5 p-3">
              <p className="font-bold">{vendor.companyName}</p>
              <p className="text-zinc-600">
                {vendor.contactName} — {vendor.phone} — @{vendor.user.username}
              </p>
              <AdminVendorPendingActions id={vendor.id} />
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-bold">عروض المنتجات</h2>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-xs font-bold">
              <span>عرض أصناف فيندور</span>
              <select
                name="vendor"
                defaultValue={selectedVendorId}
                className="block min-w-52 rounded-md border border-black/10 px-2 py-1.5 text-sm"
              >
                <option value="">الكل</option>
                {vendorChoices.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.vendorProfile?.companyName || vendor.username}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="rounded-md bg-zinc-900 px-3 py-2 text-xs font-bold text-white"
            >
              عرض
            </button>
          </form>
        </div>
        <div className="mt-4 space-y-4">
          {submissions.length === 0 ? (
            <p className="text-sm text-zinc-500">لا توجد أصناف لهذا الاختيار.</p>
          ) : null}
          {submissions.map((item) => {
            const catalog = isCatalogListing(item.listingKind);
            const canDecide =
              !catalog &&
              canApplyCampaignDecision(item.campaignOutcome, item.campaignEndsAt);
            const content = readProductContent(item);
            const extraImages = [
              ...content.gallery,
              ...content.descriptionBlocks.flatMap((block) => (block.type === "image" ? [block.url] : [])),
            ];
            return (
              <div key={item.id} className="rounded-xl border border-black/5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 gap-3">
                    {item.productImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.productImageUrl}
                        alt={item.productName}
                        className="h-20 w-20 shrink-0 rounded-lg object-cover ring-1 ring-black/10"
                      />
                    ) : (
                      <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-[10px] text-zinc-500">
                        بلا صورة
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-bold">{item.productName}</p>
                      <p className="text-xs text-zinc-500">
                        {item.vendor.vendorProfile?.companyName ?? item.vendor.username} —{" "}
                        {listingKindLabel(item.listingKind)} — {item.status}
                        {catalog ? "" : ` — ${item.campaignOutcome}`}
                        {item.wooProductId ? ` — Woo #${item.wooProductId}` : ""}
                        {item.wooSyncStatus !== "none" ? ` (${item.wooSyncStatus})` : ""}
                      </p>
                      {item.menuCategoryTitle || item.productType ? (
                        <p className="mt-1 text-xs text-zinc-600">
                          التصنيف: {item.menuCategoryTitle || item.productType}
                        </p>
                      ) : null}
                      {item.productDescription ? (
                        <p className="mt-1 text-xs text-zinc-600">{item.productDescription}</p>
                      ) : null}
                      {extraImages.length ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {extraImages.map((url, index) => (
                            <a key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={url}
                                alt={index < content.gallery.length ? "صورة جاليري" : "صورة في الوصف"}
                                title={index < content.gallery.length ? "صورة جاليري" : "صورة في الوصف"}
                                loading="lazy"
                                className={`h-12 w-12 rounded-md object-cover ring-1 ${
                                  index < content.gallery.length ? "ring-black/10" : "ring-2 ring-sky-400"
                                }`}
                              />
                            </a>
                          ))}
                        </div>
                      ) : null}
                      {content.specs.length ? (
                        <p className="mt-2 text-xs leading-6 text-zinc-700">
                          {content.specs.map((spec) => `${spec.label}: ${spec.value}`).join(" | ")}
                        </p>
                      ) : null}
                      {catalog && item.storeSlug && item.publishedOnStore && !item.adminHidden ? (
                        <a
                          href={`/product/${encodeURIComponent(item.storeSlug)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block text-xs font-bold text-zinc-700 underline"
                        >
                          فتح صفحة الصنف
                        </a>
                      ) : null}
                      <p className="mt-1 text-sm">
                        كمية {item.suggestedQuantity}
                        {catalog
                          ? ` | سعر البيع ${item.suggestedRetailPrice ?? "-"}`
                          : (() => {
                            const qty = campaignQtySnapshot(item);
                            return ` | تجزئة ${item.suggestedRetailPrice ?? "-"} | جماعي ${item.suggestedGroupPrice ?? "-"} | وهمي ${qty.fakeReserved} | حقيقي محجوز ${qty.realReserved} | متبقي حقيقي ${qty.remaining}`;
                          })()}
                      </p>
                      {item.adminNote ? (
                        <p className="mt-1 text-xs font-bold text-amber-800">ملاحظة: {item.adminNote}</p>
                      ) : null}
                      {!catalog && item.campaignOutcome === GB_CAMPAIGN_OUTCOME.AWAITING_DECISION ? (
                        <p className="mt-1 text-xs font-bold text-amber-700">
                          انتهت المدة — بانتظار قرار
                        </p>
                      ) : null}
                      <p className="mt-1 text-xs font-bold text-zinc-700">
                        {gradeLabel(item)}
                        {warrantyPeriodLabel(item) ? ` — ضمان ${warrantyPeriodLabel(item)}` : ""}
                        {warrantyTypeLabel(item.warrantyType) ? ` — نوع الضمان: ${warrantyTypeLabel(item.warrantyType)}` : ""}
                      </p>
                      {item.defectNature || item.outletDefect || item.isOutletLot ? (
                        <p className="mt-1 text-xs font-bold text-amber-900">
                          عيب الفيندور: {defectNatureLabel(item.defectNature) || "فرز تاني"}
                          {item.outletDefect ? ` — ${item.outletDefect}` : " — لم يُكتب وصف العيب"}
                        </p>
                      ) : null}
                      {item.adminHidden ? (
                        <p className="mt-1 text-xs font-bold text-red-700">ملغي ومخفي من الموقع</p>
                      ) : null}
                    </div>
                  </div>
                  <AdminGroupBuyActions
                    id={item.id}
                    canApprove={
                      item.status === GB_APPROVAL_STATUS.PENDING ||
                      item.status === GB_APPROVAL_STATUS.NEEDS_REVISION
                    }
                    canDecide={canDecide}
                    canHide={item.publishedOnStore && !item.adminHidden}
                    publishedOnStore={item.publishedOnStore}
                    orderCount={item._count.groupBuyOrders}
                    reservedQuantity={item.reservedQuantity}
                    isCatalog={catalog}
                  />
                </div>
                <AdminEditProduct
                  menuOptions={catalog ? menuOptions : []}
                  product={{
                    id: item.id,
                    listingKind: catalog ? "CATALOG" : "GROUP_BUY",
                    productName: item.productName,
                    productType: item.productType,
                    productImageUrl: item.productImageUrl,
                    suggestedQuantity: item.suggestedQuantity,
                    suggestedRetailPrice: item.suggestedRetailPrice,
                    suggestedGroupPrice: item.suggestedGroupPrice,
                    fakeReservedQuantity: item.fakeReservedQuantity,
                    menuCategoryId: item.menuCategoryId,
                    menuCategorySlug: item.menuCategorySlug,
                    menuCategoryTitle: item.menuCategoryTitle,
                    productDescription: item.productDescription,
                    galleryJson: item.galleryJson,
                    descriptionHtml: item.descriptionHtml,
                    specsJson: item.specsJson,
                    canEditCore: canAdminEditCore(item, item._count.groupBuyOrders),
                  }}
                />
                <AdminOutletLotFields
                  id={item.id}
                  productCondition={item.productCondition}
                  outletKind={item.outletKind}
                  isOutletLot={item.isOutletLot}
                  warrantyPeriod={item.warrantyPeriod}
                  warrantyType={item.warrantyType}
                  warrantyMonths={item.warrantyMonths}
                  defectNature={item.defectNature}
                  outletDefect={item.outletDefect}
                  maxQtyPerOrder={item.maxQtyPerOrder}
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
