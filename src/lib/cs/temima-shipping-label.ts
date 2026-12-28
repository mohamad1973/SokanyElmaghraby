export const TEMIMA_SHIPPING_REGULAR_LABEL = "شحن عادي";
export const TEMIMA_SHIPPING_SPECIAL_LABEL = "شحن مميز";

export function temimaShippingLabel(isLarge: boolean, shippingCount: number = 1) {
  if (shippingCount > 1) return `شحن متعدد ×${shippingCount} — ${75 * shippingCount} ج`;
  return isLarge ? TEMIMA_SHIPPING_SPECIAL_LABEL : TEMIMA_SHIPPING_REGULAR_LABEL;
}
