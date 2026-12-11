import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAdminSession } from "@/lib/session-guards";

export const dynamic = "force-dynamic";

export default async function CstLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdminSession();
  if (!session) redirect("/admin/login?next=/cst");

  return (
    <div dir="rtl" className="min-h-screen bg-[#F5F5F0] text-[#14213D]">
      <header className="border-b border-black/10 bg-[#14213D] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-lg font-extrabold">CST · تأكيد طلبات توليانو</p>
            <p className="text-xs text-white/70">منفصل تمامًا عن CS وsokany-eg</p>
          </div>
          <nav className="flex items-center gap-2 text-sm font-bold">
            <Link href="/cst" className="rounded-full bg-white/10 px-3 py-1.5 hover:bg-white/20">
              الطابور
            </Link>
            <Link href="/admin/orders" className="rounded-full bg-white/10 px-3 py-1.5 hover:bg-white/20">
              أدمن الطلبات
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
