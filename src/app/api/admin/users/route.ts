import { NextResponse } from "next/server";

import {
  deleteDriverAdmin,
  deleteGbUserAdmin,
  deleteWooCustomerAdmin,
  listDriversForAdmin,
  listGbUsersForAdmin,
  listStoreStaffAccounts,
  listWooCustomersForAdmin,
  updateDriverAdmin,
  updateGbUserAdmin,
  updateWooCustomerPassword,
} from "@/lib/admin-users";
import { requireAdminSession } from "@/lib/session-guards";
import { changeStoreAdminPassword } from "@/lib/store-admin-auth";

export async function GET(request: Request) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const tab = searchParams.get("tab") || "all";
  const search = searchParams.get("search") || "";
  const page = Number(searchParams.get("page") || "1");

  if (tab === "staff") {
    return NextResponse.json({ staff: listStoreStaffAccounts() });
  }

  if (tab === "gb") {
    const gb = await listGbUsersForAdmin();
    return NextResponse.json(gb, { status: gb.ok ? 200 : 503 });
  }

  if (tab === "customers") {
    const customers = await listWooCustomersForAdmin(page, search);
    return NextResponse.json(customers, { status: customers.ok ? 200 : 502 });
  }

  if (tab === "drivers") {
    const drivers = await listDriversForAdmin();
    return NextResponse.json(drivers, { status: drivers.ok ? 200 : 503 });
  }

  const [gb, customers, drivers] = await Promise.all([
    listGbUsersForAdmin(),
    listWooCustomersForAdmin(1, ""),
    listDriversForAdmin(),
  ]);

  return NextResponse.json({
    staff: listStoreStaffAccounts(),
    gb,
    customers,
    drivers,
  });
}

export async function PATCH(request: Request) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let body: {
    kind?: string;
    id?: string | number;
    password?: string;
    currentPassword?: string;
    newPassword?: string;
    disabled?: boolean;
    isActive?: boolean;
    role?: string;
    vendorStatus?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  if (!body.kind || body.id === undefined || body.id === null || body.id === "") {
    return NextResponse.json({ message: "kind و id مطلوبان." }, { status: 400 });
  }

  if (body.kind === "gb") {
    const result = await updateGbUserAdmin({
      id: String(body.id),
      password: body.password,
      disabled: body.disabled,
      role: body.role,
      vendorStatus: body.vendorStatus,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.kind === "customer") {
    const id = Number(body.id);
    if (!Number.isFinite(id) || !body.password) {
      return NextResponse.json({ message: "رقم العميل وكلمة المرور مطلوبان." }, { status: 400 });
    }
    const result = await updateWooCustomerPassword(id, body.password);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.kind === "driver") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ message: "رقم المندوب غير صالح." }, { status: 400 });
    }
    const result = await updateDriverAdmin({
      id,
      password: body.password,
      isActive: body.isActive,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.kind === "staff") {
    if (String(body.id) !== "store-admin") {
      return NextResponse.json(
        { ok: false, message: "محرر الواجهة نفس حساب الأدمن — غيّر باسورد «أدمن المتجر»." },
        { status: 400 },
      );
    }
    const result = await changeStoreAdminPassword({
      currentPassword: String(body.currentPassword || ""),
      newPassword: String(body.newPassword || body.password || ""),
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  return NextResponse.json({ message: "kind غير معروف." }, { status: 400 });
}

export async function DELETE(request: Request) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let body: { kind?: string; id?: string | number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  if (!body.kind || body.id === undefined || body.id === null || body.id === "") {
    return NextResponse.json({ message: "kind و id مطلوبان." }, { status: 400 });
  }

  if (body.kind === "staff") {
    return NextResponse.json({ message: "لا يمكن حذف حساب أدمن المتجر من هنا." }, { status: 400 });
  }

  if (body.kind === "gb") {
    const result = await deleteGbUserAdmin(String(body.id));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.kind === "customer") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ message: "رقم العميل غير صالح." }, { status: 400 });
    }
    const result = await deleteWooCustomerAdmin(id);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.kind === "driver") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ message: "رقم المندوب غير صالح." }, { status: 400 });
    }
    const result = await deleteDriverAdmin(id);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  return NextResponse.json({ message: "kind غير معروف." }, { status: 400 });
}
