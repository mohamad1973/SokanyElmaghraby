/** Normalize Egyptian mobile to 01xxxxxxxxx for Tooliano buyers. */
export function normalizeBuyerPhone(phone: string): string {
  let digits = String(phone || "").replace(/\D/g, "");

  if (digits.startsWith("0020")) {
    digits = digits.slice(4);
  } else if (digits.startsWith("20") && digits.length >= 12) {
    digits = digits.slice(2);
  }

  if (digits.length === 10 && digits.startsWith("1")) {
    digits = `0${digits}`;
  }

  return digits;
}

export function isValidBuyerPhone(phone: string): boolean {
  return /^01\d{9}$/.test(normalizeBuyerPhone(phone));
}

export function buyerUsernameForPhone(phone: string): string {
  return `buyer_${normalizeBuyerPhone(phone)}`;
}
