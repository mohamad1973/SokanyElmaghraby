import "server-only";

import bcrypt from "bcryptjs";

import {
  findStoreCustomerLoginByPhone,
  normalizeEgyptianPhone,
  parseWooCommerceErrorMessage,
} from "@/lib/customer-account";
import {
  getAdminPasswords,
  getKnownStoreCustomerPasswords,
  getKnownStoreCustomerPasswordsByPhone,
  rememberAdminPassword,
  rememberStoreCustomerPassword,
} from "@/lib/customer-password-vault";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_APPROVAL_STATUS, GB_ROLES, TOOLIANO_HOUSE_VENDOR_ID } from "@/lib/group-buy/constants";

const siteUrl = process.env.WOOCOMMERCE_STORE_URL || "https://sokany-eg.com";
const consumerKey = process.env.WOOCOMMERCE_CONSUMER_KEY;
const consumerSecret = process.env.WOOCOMMERCE_CONSUMER_SECRET;

export type AdminUserKind = "gb" | "customer" | "driver" | "staff";

type WooCustomer = {
  id: number;
  email: string;
  username: string;
  first_name?: string;
  last_name?: string;
  role?: string;
  billing?: { phone?: string };
  shipping?: { phone?: string };
};

function hasWooCredentials() {
  return Boolean(consumerKey && consumerSecret);
}

async function wooCustomersFetch<T>(path: string, init?: RequestInit): Promise<T> {
  if (!hasWooCredentials()) {
    throw new Error("بيانات WooCommerce غير مضبوطة.");
  }

  const url = new URL(`/wp-json/wc/v3/${path}`, siteUrl);
  const authToken = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Basic ${authToken}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const message = await response.text().catch(() => "");
    throw new Error(parseWooCommerceErrorMessage(message, response.status));
  }

  return (await response.json()) as T;
}

export function listStoreStaffAccounts() {
  const username = (process.env.ADMIN_USERNAME || "mm").trim();
  const email = (process.env.ADMIN_EMAIL || "admin@sokany-eg.com").trim();
  return [
    {
      id: "store-admin",
      typeLabel: "أدمن المتجر",
      username,
      email,
      note: "كلمة المرور مشتركة بين لوحة توليانو وحساب mm في CS. تغييرها من النموذج تحت يسري على الاثنين.",
    },
    {
      id: "visual-editor",
      typeLabel: "محرر الواجهة",
      username,
      email,
      note: "مش حساب منفصل — نفس جلسة أدمن المتجر (التعديل البصري).",
    },
  ];
}

