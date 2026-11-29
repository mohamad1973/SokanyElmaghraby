import { NextResponse } from "next/server";

import { loginVendorWithCredentials, setVendorSession } from "@/lib/vendor-account";

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as {
    username?: string;
    password?: string;
  } | null;

  if (!payload?.username || !payload.password) {
    return NextResponse.json({ message: "اسم المستخدم وكلمة المرور مطلوبان." }, { status: 400 });
  }

  try {
    const session = await loginVendorWithCredentials({
      username: payload.username,
      password: payload.password,
    });
    await setVendorSession(session);
    return NextResponse.json({ ok: true, vendor: session });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر تسجيل الدخول." },
      { status: 401 },
    );
  }
}
