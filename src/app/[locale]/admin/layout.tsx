import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { requireAdminSession } from "@/lib/session-guards";

import { AdminShell } from "./admin-shell";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const headerStore = await headers();
  const pathname = headerStore.get("x-pathname") || "";
  const isLoginPage = pathname === "/admin/login" || pathname.startsWith("/admin/login/");

  if (!isLoginPage) {
    const session = await requireAdminSession();
    if (!session && pathname) {
      redirect("/admin/login");
    }
  }

  return <AdminShell>{children}</AdminShell>;
}