export async function listGbUsersForAdmin() {
  if (!isDatabaseConfigured()) {
    return { ok: false as const, message: "DATABASE_URL غير مضبوط.", users: [] as const };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, message: "تعذر الاتصال بقاعدة البيانات.", users: [] as const };
  }

  const users = await prisma.gbUser.findMany({
    where: { id: { not: TOOLIANO_HOUSE_VENDOR_ID } },
    include: { vendorProfile: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const storeEmailByPhone = new Map<string, string>();
  try {
    for (let page = 1; page <= 2; page += 1) {
      const recent = await wooCustomersFetch<WooCustomer[]>(
        `customers?per_page=100&page=${page}&orderby=registered_date&order=desc&role=all`,
      );
      for (const customer of recent) {
        const phones = [customer.billing?.phone, customer.shipping?.phone]
          .map((value) => normalizeEgyptianPhone(value || ""))
          .filter((value) => /^01\d{9}$/.test(value));
        for (const phone of phones) {
          if (!storeEmailByPhone.has(phone) && customer.email) {
            storeEmailByPhone.set(phone, customer.email);
          }
        }
      }
      if (recent.length < 100) break;
    }
  } catch {
    // Store emails are optional on the GB list; password reset still looks up by phone.
  }

  const phones = users
    .map((user) => normalizeEgyptianPhone(user.phone || ""))
    .filter((phone) => /^01\d{9}$/.test(phone));
  const knownByPhone = await getKnownStoreCustomerPasswordsByPhone(phones);
  const knownById = await getAdminPasswords(
    "gb",
    users.map((user) => user.id),
  );
  const buyerDefaults = new Map<string, string>();
  for (const user of users) {
    if (user.role !== GB_ROLES.BUYER || knownById.has(user.id)) continue;
    const phone = normalizeEgyptianPhone(user.phone || "");
    if (!/^01\d{9}$/.test(phone)) continue;
    const candidate = `${phone.slice(-6)}_buyer`;
    if (await bcrypt.compare(candidate, user.passwordHash)) {
      buyerDefaults.set(user.id, candidate);
      await rememberAdminPassword("gb", user.id, candidate);
    }
  }

  return {
    ok: true as const,
    users: users.map((user) => {
      const phone = normalizeEgyptianPhone(user.phone || "");
      const knownPassword =
        knownById.get(user.id) ||
        buyerDefaults.get(user.id) ||
        (/^01\d{9}$/.test(phone) && knownByPhone.get(phone)) ||
        null;
      return {
        id: user.id,
        username: user.username,
        role: user.role,
        phone: user.phone,
        email: user.email,
        storeEmail: (/^01\d{9}$/.test(phone) && storeEmailByPhone.get(phone)) || null,
        knownPassword,
        disabled: user.disabled,
        createdAt: user.createdAt.toISOString(),
        vendorStatus: user.vendorProfile?.status ?? null,
        companyName: user.vendorProfile?.companyName ?? null,
        contactName: user.vendorProfile?.contactName ?? null,
      };
    }),
  };
}

async function withKnownCustomerPasswords<T extends { id: number }>(customers: T[]) {
  const known = await getKnownStoreCustomerPasswords(customers.map((customer) => customer.id));
  return customers.map((customer) => ({
    ...customer,
    knownPassword: known.get(customer.id) || null,
  }));
}

function mapAdminCustomer(customer: WooCustomer) {
  return {
    id: customer.id,
    email: customer.email,
    username: customer.username,
    name: `${customer.first_name || ""} ${customer.last_name || ""}`.trim() || customer.username,
    phone: customer.billing?.phone || customer.shipping?.phone || "",
    role: customer.role || "customer",
  };
}

export async function listWooCustomersForAdmin(page = 1, search = "") {
  try {
    const trimmed = search.trim();
    const phone = normalizeEgyptianPhone(trimmed);
    if (/^01\d{9}$/.test(phone)) {
      const found = await findStoreCustomerLoginByPhone(phone);
      if (!found) {
        return { ok: true as const, customers: [] as const };
      }
      const customer = await wooCustomersFetch<WooCustomer>(`customers/${found.customerId}`);
      return { ok: true as const, customers: await withKnownCustomerPasswords([mapAdminCustomer(customer)]) };
    }

    const params = new URLSearchParams({
      per_page: "50",
      page: String(Math.max(1, page)),
      orderby: "registered_date",
      order: "desc",
      role: "all",
    });
    if (trimmed) {
      params.set("search", trimmed);
    }

    const customers = await wooCustomersFetch<WooCustomer[]>(`customers?${params.toString()}`);
    return {
      ok: true as const,
      customers: await withKnownCustomerPasswords(customers.map(mapAdminCustomer)),
    };
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "فشل جلب العملاء",
      customers: [] as const,
    };
  }
}

export async function listDriversForAdmin() {
  if (!isDatabaseConfigured()) {
    return { ok: false as const, message: "DATABASE_URL غير مضبوط.", drivers: [] as const };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, message: "تعذر الاتصال بقاعدة البيانات.", drivers: [] as const };
  }

  const drivers = await prisma.driver.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return {
    ok: true as const,
    drivers: await (async () => {
      const known = await getAdminPasswords(
        "driver",
        drivers.map((driver) => driver.id),
      );
      return drivers.map((driver) => ({
        id: driver.id,
        name: driver.name,
        phone: driver.phone,
        email: driver.email,
        isActive: driver.isActive,
        knownPassword: known.get(String(driver.id)) || null,
      }));
    })(),
  };
}

function validatePassword(password: string, minLength = 8) {
  if (!password || password.length < minLength) {
    return `كلمة المرور يجب ألا تقل عن ${minLength} أحرف.`;
  }
  return null;
}

