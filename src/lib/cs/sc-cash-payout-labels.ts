/** Client-safe labels for SC cash payout (no server-only imports). */

export function cashPayoutPathLabel(path: string | null | undefined) {
  if (path === "carrier") return "مرتد نقدي تبع شركة الشحن";
  if (path === "accounts") return "مرتد نقدي (حساباتنا)";
  return "";
}

export function cashRefundStatusLabel(status: string | null | undefined) {
  if (status === "pending") return "مطلوب الدفع";
  if (status === "paid") return "مدفوع";
  return "";
}

export function cashRefundMethodLabel(method: string | null | undefined) {
  if (method === "wallet") return "محفظة";
  if (method === "instapay") return "انستا باي";
  return "";
}
