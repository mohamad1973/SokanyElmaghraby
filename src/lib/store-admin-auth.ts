import "server-only";

import bcrypt from "bcryptjs";

import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp-link";

const CREDENTIAL_ID = "store-admin";

export function getStoreAdminEnvIdentity() {
  const username = (process.env.ADMIN_USERNAME || "mm").trim().toLowerCase();
  const email = (process.env.ADMIN_EMAIL || "admin@sokany-eg.com").trim().toLowerCase();
  const passwordMm = process.env.ADMIN_PASSWORD_MM || process.env.ADMIN_PASSWORD || "123456";
  const passwordEmail = process.env.ADMIN_PASSWORD || "admin123456";
  return { username, email, passwordMm, passwordEmail };
}

function loginMatchesIdentity(login: string, username: string, email: string) {
  const id = login.trim().toLowerCase();
  if (!id) return false;
  if (id === username) return true;
  if (email && id === email) return true;
  if (username === "mm" && (id === "mm@cs.local" || id === "mm@local")) return true;
  return false;
}

export function matchesStoreAdminEnvPassword(login: string, password: string) {
  const { username, email, passwordMm, passwordEmail } = getStoreAdminEnvIdentity();
  const id = login.trim().toLowerCase();
  if (!password) return false;
  if (id === username && password === passwordMm) return true;
  if (email && id === email && password === passwordEmail) return true;
  if (username === "mm" && (id === "mm@cs.local" || id === "mm@local") && password === passwordMm) {
    return true;
  }
  return false;
}

export async function getStoreAdminCredential() {
  if (!isDatabaseConfigured()) return null;
  const prisma = getPrismaClient();
  if (!prisma) return null;
  try {
    return await prisma.storeAdminCredential.findUnique({ where: { id: CREDENTIAL_ID } });
  } catch {
    return null;
  }
}

export async function verifyStoreAdminLogin(login: string, password: string): Promise<boolean> {
  const { username, email } = getStoreAdminEnvIdentity();
  if (!loginMatchesIdentity(login, username, email)) {
    return false;
  }

  const credential = await getStoreAdminCredential();
  if (credential?.passwordHash) {
    return bcrypt.compare(password, credential.passwordHash);
  }

  return matchesStoreAdminEnvPassword(login, password);
}

export async function changeStoreAdminPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const currentPassword = String(input.currentPassword || "");
  const newPassword = String(input.newPassword || "");

  if (newPassword.length < 8) {
    return { ok: false, message: "كلمة المرور الجديدة لازم 8 حروف على الأقل." };
  }

  if (!isDatabaseConfigured()) {
    return { ok: false, message: "DATABASE_URL غير مضبوط." };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, message: "تعذر الاتصال بقاعدة البيانات." };
  }

  const { username, email } = getStoreAdminEnvIdentity();
  const credential = await getStoreAdminCredential();

  let currentOk = false;
  if (credential?.passwordHash) {
    currentOk = await bcrypt.compare(currentPassword, credential.passwordHash);
  } else {
    currentOk =
      matchesStoreAdminEnvPassword(username, currentPassword) ||
      matchesStoreAdminEnvPassword(email, currentPassword);
  }

  if (!currentOk) {
    return { ok: false, message: "كلمة المرور الحالية غير صحيحة." };
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);

  try {
    await prisma.storeAdminCredential.upsert({
      where: { id: CREDENTIAL_ID },
      create: {
        id: CREDENTIAL_ID,
        username,
        email: email || null,
        passwordHash,
      },
      update: {
        username,
        email: email || null,
        passwordHash,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/does not exist|Unknown table|P2021|P2022/i.test(message)) {
      return {
        ok: false,
        message: "جدول باسورد الأدمن غير جاهز بعد. أعد نشر الموقع أو نفّذ ALTER ثم حاول مرة أخرى.",
      };
    }
    throw error;
  }

  return { ok: true };
}

export function getStoreAdminRecoveryPhone() {
  return String(process.env.ADMIN_RECOVERY_PHONE || "").trim();
}

export function phonesMatchForAdminRecovery(left: string, right: string) {
  const a = normalizeWhatsAppPhone(left);
  const b = normalizeWhatsAppPhone(right);
  return Boolean(a && b && a === b);
}

/** Set store-admin password without knowing the current one (OTP / emergency reset). */
export async function forceSetStoreAdminPassword(
  newPassword: string,
): Promise<{ ok: true; username: string } | { ok: false; message: string }> {
  const password = String(newPassword || "");
  if (password.length < 8) {
    return { ok: false, message: "كلمة المرور الجديدة لازم 8 حروف على الأقل." };
  }

  if (!isDatabaseConfigured()) {
    return { ok: false, message: "DATABASE_URL غير مضبوط." };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, message: "تعذر الاتصال بقاعدة البيانات." };
  }

  const { username, email } = getStoreAdminEnvIdentity();
  const passwordHash = await bcrypt.hash(password, 12);

  try {
    await prisma.storeAdminCredential.upsert({
      where: { id: CREDENTIAL_ID },
      create: {
        id: CREDENTIAL_ID,
        username,
        email: email || null,
        passwordHash,
      },
      update: {
        username,
        email: email || null,
        passwordHash,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/does not exist|Unknown table|P2021|P2022/i.test(message)) {
      return {
        ok: false,
        message: "جدول باسورد الأدمن غير جاهز بعد. أعد نشر الموقع أو نفّذ ALTER ثم حاول مرة أخرى.",
      };
    }
    throw error;
  }

  return { ok: true, username };
}
