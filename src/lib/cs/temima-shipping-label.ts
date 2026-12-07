export const TEMIMA_SHIPPING_REGULAR_LABEL = "شحن عادي";
export const TEMIMA_SHIPPING_SPECIAL_LABEL = "شحن مميز";

export function temimaShippingLabel(isLarge: boolean) {
  return isLarge ? TEMIMA_SHIPPING_SPECIAL_LABEL : TEMIMA_SHIPPING_REGULAR_LABEL;
}
