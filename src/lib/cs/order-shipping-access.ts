export type OrderShippingCompany = "temima" | "eid" | "momen";

export const ORDER_SHIPPING_COMPANY_LABEL: Record<OrderShippingCompany, string> = {
  temima: "تميمة",
  eid: "عيد",
  momen: "مؤمن",
};

export function normalizeOrderShippingUsername(value: string | null | undefined) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

/** Session email is usually `username@cs.local`; the local part is the CS username. */
export function csUsernameFromSessionEmail(email: string | null | undefined) {
  const raw = String(email || "").trim();
  if (!raw) return "";
  return normalizeOrderShippingUsername(raw.includes("@") ? raw.split("@")[0] : raw);
}

export function isOrderShippingCompany(value: unknown): value is OrderShippingCompany {
  return value === "temima" || value === "eid" || value === "momen";
}

/** اختيار تميمة / عيد / مؤمن وتعديل شحن عيد ومؤمن: أدمن أو يوزر mona فقط. */
export function canPickOrderShippingCompany(input: {
  isAdmin?: boolean;
  username?: string | null;
}) {
  return Boolean(input.isAdmin) || normalizeOrderShippingUsername(input.username) === "mona";
}
