/** Storefront group-buy deposit payment targets (env-configurable). */

function digitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

export function getGroupBuyDepositPaymentMethods() {
  const instapayPhone =
    digitsOnly(process.env.GB_INSTAPAY_PHONE || process.env.NEXT_PUBLIC_GB_INSTAPAY_PHONE || "01000260262") ||
    "";
  const vodafonePhone =
    digitsOnly(
      process.env.GB_VODAFONE_CASH_PHONE || process.env.NEXT_PUBLIC_GB_VODAFONE_CASH_PHONE || "01037333490",
    ) || "";

  const instapayUrl =
    (process.env.GB_INSTAPAY_URL || process.env.NEXT_PUBLIC_GB_INSTAPAY_URL || "").trim() ||
    (instapayPhone ? `https://ipn.eg/S/${instapayPhone}` : "");

  const vodafoneUrl =
    (process.env.GB_VODAFONE_CASH_URL || process.env.NEXT_PUBLIC_GB_VODAFONE_CASH_URL || "").trim() ||
    (vodafonePhone ? `tel:${vodafonePhone}` : "");

  return {
    instapayPhone: instapayPhone || null,
    instapayUrl: instapayUrl || null,
    vodafonePhone: vodafonePhone || null,
    vodafoneUrl: vodafoneUrl || null,
  };
}
