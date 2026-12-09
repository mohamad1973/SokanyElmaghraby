import "server-only";

import { getPrismaClient } from "@/lib/db";

let tableReady: Promise<void> | null = null;

export async function ensureNotificationDismissTable() {
  if (!tableReady) {
    tableReady = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`CsNotificationDismiss\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`agentId\` INT NOT NULL,
          \`kind\` VARCHAR(64) NOT NULL,
          \`refKey\` VARCHAR(128) NOT NULL,
          \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`CsNotificationDismiss_agent_kind_ref\` (\`agentId\`, \`kind\`, \`refKey\`),
          INDEX \`CsNotificationDismiss_agentId_idx\` (\`agentId\`)
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
      `);
    })().catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  await tableReady;
}

export async function listDismissedKeys(agentId: number) {
  const prisma = getPrismaClient();
  if (!prisma || !Number.isInteger(agentId) || agentId <= 0) return new Set<string>();
  await ensureNotificationDismissTable();
  const rows = await prisma.$queryRawUnsafe<Array<{ kind: string; refKey: string }>>(
    `SELECT \`kind\`, \`refKey\` FROM \`CsNotificationDismiss\` WHERE \`agentId\` = ?`,
    agentId,
  );
  return new Set(rows.map((row) => `${row.kind}:${row.refKey}`));
}

export function dismissKey(kind: string, refKey: string) {
  return `${kind}:${refKey}`;
}

export function isDismissed(set: Set<string>, kind: string, refKey: string) {
  return set.has(dismissKey(kind, refKey));
}

export async function dismissNotification(input: {
  agentId: number;
  kind: string;
  refKey: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, message: "قاعدة البيانات غير متصلة." };
  const agentId = Number(input.agentId);
  const kind = String(input.kind || "")
    .trim()
    .slice(0, 64);
  const refKey = String(input.refKey || "")
    .trim()
    .slice(0, 128);
  if (!Number.isInteger(agentId) || agentId <= 0) {
    return { ok: false as const, message: "المستخدم غير صالح." };
  }
  if (!kind || !refKey) {
    return { ok: false as const, message: "الإشعار ناقص." };
  }
  await ensureNotificationDismissTable();
  await prisma.$executeRawUnsafe(
    `INSERT INTO \`CsNotificationDismiss\` (\`agentId\`, \`kind\`, \`refKey\`, \`createdAt\`)
     VALUES (?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE \`createdAt\` = \`createdAt\``,
    agentId,
    kind,
    refKey,
  );
  return { ok: true as const };
}

export function scInboxDismissKind(kind: string) {
  if (kind === "exchange") return "sc_exchange";
  if (kind === "return") return "sc_return";
  return "sc_intake";
}
