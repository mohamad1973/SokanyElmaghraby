import "server-only";

import { createHmac, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

import { rememberAdminPassword } from "@/lib/customer-password-vault";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_APPROVAL_STATUS, GB_ROLES } from "@/lib/group-buy/constants";

import { getNextAuthSecret } from "@/lib/runtime-security";

const sessionSecret = getNextAuthSecret();
const vendorSessionCookie = "tooliano_vendor_session";

export type VendorSession = {
  userId: string;
  username: string;
  role: string;
  companyName?: string | null;
  vendorStatus?: string | null;
};

function base64Url(value: string) {
  return Buffer.from(value).toString("base64url");
}

function signPayload(payload: string) {
  return createHmac("sha256", sessionSecret).update(payload).digest("base64url");
}

function createSessionToken(session: VendorSession) {
  const payload = base64Url(JSON.stringify(session));
  return `${payload}.${signPayload(payload)}`;
}

function verifySessionToken(token?: string): VendorSession | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;

  const expected = signPayload(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as VendorSession;
  } catch {
    return null;
  }
}

export async function setVendorSession(session: VendorSession) {
  const cookieStore = await cookies();
  cookieStore.set(vendorSessionCookie, createSessionToken(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearVendorSession() {
  const cookieStore = await cookies();
  cookieStore.delete(vendorSessionCookie);
}

export async function getVendorSession() {
  const cookieStore = await cookies();
  return verifySessionToken(cookieStore.get(vendorSessionCookie)?.value);
}

export async function requireVendorSession() {
  const session = await getVendorSession();
  if (!session?.userId) return null;
  return session;
}

export async function findVendorByPhone(phone: string) {
  if (!isDatabaseConfigured()) {
    throw new Error("قاعدة البيانات غير مضبوطة.");
  }
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("تعذر الاتصال بقاعدة البيانات.");
  }

  const digits = String(phone || "").replace(/\D/g, "");
  const normalized =
    digits.startsWith("20") && digits.length >= 12
      ? `0${digits.slice(2)}`
      : digits.length === 10 && digits.startsWith("1")
        ? `0${digits}`
        : digits;

  if (!/^01\d{9}$/.test(normalized)) {
    return null;
  }

  const profiles = await prisma.gbVendorProfile.findMany({
    include: { user: true },
    take: 500,
  });
  const profile = profiles.find((row) => {
    const stored = String(row.phone || "").replace(/\D/g, "");
    const storedNormalized =
      stored.startsWith("20") && stored.length >= 12
        ? `0${stored.slice(2)}`
        : stored.length === 10 && stored.startsWith("1")
          ? `0${stored}`
          : stored;
    return storedNormalized === normalized;
  });

  if (!profile?.user || profile.user.role !== GB_ROLES.VENDOR) {
    return null;
  }

  return profile;
}

export async function loginVendorByPhone(phone: string) {
  const profile = await findVendorByPhone(phone);
  if (!profile?.user) {
    throw new Error("لا يوجد حساب تاجر بهذا الرقم.");
  }
  if (profile.user.disabled) {
    throw new Error("هذا الحساب معطّل. تواصل مع الإدارة.");
  }

  return {
    userId: profile.user.id,
    username: profile.user.username,
    role: profile.user.role,
    companyName: profile.companyName ?? null,
    vendorStatus: profile.status ?? null,
  } satisfies VendorSession;
}

export async function resetVendorPasswordByPhone(phone: string, password: string) {
  if (password.length < 8) {
    throw new Error("كلمة المرور يجب ألا تقل عن 8 أحرف.");
  }
  const profile = await findVendorByPhone(phone);
  if (!profile?.user) {
    throw new Error("لا يوجد حساب تاجر بهذا الرقم.");
  }
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("تعذر الاتصال بقاعدة البيانات.");
  }
  await prisma.gbUser.update({
    where: { id: profile.user.id },
    data: { passwordHash: await bcrypt.hash(password, 10) },
  });
  await rememberAdminPassword("gb", profile.user.id, password);
  return loginVendorByPhone(phone);
}

export async function loginVendorWithCredentials(input: { username: string; password: string }) {
  if (!isDatabaseConfigured()) {
    throw new Error("قاعدة البيانات غير مضبوطة.");
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("تعذر الاتصال بقاعدة البيانات.");
  }

  const username = input.username.trim();
  if (!username || !input.password) {
    throw new Error("اسم المستخدم وكلمة المرور مطلوبان.");
  }

  const user = await prisma.gbUser.findUnique({
    where: { username },
    include: { vendorProfile: true },
  });

  if (!user || user.role !== GB_ROLES.VENDOR) {
    throw new Error("بيانات الدخول غير صحيحة أو الحساب ليس تاجراً.");
  }

  if (user.disabled) {
    throw new Error("هذا الحساب معطّل. تواصل مع الإدارة.");
  }

  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    throw new Error("بيانات الدخول غير صحيحة.");
  }

  return {
    userId: user.id,
    username: user.username,
    role: user.role,
    companyName: user.vendorProfile?.companyName ?? null,
    vendorStatus: user.vendorProfile?.status ?? null,
  } satisfies VendorSession;
}

export function isVendorApproved(status?: string | null) {
  return status === GB_APPROVAL_STATUS.APPROVED;
}