export async function updateGbUserAdmin(input: {
  id: string;
  password?: string;
  disabled?: boolean;
  role?: string;
  vendorStatus?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, message: "تعذر الاتصال بقاعدة البيانات." };
  }

  if (input.id === TOOLIANO_HOUSE_VENDOR_ID) {
    return { ok: false as const, message: "هذا حساب داخلي لأصناف توليانو ولا يمكن تعديله." };
  }

  const existing = await prisma.gbUser.findUnique({
    where: { id: input.id },
    include: { vendorProfile: true },
  });
  if (!existing) {
    return { ok: false as const, message: "المستخدم غير موجود." };
  }

  const data: { passwordHash?: string; disabled?: boolean; role?: string } = {};
  if (typeof input.password === "string" && input.password.length > 0) {
    const err = validatePassword(input.password);
    if (err) return { ok: false as const, message: err };
    data.passwordHash = await bcrypt.hash(input.password, 10);

    const phone = normalizeEgyptianPhone(existing.phone || "");
    if (/^01\d{9}$/.test(phone)) {
      const storeCustomer = await findStoreCustomerLoginByPhone(phone);
      if (storeCustomer) {
        const storeReset = await updateWooCustomerPassword(storeCustomer.customerId, input.password);
        if (!storeReset.ok) {
          return storeReset;
        }
      }
    }
  }
  if (typeof input.disabled === "boolean") {
    data.disabled = input.disabled;
  }
  if (input.role) {
    const allowed = new Set(Object.values(GB_ROLES));
    if (!allowed.has(input.role as (typeof GB_ROLES)[keyof typeof GB_ROLES])) {
      return { ok: false as const, message: "دور غير صالح." };
    }
    data.role = input.role;
  }

  if (Object.keys(data).length > 0) {
    await prisma.gbUser.update({ where: { id: input.id }, data });
  }
  if (data.passwordHash && input.password) {
    await rememberAdminPassword("gb", input.id, input.password);
  }

  if (input.vendorStatus && existing.vendorProfile) {
    const allowedStatus = new Set(Object.values(GB_APPROVAL_STATUS));
    if (!allowedStatus.has(input.vendorStatus as (typeof GB_APPROVAL_STATUS)[keyof typeof GB_APPROVAL_STATUS])) {
      return { ok: false as const, message: "حالة فيندور غير صالحة." };
    }
    await prisma.gbVendorProfile.update({
      where: { id: existing.vendorProfile.id },
      data: {
        status: input.vendorStatus,
        reviewedAt: new Date(),
      },
    });
  }

  return { ok: true as const };
}

export async function updateWooCustomerPassword(id: number, password: string) {
  const err = validatePassword(password);
  if (err) return { ok: false as const, message: err };

  try {
    const updated = await wooCustomersFetch<WooCustomer>(`customers/${id}`, {
      method: "PUT",
      body: JSON.stringify({ password }),
    });
    await rememberStoreCustomerPassword({
      customerId: id,
      password,
      phone: updated.billing?.phone || updated.shipping?.phone || "",
      email: updated.email,
    });
    return { ok: true as const };
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "فشل تحديث كلمة المرور",
    };
  }
}

export async function updateDriverAdmin(input: {
  id: number;
  password?: string;
  isActive?: boolean;
}) {
  const { updateDriver } = await import("@/lib/dispatch/drivers");
  if (typeof input.password === "string" && input.password.length > 0) {
    const err = validatePassword(input.password, 6);
    if (err) return { ok: false as const, message: err };
  }

  const result = await updateDriver(input.id, {
    password: input.password,
    isActive: input.isActive,
  });
  if (result.ok && input.password) {
    await rememberAdminPassword("driver", input.id, input.password);
  }
  return result.ok
    ? ({ ok: true as const } as const)
    : ({ ok: false as const, message: result.message || "فشل التحديث" } as const);
}

export async function deleteGbUserAdmin(id: string) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, message: "تعذر الاتصال بقاعدة البيانات." };
  }

  if (id === TOOLIANO_HOUSE_VENDOR_ID) {
    return { ok: false as const, message: "هذا حساب داخلي لأصناف توليانو ولا يمكن حذفه." };
  }

  try {
    const existing = await prisma.gbUser.findUnique({ where: { id } });
    if (!existing) {
      return { ok: false as const, message: "المستخدم غير موجود." };
    }
    await prisma.gbUser.delete({ where: { id } });
    return { ok: true as const };
  } catch (error) {
    return {
      ok: false as const,
      message:
        error instanceof Error
          ? `تعذر الحذف: ${error.message.slice(0, 180)}`
          : "تعذر حذف مستخدم الشراء الجماعي.",
    };
  }
}

export async function deleteDriverAdmin(id: number) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, message: "تعذر الاتصال بقاعدة البيانات." };
  }

  try {
    const existing = await prisma.driver.findUnique({ where: { id } });
    if (!existing) {
      return { ok: false as const, message: "المندوب غير موجود." };
    }
    await prisma.driver.delete({ where: { id } });
    return { ok: true as const };
  } catch (error) {
    return {
      ok: false as const,
      message:
        error instanceof Error
          ? `تعذر حذف المندوب: ${error.message.slice(0, 180)}`
          : "تعذر حذف المندوب.",
    };
  }
}

export async function deleteWooCustomerAdmin(id: number) {
  if (!Number.isFinite(id) || id < 1) {
    return { ok: false as const, message: "رقم العميل غير صالح." };
  }

  try {
    await wooCustomersFetch(`customers/${id}?force=true`, {
      method: "DELETE",
    });
    return { ok: true as const };
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "فشل حذف العميل من المتجر.",
    };
  }
}
