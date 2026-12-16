/** Storefront group-buy deposit payment targets (env-configurable). */

const DEFAULT_INSTAPAY_URL = "https://ipn.eg/S/mohamad.m.a/instapay/5nQRYI";
const DEFAULT_VODAFONE_CASH_URL = "http://vf.eg/vfcash?id=mt&qrId=eAAhBT";

export function getGroupBuyDepositPaymentMethods() {
  const instapayUrl =
    (process.env.GB_INSTAPAY_URL || process.env.NEXT_PUBLIC_GB_INSTAPAY_URL || "").trim() ||
    DEFAULT_INSTAPAY_URL;

  const vodafoneUrl =
    (process.env.GB_VODAFONE_CASH_URL || process.env.NEXT_PUBLIC_GB_VODAFONE_CASH_URL || "").trim() ||
    DEFAULT_VODAFONE_CASH_URL;

  return {
    // URLs only — do not expose phone numbers in the customer pay UI.
    instapayUrl: instapayUrl || null,
    vodafoneUrl: vodafoneUrl || null,
  };
}
