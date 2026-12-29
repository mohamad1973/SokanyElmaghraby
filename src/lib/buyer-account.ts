import "server-only";

import { createHmac, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { buyerUsernameForPhone, isValidBuyerPhone, normalizeBuyerPhone } from "@/lib/group-buy/buyer-phone";
import { GB_ROLES } from "@/lib/group-buy/constants";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { getNextAuthSecret } from "@/lib/runtime-security";

const sessionSecret = getNextAuthSecret();
const buyerSessionCookie = "tooliano_buyer_session";

export type BuyerSession = {
  userId: string;
  username: string;
  phone: string;
  displayName: string;
  role: string;
};

function base64Url(value: string) {
  return Buffer.from(value).toString("base64url");
}

function signPayload(payload: string) {
  return createHmac("sha256", sessionSecret).update(payload).digest("base64url");
}

function createSessionToken(session: BuyerSession) {
  const payload = base64Url(JSON.stringify(session));
  return `${payload}.${signPayload(payload)}`;
}

function verifySessionToken(token?: string): BuyerSession | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;

  const expected = signPayload(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as BuyerSession;
  } catch {
    return null;
  }
}

export async function setBuyerSession(session: BuyerSession) {
  const cookieStore = await cookies();
  cookieStore.set(buyerSessionCookie, createSessionToken(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearBuyerSession() {
  const cookieStore = await cookies();
  cookieStore.delete(buyerSessionCookie);
}

export async function getBuyerSession() {
  const cookieStore = await cookies();
  return verifySessionToken(cookieStore.get(buyerSessionCookie)?.value);
}

export async function upsertBuyerAccount(input: { phone: string; displayName?: string }) {
  if (!isDatabaseConfigured()) {
    throw new Error("قاعدة البيانات غير مضبوطة.");
  }
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("تعذر الاتصال بقاعدة البيانات.");
  }

  await ensureBuyerWalletSchema();

  const phone = normalizeBuyerPhone(input.phone);
  if (!isValidBuyerPhone(phone)) {
    throw new Error("رقم الموبايل غير صحيح.");
  }

  const username = buyerUsernameForPhone(phone);
  const displayName = String(input.displayName || "").trim();

  let buyer = await prisma.gbUser.findFirst({
    where: {
      role: GB_ROLES.BUYER,
      OR: [{ username }, { phone }],
    },
  });

  if (!buyer) {
    const defaultPassword = `${phone.slice(-6)}_buyer`;
    buyer = await prisma.gbUser.create({
      data: {
        username,
        passwordHash: await bcrypt.hash(defaultPassword, 10),
        role: GB_ROLES.BUYER,
        phone,
        displayName: displayName || null,
      },
    });
    const { rememberAdminPassword } = await import("@/lib/customer-password-vault");
    await rememberAdminPassword("gb", buyer.id, defaultPassword);
  } else {
    buyer = await prisma.gbUser.update({
      where: { id: buyer.id },
      data: {
        phone,
        username: buyer.username.startsWith("buyer_") ? username : buyer.username,
        displayName: displayName || buyer.displayName,
      },
    });
  }

  await prisma.gbWallet.upsert({
    where: { userId: buyer.id },
    create: { userId: buyer.id },
    update: {},
  });

  return buyer;
}

export function buyerSessionFromUser(user: {
  id: string;
  username: string;
  phone: string | null;
  displayName: string | null;
  role: string;
}): BuyerSession {
  return {
    userId: user.id,
    username: user.username,
    phone: user.phone || "",
    displayName: user.displayName || user.phone || user.username,
    role: user.role,
  };
}

export async function markBuyerPhoneVerified(userId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");
  return prisma.gbUser.update({
    where: { id: userId },
    data: { phoneVerifiedAt: new Date() },
  });
}
