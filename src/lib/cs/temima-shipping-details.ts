import "server-only";

import { getPrismaClient } from "@/lib/db";
import { ensureCsTables } from "@/lib/cs/agents";
import { TEMIMA_COMPANY } from "@/lib/cs/temima-settlement";
import { temimaShippingCountOf, temimaShippingFeeAmount } from "@/lib/cs/temima-shipping-fee";
import { temimaShippingCounts } from "@/lib/cs/temima-shipping-multiplier";

export type TemimaShippingDetails = {
  temimaShippingFee: number;
  temimaShippingCount: number;
  temimaShippingLarge: boolean;
  temimaShippingEditable: boolean;
  temimaShippingMonthClosed: boolean;
};

export async function temimaShippingDetails(ids: number[]) {
  const map = new Map<number, TemimaShippingDetails>();
  const prisma = getPrismaClient();
  const safe = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  for (const id of safe) {
    map.set(id, {
      temimaShippingFee: 75,
      temimaShippingCount: 1,
      temimaShippingLarge: false,
      temimaShippingEditable: false,
      temimaShippingMonthClosed: false,
    });
  }
  if (!prisma || !safe.length) return map;
  await ensureCsTables();

  const lines = await prisma.csCarrierWeekLine.findMany({
    where: {
      confirmationId: { in: safe },
      resolvesLineId: null,
      disposition: "collect",
      week: { carrierCompany: TEMIMA_COMPANY, carryKey: 0 },
    },
    select: { confirmationId: true, isLarge: true, week: { select: { monthId: true } } },
    orderBy: { id: "desc" },
  });
  const counts = await temimaShippingCounts(lines.map((line) => line.confirmationId));
  const seen = new Set<number>();
  for (const line of lines) {
    const id = line.confirmationId;
    if (!seen.has(id)) {
      seen.add(id);
      const count = temimaShippingCountOf(counts.get(id) || 1);
      const large = count === 1 && Boolean(line.isLarge);
      map.set(id, {
        temimaShippingFee: temimaShippingFeeAmount(large, count),
        temimaShippingCount: count,
        temimaShippingLarge: large,
        temimaShippingEditable: true,
        temimaShippingMonthClosed: false,
      });
    }
    if (line.week.monthId != null) {
      const details = map.get(id);
      if (details) details.temimaShippingMonthClosed = true;
    }
  }
  return map;
}
