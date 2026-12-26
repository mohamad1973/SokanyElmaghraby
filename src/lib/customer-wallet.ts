import "server-only";

import {
  buyerSessionFromUser,
  getBuyerSession,
  setBuyerSession,
  upsertBuyerAccount,
  type BuyerSession,
} from "@/lib/buyer-account";
import {
  createCustomerAccount,
  findCustomerByEmail,
  findCustomerById,
  findCustomerByPhone,
  getCustomerSession,
  normalizeEgyptianPhone,
  setCustomerPasswordById,
  setCustomerSession,
  type CustomerSession,
} from "@/lib/customer-account";
import { getPrismaClient } from "@/lib/db";
import { GB_ROLES } from "@/lib/group-buy/constants";

function randomPassword() {
  return `Tl${Math.random().toString(36).slice(2, 10)}A9`;
}

export async function linkCustomerWallet(session: CustomerSession, options?: { setSession?: boolean }) {
  let phone = normalizeEgyptianPhone(session.phone || "");
  if (!/^01\d{9}$/.test(phone) && session.customerId) {
    const profile = await findCustomerById(session.customerId).catch(() => null);
    phone = normalizeEgyptianPhone(profile?.phone || "");
  }
  if (!/^01\d{9}$/.test(phone)) {
    return null;
  }

  const buyer = await upsertBuyerAccount({
    phone,
    displayName: session.name,
  });
  if (options?.setSession !== false) {
    await setBuyerSession(buyerSessionFromUser(buyer));
  }
  return buyer;
}

export async function resolveWalletActor(): Promise<BuyerSession | null> {
  const customer = await getCustomerSession();
  if (customer) {
    const buyer = await linkCustomerWallet(customer);
    if (buyer) {
      return buyerSessionFromUser(buyer);
    }
  }

  return getBuyerSession();
}

export async function findBuyerByPhone(phone: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const normalized = normalizeEgyptianPhone(phone);
  if (!/^01\d{9}$/.test(normalized)) return null;

  return prisma.gbUser.findFirst({
    where: {
      role: GB_ROLES.BUYER,
      OR: [{ phone: normalized }, { username: `buyer_${normalized}` }],
    },
  });
}

export async function ensureStoreCustomerForPhone(input: {
  phone: string;
  name?: string;
  password?: string;
}): Promise<CustomerSession> {
  const phone = normalizeEgyptianPhone(input.phone);
  if (!/^01\d{9}$/.test(phone)) {
    throw new Error("رقم الموبايل غير صحيح.");
  }

  const existing = await findCustomerByPhone(phone);
  if (existing) {
    if (input.password) {
      await setCustomerPasswordById(existing.customerId, input.password);
    }
    return { ...existing, phone: existing.phone || phone };
  }

  const localEmail = `${phone}@customers.tooliano.local`;
  const existingLocal = await findCustomerByEmail(localEmail).catch(() => null);
  if (existingLocal) {
    if (input.password) {
      await setCustomerPasswordById(existingLocal.customerId, input.password);
    }
    return { ...existingLocal, phone: existingLocal.phone || phone };
  }

  const buyer = await findBuyerByPhone(phone);
  const password = input.password && input.password.length >= 8 ? input.password : randomPassword();
  try {
    const created = await createCustomerAccount({
      name: input.name || buyer?.displayName || phone,
      email: localEmail,
      phone,
      password,
    });
    return created;
  } catch (error) {
    const recovered = (await findCustomerByPhone(phone)) || (await findCustomerByEmail(localEmail).catch(() => null));
    if (recovered) {
      if (input.password) {
        await setCustomerPasswordById(recovered.customerId, input.password);
      }
      return { ...recovered, phone: recovered.phone || phone };
    }
    throw error;
  }
}

export async function openCustomerSessionForPhone(input: {
  phone: string;
  name?: string;
  password?: string;
}) {
  const session = await ensureStoreCustomerForPhone(input);
  await setCustomerSession(session);
  await linkCustomerWallet(session);
  return session;
}
