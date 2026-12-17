import { NextResponse } from "next/server";

import { requireAdminSession } from "@/lib/session-guards";
import { getThemeSettings, updateThemeSettings, type ThemeSettings } from "@/lib/theme-settings";

export async function GET() {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json(await getThemeSettings());
}

export async function POST(request: Request) {
  if (!(await requireAdminSession())) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const settings = (await request.json()) as ThemeSettings;

  try {
    return NextResponse.json(await updateThemeSettings(settings));
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? `تعذر حفظ إعدادات البنرات في قاعدة البيانات: ${error.message}`
            : "تعذر حفظ إعدادات البنرات في قاعدة البيانات.",
      },
      { status: 500 },
    );
  }
}
