import "server-only";

import { listWaybillPackages } from "@/lib/cs/waybill-packages";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";
import { getPrismaClient } from "@/lib/db";

export type BulkPrintSokanyItem = {
  confirmationId: number;
  packageIndex: number | null;
  wooOrderNumber: string;
};

export type BulkPrintBostaItem = {
  confirmationId: number;
  tracking: string;
  wooOrderNumber: string;
};

export type BulkPrintSkipped = {
  confirmationId: number;
  wooOrderNumber: string;
  reason: string;
};

export async function resolveBulkWaybillPrint(confirmationIds: number[]) {
  const prisma = getPrismaClient();
  const ids = [...new Set(confirmationIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(
    0,
    100,
  );
  if (!prisma || !ids.length) {
    return {
      sokany: [] as BulkPrintSokanyItem[],
      bosta: [] as BulkPrintBostaItem[],
      skipped: [] as BulkPrintSkipped[],
    };
  }

  const rows = await prisma.csOrderConfirmation.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      wooOrderNumber: true,
      shippingCompany: true,
      trackingNumber: true,
    },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));

  const sokany: BulkPrintSokanyItem[] = [];
  const bosta: BulkPrintBostaItem[] = [];
  const skipped: BulkPrintSkipped[] = [];
  const seenBosta = new Set<string>();

  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      skipped.push({ confirmationId: id, wooOrderNumber: String(id), reason: "الأوردر غير موجود." });
      continue;
    }
    const woo = String(row.wooOrderNumber || id);
    const shipping = String(row.shippingCompany || "").trim();
    if (!shipping) {
      skipped.push({ confirmationId: id, wooOrderNumber: woo, reason: "مفيش شركة شحن." });
      continue;
    }

    const packages = await listWaybillPackages(id);
    if (packages.length >= 2) {
      let any = false;
      const sokanyDesk = usesSokanyWaybillPrint(shipping);
      for (const pkg of packages) {
        if (sokanyDesk || pkg.provider === "sokany") {
          sokany.push({ confirmationId: id, packageIndex: pkg.packageIndex, wooOrderNumber: woo });
          any = true;
          continue;
        }
        const tracking = String(pkg.tracking || "").trim();
        if (!tracking || tracking.startsWith("WB-")) {
          skipped.push({
            confirmationId: id,
            wooOrderNumber: woo,
            reason: `جزء ${pkg.packageIndex}: بوليصة بوسطة لسه متتعملتش.`,
          });
          continue;
        }
        if (!seenBosta.has(tracking)) {
          seenBosta.add(tracking);
          bosta.push({ confirmationId: id, tracking, wooOrderNumber: woo });
        }
        any = true;
      }
      if (!any) {
        skipped.push({ confirmationId: id, wooOrderNumber: woo, reason: "مفيش بوليصة جاهزة للطباعة." });
      }
      continue;
    }

    if (usesSokanyWaybillPrint(shipping)) {
      sokany.push({ confirmationId: id, packageIndex: null, wooOrderNumber: woo });
      continue;
    }

    const tracking = String(row.trackingNumber || "").trim();
    if (!tracking) {
      skipped.push({ confirmationId: id, wooOrderNumber: woo, reason: "مفيش تراك بوسطة." });
      continue;
    }
    if (!seenBosta.has(tracking)) {
      seenBosta.add(tracking);
      bosta.push({ confirmationId: id, tracking, wooOrderNumber: woo });
    }
  }

  return { sokany, bosta, skipped };
}

export async function markWaybillsPrinted(confirmationIds: number[]) {
  const prisma = getPrismaClient();
  const ids = [...new Set(confirmationIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!prisma || !ids.length) return { ok: false as const, message: "لا يوجد أوردرات." };
  await prisma.csOrderConfirmation.updateMany({
    where: { id: { in: ids } },
    data: { waybillPrinted: true } as never,
  });
  return { ok: true as const, count: ids.length };
}
