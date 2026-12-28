import "server-only";

import { Prisma } from "@prisma/client";
import { getPrismaClient } from "@/lib/db";
import { temimaShippingCountOf } from "@/lib/cs/temima-shipping-fee";

type Db = NonNullable<ReturnType<typeof getPrismaClient>>;

export const TEMIMA_SHIPPING_MULTIPLIER_SQL = `
  CREATE TABLE IF NOT EXISTS \`CsTemimaShippingMultiplier\` (
    \`confirmationId\` INT NOT NULL,
    \`shippingCount\` INT NOT NULL DEFAULT 1,
    \`updatedByAgentId\` INT NULL,
    \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`confirmationId\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
`;

let ready: Promise<void> | null = null;

export async function ensureTemimaShippingMultiplierTable(db?: Db) {
  const prisma = db || getPrismaClient();
  if (!prisma) return;
  if (!ready) {
    ready = prisma
      .$executeRawUnsafe(TEMIMA_SHIPPING_MULTIPLIER_SQL)
      .then(() => undefined)
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  await ready;
}

export async function temimaShippingCounts(ids: number[]): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  const prisma = getPrismaClient();
  const safe = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!prisma || !safe.length) return map;
  await ensureTemimaShippingMultiplierTable(prisma);
  for (let i = 0; i < safe.length; i += 1000) {
    const chunk = safe.slice(i, i + 1000);
    const rows = await prisma.$queryRaw<Array<{ confirmationId: number; shippingCount: number }>>(
      Prisma.sql`SELECT confirmationId, shippingCount FROM CsTemimaShippingMultiplier WHERE confirmationId IN (${Prisma.join(chunk)})`,
    );
    for (const row of rows) {
      map.set(Number(row.confirmationId), temimaShippingCountOf(row.shippingCount));
    }
  }
  return map;
}
