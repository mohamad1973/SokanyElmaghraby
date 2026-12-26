import "server-only";

import { getPrismaClient } from "./db";

export type CustomMenuItemRecord = {
  id: number;
  displayId: number;
  title: string;
  href: string;
  parentId: number;
  sortOrder: number;
  iconUrl: string | null;
};

export function toCustomDisplayId(id: number) {
  return -Math.abs(id);
}

export function fromCustomDisplayId(displayId: number) {
  return Math.abs(displayId);
}

export function isCustomMenuId(id: number) {
  return Number.isInteger(id) && id < 0;
}

export function normalizeMenuHref(value?: string | null) {
  const href = String(value || "").trim();
  if (!href) {
    return "";
  }
  if (/^https?:\/\//i.test(href) || href.startsWith("mailto:") || href.startsWith("tel:")) {
    return href;
  }
  return href.startsWith("/") ? href : `/${href}`;
}

export function isExternalMenuHref(href: string) {
  return /^https?:\/\//i.test(href) || href.startsWith("mailto:") || href.startsWith("tel:");
}

async function ensureCustomMenuTable(prisma: NonNullable<ReturnType<typeof getPrismaClient>>) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`StoreCustomMenuItem\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`title\` VARCHAR(191) NOT NULL,
      \`href\` VARCHAR(500) NULL,
      \`parentId\` INT NOT NULL DEFAULT 0,
      \`sortOrder\` INT NOT NULL DEFAULT 0,
      \`iconUrl\` VARCHAR(500) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      INDEX \`StoreCustomMenuItem_parentId_idx\`(\`parentId\`),
      INDEX \`StoreCustomMenuItem_sortOrder_idx\`(\`sortOrder\`),
      PRIMARY KEY (\`id\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
}

function mapRow(row: {
  id: number;
  title: string;
  href: string | null;
  parentId: number;
  sortOrder: number;
  iconUrl: string | null;
}): CustomMenuItemRecord {
  return {
    id: row.id,
    displayId: toCustomDisplayId(row.id),
    title: row.title,
    href: normalizeMenuHref(row.href),
    parentId: row.parentId ?? 0,
    sortOrder: row.sortOrder ?? 0,
    iconUrl: row.iconUrl ?? null,
  };
}

export async function listCustomMenuItems(): Promise<CustomMenuItemRecord[]> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return [];
  }

  await ensureCustomMenuTable(prisma);
  const rows = await prisma.storeCustomMenuItem.findMany({
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  return rows.map(mapRow);
}

export async function createCustomMenuItem(input: {
  title: string;
  href?: string | null;
  parentId?: number;
  sortOrder?: number;
  iconUrl?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const title = input.title.trim();
  if (!title) {
    throw new Error("اكتب اسم المنيو.");
  }

  await ensureCustomMenuTable(prisma);
  const siblings = await prisma.storeCustomMenuItem.findMany({
    where: { parentId: input.parentId ?? 0 },
    select: { sortOrder: true },
  });
  const nextSort =
    typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder)
      ? Math.floor(input.sortOrder)
      : (siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0) || 0) + 10;

  const created = await prisma.storeCustomMenuItem.create({
    data: {
      title,
      href: normalizeMenuHref(input.href) || null,
      parentId: Number.isInteger(input.parentId) ? Number(input.parentId) : 0,
      sortOrder: nextSort,
      iconUrl: input.iconUrl?.trim() || null,
    },
  });

  return mapRow(created);
}

export async function updateCustomMenuItem(
  displayId: number,
  input: {
    title?: string;
    href?: string | null;
    parentId?: number;
    sortOrder?: number;
    iconUrl?: string | null;
    clearIcon?: boolean;
  },
) {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("DATABASE_URL is not configured.");
  }
  if (!isCustomMenuId(displayId)) {
    throw new Error("عنصر المنيو غير موجود.");
  }

  await ensureCustomMenuTable(prisma);
  const id = fromCustomDisplayId(displayId);
  const existing = await prisma.storeCustomMenuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new Error("عنصر المنيو غير موجود.");
  }

  const title = typeof input.title === "string" ? input.title.trim() : existing.title;
  if (!title) {
    throw new Error("اكتب اسم المنيو.");
  }

  let iconUrl = existing.iconUrl;
  if (input.clearIcon) {
    iconUrl = null;
  } else if (typeof input.iconUrl === "string") {
    iconUrl = input.iconUrl.trim() || null;
  }

  const updated = await prisma.storeCustomMenuItem.update({
    where: { id },
    data: {
      title,
      href: input.href === undefined ? existing.href : normalizeMenuHref(input.href) || null,
      parentId: typeof input.parentId === "number" && Number.isInteger(input.parentId) ? input.parentId : existing.parentId,
      sortOrder:
        typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder)
          ? Math.floor(input.sortOrder)
          : existing.sortOrder,
      iconUrl,
    },
  });

  return mapRow(updated);
}

export async function deleteCustomMenuItem(displayId: number) {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("DATABASE_URL is not configured.");
  }
  if (!isCustomMenuId(displayId)) {
    throw new Error("عنصر المنيو غير موجود.");
  }

  await ensureCustomMenuTable(prisma);
  const id = fromCustomDisplayId(displayId);
  const existing = await prisma.storeCustomMenuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new Error("عنصر المنيو غير موجود.");
  }

  const fallbackParent = existing.parentId ?? 0;

  await prisma.storeCustomMenuItem.updateMany({
    where: { parentId: displayId },
    data: { parentId: fallbackParent },
  });

  await prisma.categoryMenuSelection.updateMany({
    where: { parentOverride: displayId },
    data: { parentOverride: fallbackParent },
  });

  await prisma.storeCustomMenuItem.delete({ where: { id } });
  return { ok: true as const, parentId: fallbackParent };
}
