import "server-only";

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";

import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { getNextAuthSecret } from "@/lib/runtime-security";

let ensurePromise: Promise<void> | null = null;

function vaultKey() {
  return scryptSync(getNextAuthSecret(), "store-customer-password-vault", 32);
}

function normalizeVaultPhone(phone?: string | null) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length >= 12) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) digits = `0${digits}`;
  return /^01\d{9}$/.test(digits) ? digits : "";
}

function encryptPassword(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", vaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

function decryptPassword(payload: string) {
  const buffer = Buffer.from(payload, "base64");
  if (buffer.length < 29) {
    throw new Error("نسخة الباسورد غير صالحة.");
  }
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const data = buffer.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", vaultKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export async function ensureStoreCustomerPasswordVault() {
  if (!isDatabaseConfigured()) return;
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`StoreCustomerPasswordVault\` (
          \`wooCustomerId\` INT NOT NULL,
          \`phone\` VARCHAR(32) NULL,
          \`email\` VARCHAR(191) NULL,
          \`passwordEncrypted\` TEXT NOT NULL,
          \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          \`updatedAt\` DATETIME(3) NOT NULL,
          PRIMARY KEY (\`wooCustomerId\`),
          INDEX \`StoreCustomerPasswordVault_phone_idx\` (\`phone\`)
        )
      `);
    })().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }
  await ensurePromise;
}

export async function rememberStoreCustomerPassword(input: {
  customerId: number;
  password: string;
  phone?: string | null;
  email?: string | null;
}) {
  if (!input.customerId || !input.password) return;
  try {
    await ensureStoreCustomerPasswordVault();
    const prisma = getPrismaClient();
    if (!prisma) return;
    const passwordEncrypted = encryptPassword(input.password);
    const phone = normalizeVaultPhone(input.phone) || null;
    await prisma.storeCustomerPasswordVault.upsert({
      where: { wooCustomerId: input.customerId },
      create: {
        wooCustomerId: input.customerId,
        phone,
        email: input.email || null,
        passwordEncrypted,
      },
      update: {
        phone,
        email: input.email || null,
        passwordEncrypted,
      },
    });
  } catch {
    // Login/reset must still succeed if the admin copy cannot be stored.
  }
}

export async function getKnownStoreCustomerPasswords(customerIds: number[]) {
  const passwords = new Map<number, string>();
  const ids = [...new Set(customerIds.filter((id) => Number.isFinite(id) && id > 0))];
  if (ids.length === 0) return passwords;

  try {
    await ensureStoreCustomerPasswordVault();
    const prisma = getPrismaClient();
    if (!prisma) return passwords;
    const rows = await prisma.storeCustomerPasswordVault.findMany({
      where: { wooCustomerId: { in: ids } },
    });
    for (const row of rows) {
      try {
        passwords.set(row.wooCustomerId, decryptPassword(row.passwordEncrypted));
      } catch {
        // Skip rows that cannot be decrypted with the current secret.
      }
    }
  } catch {
    return passwords;
  }

  return passwords;
}

let adminVaultPromise: Promise<void> | null = null;

export async function ensureAdminPasswordVault() {
  if (!isDatabaseConfigured()) return;
  if (!adminVaultPromise) {
    adminVaultPromise = (async () => {
      const prisma = getPrismaClient();
      if (!prisma) return;
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`AdminVisiblePassword\` (
          \`kind\` VARCHAR(16) NOT NULL,
          \`accountId\` VARCHAR(191) NOT NULL,
          \`passwordEncrypted\` TEXT NOT NULL,
          \`updatedAt\` DATETIME(3) NOT NULL,
          PRIMARY KEY (\`kind\`, \`accountId\`)
        )
      `);
    })().catch((error) => {
      adminVaultPromise = null;
      throw error;
    });
  }
  await adminVaultPromise;
}

export async function rememberAdminPassword(kind: "gb" | "driver", accountId: string | number, password: string) {
  if (!accountId || !password) return;
  try {
    await ensureAdminPasswordVault();
    const prisma = getPrismaClient();
    if (!prisma) return;
    const passwordEncrypted = encryptPassword(password);
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`AdminVisiblePassword\` (\`kind\`, \`accountId\`, \`passwordEncrypted\`, \`updatedAt\`)
       VALUES (?, ?, ?, NOW(3))
       ON DUPLICATE KEY UPDATE \`passwordEncrypted\` = VALUES(\`passwordEncrypted\`), \`updatedAt\` = NOW(3)`,
      kind,
      String(accountId),
      passwordEncrypted,
    );
  } catch {
    // Password changes must still succeed if the admin copy cannot be stored.
  }
}

export async function getAdminPasswords(kind: "gb" | "driver", accountIds: Array<string | number>) {
  const passwords = new Map<string, string>();
  const ids = [...new Set(accountIds.map((id) => String(id)).filter(Boolean))];
  if (ids.length === 0) return passwords;

  try {
    await ensureAdminPasswordVault();
    const prisma = getPrismaClient();
    if (!prisma) return passwords;
    const placeholders = ids.map(() => "?").join(",");
    const rows = await prisma.$queryRawUnsafe<Array<{ accountId: string; passwordEncrypted: string }>>(
      `SELECT \`accountId\`, \`passwordEncrypted\` FROM \`AdminVisiblePassword\`
       WHERE \`kind\` = ? AND \`accountId\` IN (${placeholders})`,
      kind,
      ...ids,
    );
    for (const row of rows) {
      try {
        passwords.set(String(row.accountId), decryptPassword(row.passwordEncrypted));
      } catch {
        // Skip rows that cannot be decrypted with the current secret.
      }
    }
  } catch {
    return passwords;
  }

  return passwords;
}

export async function getKnownStoreCustomerPasswordsByPhone(phones: string[]) {
  const passwords = new Map<string, string>();
  const normalized = [...new Set(phones.map((phone) => normalizeVaultPhone(phone)).filter(Boolean))];
  if (normalized.length === 0) return passwords;

  try {
    await ensureStoreCustomerPasswordVault();
    const prisma = getPrismaClient();
    if (!prisma) return passwords;
    const rows = await prisma.storeCustomerPasswordVault.findMany({
      where: { phone: { in: normalized } },
    });
    for (const row of rows) {
      if (!row.phone) continue;
      try {
        passwords.set(row.phone, decryptPassword(row.passwordEncrypted));
      } catch {
        // Skip rows that cannot be decrypted with the current secret.
      }
    }
  } catch {
    return passwords;
  }

  return passwords;
}
