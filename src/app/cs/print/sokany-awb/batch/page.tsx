import { redirect } from "next/navigation";

import { ensureCsSokanyWaybill, toSokanyPrintPayload } from "@/lib/cs/sokany-waybill";
import type { SokanyPrintPayload } from "@/lib/cs/sokany-waybill-types";
import { loadSokanyPackagePrint } from "@/lib/cs/waybill-packages";
import { getPrismaClient } from "@/lib/db";
import { requireCsSession } from "@/lib/session-guards";

import { SokanyAwbBatchStickers } from "../[id]/sticker";

type Props = { searchParams: Promise<{ items?: string }> };

function parseBatchItems(raw: string) {
  return String(raw || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [idPart, pkgPart] = part.split(":");
      const confirmationId = Number(idPart);
      const packageIndex = pkgPart ? Number(pkgPart) : null;
      if (!Number.isInteger(confirmationId) || confirmationId <= 0) return null;
      if (packageIndex != null && (!Number.isInteger(packageIndex) || packageIndex <= 0)) return null;
      return { confirmationId, packageIndex };
    })
    .filter((row): row is { confirmationId: number; packageIndex: number | null } => Boolean(row))
    .slice(0, 80);
}

export default async function SokanyAwbBatchPrintPage({ searchParams }: Props) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");

  const query = await searchParams;
  const requested = parseBatchItems(query.items || "");
  if (!requested.length) {
    return (
      <main dir="rtl" className="min-h-screen bg-white p-6 text-[#14213D]">
        <p className="text-lg font-extrabold">مفيش بوالص سوكاني في الدفعة.</p>
      </main>
    );
  }

  const prisma = getPrismaClient();
  const items: Array<{ confirmationId: number; payload: SokanyPrintPayload }> = [];
  const errors: string[] = [];

  for (const req of requested) {
    if (req.packageIndex) {
      const packed = await loadSokanyPackagePrint(req.confirmationId, req.packageIndex);
      if (!packed.ok) {
        errors.push(`#${req.confirmationId} جزء ${req.packageIndex}: ${packed.message}`);
        continue;
      }
      items.push({ confirmationId: req.confirmationId, payload: packed.payload });
      continue;
    }

    const result = await ensureCsSokanyWaybill(req.confirmationId);
    if (!result.ok) {
      errors.push(`#${req.confirmationId}: ${result.message}`);
      continue;
    }
    const row = await prisma?.csOrderConfirmation.findUnique({
      where: { id: req.confirmationId },
      select: { wooOrderNumber: true },
    });
    items.push({
      confirmationId: req.confirmationId,
      payload: toSokanyPrintPayload(result.waybill, result.carrier, row?.wooOrderNumber || ""),
    });
  }

  if (!items.length) {
    return (
      <main dir="rtl" className="min-h-screen bg-white p-6 text-[#14213D]">
        <p className="text-lg font-extrabold">تعذر تجهيز بوالص سوكاني للطباعة.</p>
        {errors.map((err) => (
          <p key={err} className="mt-1 text-sm font-bold">
            {err}
          </p>
        ))}
      </main>
    );
  }

  return <SokanyAwbBatchStickers items={items} />;
}
